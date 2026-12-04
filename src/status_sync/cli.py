"""Entrypoint: read GitHub, derive the Status, write status.json. The edges live here."""

from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import UTC, datetime
from pathlib import Path

from . import derive, github, publish, settings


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


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="status-sync")
    ap.add_argument("--settings", default=".github/status-sync.yml")
    ap.add_argument("--out", default="status.json")
    ap.add_argument("--facts", help="derive from a saved facts file instead of reading GitHub")
    ap.add_argument("--save-facts", help="also write the facts that were read, for a test fixture")
    ap.add_argument("--publish", action="store_true", help="also write the Status to Cloudflare KV (needs the CLOUDFLARE_* settings)")
    a = ap.parse_args(argv)

    s = settings.load(a.settings)
    if a.facts:
        facts = json.loads(Path(a.facts).read_text())
    else:
        repo = os.environ["GITHUB_REPOSITORY"]
        token = os.environ["GITHUB_TOKEN"]
        payload = {}
        if os.environ.get("GITHUB_EVENT_PATH") and Path(os.environ["GITHUB_EVENT_PATH"]).exists():
            payload = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
        now = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
        answer = github.fetch(s, repo=repo, token=token)
        facts = github.normalize(answer, s, now=now, event=describe_event(os.environ.get("GITHUB_EVENT_NAME"), payload), repo=repo)
    if a.save_facts:
        Path(a.save_facts).write_text(json.dumps(facts, indent=2))

    status = derive.derive(facts, s)
    Path(a.out).write_text(json.dumps(status, indent=2))
    print(f"status: {len(status['needs_you'])} need you, {status['work']['stuck']} stuck, "
          f"{status['work']['moving']} moving · model calls: 0", file=sys.stderr)
    if a.publish:
        target = publish.Target.from_env()
        if target is None:
            print("publish: skipped, Cloudflare KV is not set up (see README)", file=sys.stderr)
        else:
            publish.publish(status, target)
            print("publish: written to KV", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
