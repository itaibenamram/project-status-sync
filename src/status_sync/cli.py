"""Entrypoint: read GitHub, derive the Status, write it (and publish it). The edges live here."""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import urllib.error
from datetime import UTC, datetime
from pathlib import Path

from . import cloudflare, derive, detail, github, merge, replies, settings, text


def describe_event(name: str | None, payload: dict) -> str | None:
    """A short line for "Updated 2 min ago, after …" (H1.7)."""
    if not name:
        return None
    action = payload.get("action")
    if name == "pull_request":
        pr = payload.get("pull_request") or {}
        n = pr.get("number")
        if action == "closed" and pr.get("merged"):
            return f"PR {n} merged"
        if action == "labeled":
            return f"PR {n} labelled {(payload.get('label') or {}).get('name', '')}".strip()
        return f"PR {n} {action}"
    if name == "issues":
        n = (payload.get("issue") or {}).get("number")
        return f"issue #{n} {action}"
    if name == "issue_comment":
        n = (payload.get("issue") or {}).get("number")
        return f"comment on #{n}"
    if name == "pull_request_review":
        n = (payload.get("pull_request") or {}).get("number")
        return f"review on PR {n}"
    if name == "workflow_run":
        run = payload.get("workflow_run") or {}
        return f"{run.get('name', 'checks')} finished"
    return name.replace("_", " ")


def _token() -> str:
    if os.environ.get("GITHUB_TOKEN"):
        return os.environ["GITHUB_TOKEN"]
    try:  # an agent's own gh sign-in
        return subprocess.run(["gh", "auth", "token"], capture_output=True, text=True, check=True).stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        raise SystemExit("status-sync: set GITHUB_TOKEN or sign in with gh") from None


def _output(**values: object) -> None:
    """Hand values to the Action's next steps."""
    if path := os.environ.get("GITHUB_OUTPUT"):
        with open(path, "a") as f:
            f.writelines(f"{k}={v}\n" for k, v in values.items() if v is not None)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="status-sync", description="Work out a repo's Status from GitHub, with plain rules and no AI calls.")
    ap.add_argument("--repo", help="owner/name; defaults to GITHUB_REPOSITORY")
    ap.add_argument("--settings", default=".github/status-sync.yml", help="read from the repo itself when not here")
    ap.add_argument("--text", action="store_true", help="print the Status as short plain text (for agents) and stop")
    ap.add_argument("--item", type=int, metavar="NUMBER", help="with --text: one open item's detail instead of the whole Status")
    ap.add_argument("--out", default="status.json")
    ap.add_argument("--facts", help="derive from a saved facts file instead of reading GitHub")
    ap.add_argument("--save-facts", help="also write the facts that were read, for a test fixture")
    ap.add_argument("--act", action="store_true", help="on a new issue comment, also take needs you off and relay it to PRs (needs write access)")
    ap.add_argument("--merge", action="store_true", help="squash-merge PRs labelled ready once green and up to date (needs MERGE_TOKEN)")
    ap.add_argument("--cloudflare", action="store_true", help="set up Cloudflare if needed and publish (needs CLOUDFLARE_API_TOKEN)")
    ap.add_argument("--page-dir", help="the page Worker's folder, to tell whether it needs deploying")
    ap.add_argument("--mark-deployed", metavar="HASH", help="record that the page at HASH is deployed, and stop")
    a = ap.parse_args(argv)

    if a.mark_deployed:
        cf, site = _site(None)
        cloudflare.mark_deployed(cf, site, a.mark_deployed)
        return 0

    repo = a.repo or os.environ.get("GITHUB_REPOSITORY")
    if a.facts:
        s = settings.load(a.settings)
        facts = json.loads(Path(a.facts).read_text())
    else:
        if not repo:
            raise SystemExit("status-sync: name the repo with --repo owner/name")
        token = _token()
        local = Path(a.settings)
        s = settings.load(local) if local.exists() else settings.parse(github.fetch_file(repo, a.settings, token))
        payload = {}
        if os.environ.get("GITHUB_EVENT_PATH") and Path(os.environ["GITHUB_EVENT_PATH"]).exists():
            payload = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
        if a.act:
            _act(os.environ.get("GITHUB_EVENT_NAME"), payload, s, replies.GitHub(repo, token, os.environ.get("GITHUB_API_URL") or replies.API))
        now = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
        answer = github.fetch(s, repo=repo, token=token)
        event = describe_event(os.environ.get("GITHUB_EVENT_NAME"), payload)
        facts = github.normalize(answer, s, now=now, event=event, repo=repo, own_job=os.environ.get("GITHUB_JOB"))
        if a.merge and _merge(facts, s, repo):
            facts = github.normalize(github.fetch(s, repo=repo, token=token), s, now=now, event=event, repo=repo, own_job=os.environ.get("GITHUB_JOB"))
    if a.save_facts:
        Path(a.save_facts).write_text(json.dumps(facts, indent=2))

    status = derive.derive(facts, s)
    if a.text and a.item:
        one = detail.details(facts, status, s).get(a.item)
        if not one:
            raise SystemExit(f"status-sync: {a.item} isn't an open item or an epic in {status['repo'] or repo}")
        sys.stdout.write(one["text"])
        return 0
    if a.text:
        sys.stdout.write(text.render(status))
        return 0
    Path(a.out).write_text(json.dumps(status, indent=2))
    print(f"status: {len(status['needs_you'])} need you, {status['work']['stuck']} stuck, "
          f"{status['work']['moving']} moving · model calls: 0", file=sys.stderr)

    if a.cloudflare:
        if not os.environ.get("CLOUDFLARE_API_TOKEN"):
            print("cloudflare: skipped, no cloudflare-token (see README, Use it)", file=sys.stderr)
            return 0
        cf, site = _site(s)
        changed = cloudflare.publish(cf, site, status["repo"] or repo, status, text.render(status), detail.details(facts, status, s))
        print(f"cloudflare: details {', '.join(changed) if changed else 'unchanged'}", file=sys.stderr)
        if site.aud:
            for line in cloudflare.hand_over(cf, site, status["repo"] or repo, reply_token=os.environ.get("MERGE_TOKEN"),
                                             webhooks=os.environ.get("AGENT_WEBHOOKS")):
                print(f"cloudflare: secrets {line}", file=sys.stderr)
        for m in site.made:
            print(f"cloudflare: created {m}", file=sys.stderr)
        for n in site.notes:
            print(f"::warning::{n}", file=sys.stderr)
        deploy = None
        if a.page_dir and site.aud:
            page = Path(a.page_dir)
            digest = cloudflare.page_hash(page, page.parent / "kit")
            deploy = "true" if cloudflare.deployed_hash(cf, site) != digest else "false"
            _output(hash=digest)
        _output(deploy=deploy, account=site.account, namespace=site.namespace, team=site.team, aud=site.aud,
                url=site.url and f"{site.url}/{status['repo'] or repo}")
        print(f"cloudflare: published to {site.url or 'KV'}", file=sys.stderr)
    return 0


