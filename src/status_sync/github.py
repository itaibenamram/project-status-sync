"""One GraphQL read of everything the Status needs, normalized into plain facts.

`query()` builds the request, `normalize()` turns the answer into the facts derive.py reads,
and `fetch()` is the only function that touches the network.
"""

from __future__ import annotations

import json
import urllib.request

from .settings import Settings

API = "https://api.github.com/graphql"

_ITEM = """number title url body createdAt author { login }
      labels(first: 20) { nodes { name } }
      assignees(first: 10) { nodes { login } }
      comments(last: 10) { nodes { author { login } body createdAt } }"""


_ROLLUP = """statusCheckRollup { state
          contexts(first: 30) { nodes { __typename
            ... on CheckRun { name status conclusion completedAt }
            ... on StatusContext { context state createdAt } } } }"""
MERGED_DETAILS = 10  # the newest merged PRs open in the panel too, with their checks and conversation


def query(s: Settings) -> str:
    epics = "\n".join(
        f"    e{n}: issue(number: {n}) {{ number title url subIssues(first: 100) {{ nodes {{ number state title }} }} }}"
        for n in s.epics
    )
    app = ""
    if s.app_version_file:
        path = json.dumps(f"HEAD:{s.app_version_file}")
        app = f"    appVersion: object(expression: {path}) {{ ... on Blob {{ text }} }}"
    return f"""query($owner: String!, $name: String!) {{
  repository(owner: $owner, name: $name) {{
    issues(states: OPEN, first: 100, orderBy: {{field: UPDATED_AT, direction: DESC}}) {{
      nodes {{ {_ITEM}
        parent {{ number }} }}
    }}
    pullRequests(states: OPEN, first: 100, orderBy: {{field: UPDATED_AT, direction: DESC}}) {{
      nodes {{ {_ITEM}
        isDraft mergeStateStatus headRefOid changedFiles additions deletions
        closingIssuesReferences(first: 10) {{ nodes {{ number }} }}
        reviews(last: 10) {{ nodes {{ author {{ login }} body submittedAt }} }}
        commits(last: 1) {{ nodes {{ commit {{ committedDate {_ROLLUP} }} }} }} }}
    }}
    merged: pullRequests(states: MERGED, first: 50, orderBy: {{field: UPDATED_AT, direction: DESC}}) {{
      nodes {{ number title url mergedAt }}
    }}
    mergedLately: pullRequests(states: MERGED, first: {MERGED_DETAILS}, orderBy: {{field: UPDATED_AT, direction: DESC}}) {{
      nodes {{ {_ITEM}
        mergedAt changedFiles additions deletions
        closingIssuesReferences(first: 10) {{ nodes {{ number }} }}
        commits(last: 1) {{ nodes {{ commit {{ committedDate {_ROLLUP} }} }} }} }}
    }}
{epics}
{app}
  }}
}}"""


_CHECKS = {"SUCCESS": "success", "FAILURE": "failure", "ERROR": "failure", "PENDING": "pending", "EXPECTED": "pending"}


_RUN_OK = {"SUCCESS", "NEUTRAL", "SKIPPED"}


def _check_runs(rollup: dict | None, own_job: str | None = None) -> list[dict]:
    """Each check on the last commit: its name, pass, fail or run, and when it finished (H2.3).

    `own_job` is the job this very run is (GITHUB_JOB). While it runs it is a check on the PR whose event
    started it, and counting it would keep that PR "running" for ever, so a ready PR would never merge itself.
    """
    out = []
    for c in ((rollup or {}).get("contexts") or {}).get("nodes", []):
        if c.get("__typename") == "StatusContext":
            state = {"SUCCESS": "pass", "PENDING": "run", "EXPECTED": "run"}.get(c.get("state") or "", "fail")
            out.append({"name": c.get("context") or "status", "state": state, "at": c.get("createdAt")})
        elif c.get("conclusion") == "CANCELLED":
            continue  # a run a newer event replaced (this Action cancels its own older runs) says nothing about the code
        elif own_job and c.get("name") == own_job and c.get("status") != "COMPLETED":
            continue
        else:
            done = c.get("status") == "COMPLETED"
            state = "run" if not done else "pass" if c.get("conclusion") in _RUN_OK else "fail"
            out.append({"name": c.get("name") or "check", "state": state, "at": c.get("completedAt")})
    return out


def _verdict(runs: list[dict], rollup: str | None) -> str | None:
    """Red if a check failed, pending while one runs, else green. Without named checks, GitHub's own rollup,
    which counts a cancelled run as a failure and would leave a PR Fixing with nothing to fix."""
    if not runs:
        return None if rollup is None else _CHECKS.get(rollup)
    states = {r["state"] for r in runs}
    return "failure" if "fail" in states else "pending" if "run" in states else "success"


