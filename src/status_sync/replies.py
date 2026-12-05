"""What a new issue comment sets off, besides the refresh (H1.9, H1.11).

- `needs you` comes off the issue when the owner replies there without the Claude Code footer.
- The owner's, and each agent's, comment on an issue is quoted on one open PR, the newest that mentions the
  issue, which wakes the Claude thread watching that PR. One reply wakes one thread (H2.12, D-13).
- An ask for the owner, and the owner's answer from the page, are not quoted anywhere: the page shows the ask,
  and the answer goes only to the one who asked (H2.11).

`plan` is pure: it reads the event and the settings and says what to do. `carry_out` does it through GitHub.
"""

from __future__ import annotations

import json
import urllib.error
import urllib.request
from dataclasses import dataclass

from .asks import ASK_MARK, PAGE_MARK
from .derive import speaker
from .settings import Settings

QUOTE_LIMIT = 3000
API = "https://api.github.com"


@dataclass(frozen=True)
class Plan:
    issue: int
    remove_label: str | None = None  # take this label off the issue
    relay: str | None = None  # quote this onto the newest open PR that mentions the issue


def plan(event: str | None, payload: dict, s: Settings) -> Plan | None:
    if event != "issue_comment" or payload.get("action") != "created":
        return None
    issue, comment = payload.get("issue") or {}, payload.get("comment") or {}
    if issue.get("pull_request"):  # a comment on a PR is already where its thread watches
        return None
    who = speaker((comment.get("user") or {}).get("login", ""), comment.get("body") or "", s)
    if who in ("claude", "other"):
        return None
    labels = {(lb.get("name") if isinstance(lb, dict) else lb) for lb in issue.get("labels", [])}
    remove = s.needs_you_label if who == "you" and s.needs_you_label in labels else None
    body = comment.get("body") or ""
    if ASK_MARK in body or PAGE_MARK in body:  # between the owner and one asker: nobody else is woken
        return Plan(issue=issue["number"], remove_label=remove) if remove else None
    name = s.owner if who == "you" else next(a.name for a in s.agents if a.key == who)
    return Plan(issue=issue["number"], remove_label=remove, relay=quote(name, issue["number"], comment, agent=who != "you"))


def quote(name: str, issue: int, comment: dict, *, agent: bool) -> str:
    body = (comment.get("body") or "")[:QUOTE_LIMIT]
    lines = "\n".join(f"> {line}" for line in body.split("\n"))
    tail = ("_Relayed from an agent's comment. An agent's comment is never the owner's approval._" if agent
            else "_Relayed from the owner's own comment; the link above is the source._")
    return f"**{name} replied on #{issue}** ([comment]({comment.get('html_url', '')})):\n\n{lines}\n\n{tail}"


class GitHub:
    def __init__(self, repo: str, token: str, api: str = API):
        self.repo, self.token, self.api = repo, token, api

    def call(self, method: str, path: str, body: object = None):
        req = urllib.request.Request(f"{self.api}/repos/{self.repo}{path}", method=method,
                                     data=json.dumps(body).encode() if body is not None else None, headers={
            "Authorization": f"bearer {self.token}", "Accept": "application/vnd.github+json",
            "Content-Type": "application/json", "User-Agent": "status-sync"})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                text = r.read()
        except urllib.error.HTTPError as e:
            if e.code == 404 and method == "DELETE":  # the label was already gone
                return None
            raise
        return json.loads(text) if text else None

    def open_prs_mentioning(self, issue: int) -> list[int]:
        found: list[int] = []
        page = 1
        while True:
            events = self.call("GET", f"/issues/{issue}/timeline?per_page=100&page={page}") or []
            for e in events:
                src = (e.get("source") or {}).get("issue") or {}
                if e.get("event") == "cross-referenced" and "pull_request" in src and src.get("state") == "open":
                    if src["number"] not in found:
                        found.append(src["number"])
            if len(events) < 100:
                return found
            page += 1


def carry_out(p: Plan, gh: GitHub) -> list[str]:
    """Does the plan; returns one log line per thing done."""
    done = []
    if p.remove_label:
        gh.call("DELETE", f"/issues/{p.issue}/labels/{urllib.request.quote(p.remove_label)}")
        done.append(f"took '{p.remove_label}' off #{p.issue}")
    if p.relay:
        prs = gh.open_prs_mentioning(p.issue)
        if prs:
            gh.call("POST", f"/issues/{max(prs)}/comments", {"body": p.relay})  # the newest; the others stay asleep
        done.append(f"relayed #{p.issue} to " + (f"PR {max(prs)}" if prs else "no open PR; it shows on the page as Claude's turn"))
    return done