def _merge(facts: dict, s: settings.Settings, repo: str) -> bool:
    """H1.10. Returns whether anything changed, so the Status is read again."""
    steps = merge.plan(facts["pulls"], s)
    if not steps:
        return False
    if not os.environ.get("MERGE_TOKEN"):
        print(f"::warning::merge: {len(steps)} ready PR(s) wait for a merge-token (see README)", file=sys.stderr)
        return False
    gh = replies.GitHub(repo, os.environ["MERGE_TOKEN"], os.environ.get("GITHUB_API_URL") or replies.API)
    done = merge.carry_out(steps, gh)
    for line in done:
        print(f"merge: {line}", file=sys.stderr)
    return any(not d.startswith("left") for d in done)


def _act(event: str | None, payload: dict, s: settings.Settings, gh: replies.GitHub) -> None:
    """Labels and relay (H1.9, H1.11) come before the read, so the refresh already shows their result."""
    p = replies.plan(event, payload, s)
    if not p:
        return
    try:
        for line in replies.carry_out(p, gh):
            print(f"replies: {line}", file=sys.stderr)
    except urllib.error.HTTPError as e:
        print(f"::warning::replies: GitHub said {e.code}; give the workflow issues: write and pull-requests: write", file=sys.stderr)


def _site(s: settings.Settings | None) -> tuple[cloudflare.Cloudflare, cloudflare.Site]:
    cf = cloudflare.Cloudflare(os.environ["CLOUDFLARE_API_TOKEN"], api=os.environ.get("CLOUDFLARE_API_BASE") or cloudflare.API)
    site = cloudflare.ensure(cf, viewers=list(s.viewers) if s else [], account=os.environ.get("CLOUDFLARE_ACCOUNT_ID") or None)
    return cf, site


if __name__ == "__main__":
    raise SystemExit(main())