def _login(node: dict | None) -> str:
    return ((node or {}).get("author") or {}).get("login") or "ghost"


def _comments(node: dict) -> list[dict]:
    out = [{"author": _login(c), "body": c.get("body") or "", "created_at": c["createdAt"]} for c in node["comments"]["nodes"]]
    for r in (node.get("reviews") or {}).get("nodes", []):
        if r.get("submittedAt"):
            out.append({"author": _login(r), "body": r.get("body") or "", "created_at": r["submittedAt"]})
    return out


def _common(n: dict) -> dict:
    return {
        "number": n["number"],
        "title": n["title"],
        "url": n.get("url"),
        "body": n.get("body") or "",
        "created_at": n["createdAt"],
        "author": _login(n),
        "labels": [x["name"] for x in n["labels"]["nodes"]],
        "assignees": [x["login"] for x in n["assignees"]["nodes"]],
        "comments": _comments(n),
    }


def normalize(answer: dict, s: Settings, *, now: str, event: str | None, repo: str, own_job: str | None = None) -> dict:
    r = answer["data"]["repository"]
    issues = [{**_common(n), "parent": (n.get("parent") or {}).get("number")} for n in r["issues"]["nodes"]]
    pulls = []
    for n in r["pullRequests"]["nodes"]:
        commit = (n["commits"]["nodes"] or [{}])[-1].get("commit") or {}
        rollup = (commit.get("statusCheckRollup") or {}).get("state")
        runs = _check_runs(commit.get("statusCheckRollup"), own_job)
        pulls.append({
            **_common(n),
            "draft": n.get("isDraft", False),
            "closes": [x["number"] for x in n["closingIssuesReferences"]["nodes"]],
            "last_commit_at": commit.get("committedDate"),
            "checks": _verdict(runs, rollup),
            "merge_state": (n.get("mergeStateStatus") or "").lower() or None,  # clean, behind, dirty, blocked...
            "head_sha": n.get("headRefOid"),
            "check_runs": runs,
            "size": {"files": n.get("changedFiles") or 0, "added": n.get("additions") or 0, "removed": n.get("deletions") or 0},
        })
    epics = []
    for num in s.epics:
        e = r.get(f"e{num}")
        if e:
            subs = [{"number": x["number"], "closed": x["state"] == "CLOSED", "title": x.get("title")} for x in e["subIssues"]["nodes"]]
            epics.append({"number": e["number"], "title": e["title"], "url": e.get("url"), "sub_issues": subs})
    merged = [
        {"number": m["number"], "title": m["title"], "url": m.get("url"), "merged_at": m["mergedAt"]}
        for m in r["merged"]["nodes"] if m.get("mergedAt")
    ]
    merged_pulls = []
    for n in (r.get("mergedLately") or {}).get("nodes", []):
        if not n.get("mergedAt"):
            continue
        commit = (n["commits"]["nodes"] or [{}])[-1].get("commit") or {}
        merged_pulls.append({
            **_common(n),
            "merged_at": n["mergedAt"],
            "closes": [x["number"] for x in n["closingIssuesReferences"]["nodes"]],
            "check_runs": _check_runs(commit.get("statusCheckRollup")),
            "size": {"files": n.get("changedFiles") or 0, "added": n.get("additions") or 0, "removed": n.get("deletions") or 0},
        })
    return {
        "now": now,
        "event": event,
        "repo": repo,
        "issues": issues,
        "pulls": pulls,
        "merged": merged,
        "merged_pulls": merged_pulls,
        "epics": epics,
        "app_version_text": (r.get("appVersion") or {}).get("text"),
    }


def fetch(s: Settings, *, repo: str, token: str) -> dict:
    owner, name = repo.split("/", 1)
    body = json.dumps({"query": query(s), "variables": {"owner": owner, "name": name}}).encode()
    req = urllib.request.Request(API, data=body, headers={
        "Authorization": f"bearer {token}",
        "Content-Type": "application/json",
        "User-Agent": "status-sync",
    })
    with urllib.request.urlopen(req, timeout=30) as resp:
        answer = json.load(resp)
    if answer.get("errors"):
        raise RuntimeError(f"GitHub GraphQL errors: {answer['errors']}")
    return answer


def fetch_file(repo: str, path: str, token: str) -> str:
    """One file from the repo's default branch, for when the settings aren't checked out (agents)."""
    req = urllib.request.Request(f"https://api.github.com/repos/{repo}/contents/{path}", headers={
        "Authorization": f"bearer {token}", "Accept": "application/vnd.github.raw", "User-Agent": "status-sync"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read().decode()
