"""Pure rules: GitHub facts in, one Status out. No I/O, no clock, no AI.

`facts` is the normalized read from github.py (see tests/data for real examples).
Every rule here is a check in kit/stories/checks.md (H1.1 to H1.7).
"""

from __future__ import annotations

import re
from datetime import datetime, timedelta

from .asks import addressed, open_ask
from .settings import Settings

STATUS_VERSION = 1
LATEST_MERGES = 3


def _t(iso: str) -> datetime:
    return datetime.fromisoformat(iso.replace("Z", "+00:00"))


def speaker(login: str, body: str, s: Settings) -> str:
    """Who wrote a comment: "you", an agent key, "claude" or "other".

    A comment from the owner's account that carries the Claude Code footer is Claude's,
    not the owner's (edge case in the story).
    """
    if s.claude_footer and s.claude_footer in (body or ""):
        return "claude"
    if login.lower() == s.owner.lower():
        return "you"
    agent = s.agent_for(login)
    if agent:
        return agent.key
    if login.lower() in (x.lower() for x in s.claude_logins):
        return "claude"
    return "other"


def _comments(item: dict, s: Settings) -> list[dict]:
    ignore = {x.lower() for x in s.ignore_logins}
    out = []
    for c in item.get("comments", []):
        if c["author"].lower() in ignore:
            continue
        out.append({**c, "who": speaker(c["author"], c.get("body", ""), s)})
    return sorted(out, key=lambda c: c["created_at"])


def last_activity(item: dict, kind: str, s: Settings) -> str:
    """Latest commit, comment or CI-relevant change: the clock for Quiet (D-5)."""
    times = [item["created_at"]]
    times += [c["created_at"] for c in _comments(item, s)]
    if kind == "pr" and item.get("last_commit_at"):
        times.append(item["last_commit_at"])
    if item.get("checks_completed_at"):
        times.append(item["checks_completed_at"])
    return max(times, key=_t)


def _name(key: str, s: Settings) -> str:
    if key == "you":
        return "You"
    if key == "claude":
        return "Claude"
    agent = next((a for a in s.agents if a.key == key), None)
    return agent.name if agent else key


def waiting_on(item: dict, kind: str, s: Settings) -> tuple[str, str | None]:
    """Who has the item next (H1.2), and a short note on why when it isn't obvious."""
    labels = set(item.get("labels", []))
    if s.needs_you_label in labels or (kind == "pr" and s.story_label in labels):
        return "you", None
    comments = _comments(item, s)
    spoken = [c for c in comments if c["who"] != "other"]
    last = spoken[-1] if spoken else None
    if last and last["who"] == "you" and (to := addressed(last.get("body", ""), s)) not in (None, "claude"):
        return to, "asked"  # the owner told that agent from the page (flow 3)
    if last and last["who"] != "claude":
        # The last word is the owner's or an agent's, with no Claude reply after it.
        return "claude", f"{_name(last['who'], s)} replied"
    for login in item.get("assignees", []):
        agent = s.agent_for(login)
        if agent:
            return agent.key, "asked"
    return "claude", None


def action_for(item: dict, kind: str, s: Settings) -> str:
    """The one action on an item that needs you (H1.1)."""
    labels = set(item.get("labels", []))
    if kind == "pr" and s.story_label in labels:
        return "approve"
    if kind == "pr":
        return "merge"
    return "decide"


def state_of(item: dict, kind: str, now: datetime, s: Settings) -> str:
    """fixing, quiet, ready, running or moving. Only fixing and quiet are stuck (H1.3, H1.4)."""
    checks = item.get("checks")
    if kind == "pr" and checks == "failure":
        return "fixing"
    if now - _t(last_activity(item, kind, s)) >= timedelta(hours=s.quiet_hours):
        return "quiet"
    if kind == "pr" and s.ready_label in item.get("labels", []) and checks == "success":
        return "ready"
    if kind == "pr" and checks == "pending":
        return "running"
    return "moving"


def _checks_note(item: dict) -> str | None:
    return {"failure": "a check is red", "pending": "checks running", "success": "checks passed"}.get(
        item.get("checks") or ""
    )


def _epic_of(item: dict, kind: str, parents: dict[int, int], epics: set[int]) -> int | None:
    if kind == "issue":
        p = item.get("parent")
        return p if p in epics else None
    for n in item.get("closes", []):
        if n in epics:
            return n
        if parents.get(n) in epics:
            return parents[n]
    return None


def _row(item: dict, kind: str, now: datetime, s: Settings, parents, epics) -> dict:
    who, why = waiting_on(item, kind, s)
    state = state_of(item, kind, now, s)
    since = last_activity(item, kind, s)
    note = why if why else _checks_note(item) if kind == "pr" else None
    ask = open_ask(_comments(item, s), s)
    if ask:  # H2.7: an open ask needs the owner, with the question as the row's title
        who, note, since = "you", f"{_name(ask['who'], s)} asks", ask["at"]
    row = {
        "kind": kind,
        "number": item["number"],
        "title": ask["question"] if ask else item["title"],
        "url": item.get("url"),
        "waiting_on": who,
        "state": state,
        "since": since,
        "note": note,
        "epic": _epic_of(item, kind, parents, epics),
    }
    if who == "you":
        row["action"] = "answer" if ask else action_for(item, kind, s)
    return row


_STUCK_ORDER = {"fixing": 0, "quiet": 1}


def derive(facts: dict, s: Settings) -> dict:
    now = _t(facts["now"])
    epics = set(s.epics)
    # An issue's epic: its parent, or the epic that lists it as a sub-issue (closed or not open here).
    parents = {x["number"]: e["number"] for e in facts.get("epics", []) for x in e.get("sub_issues", [])}
    parents |= {i["number"]: i["parent"] for i in facts.get("issues", []) if i.get("parent")}
    rows = [_row(i, "issue", now, s, parents, epics) for i in facts.get("issues", []) if i["number"] not in epics]
    # A draft has no row, unless its thread is asking the owner something.
    rows += [_row(p, "pr", now, s, parents, epics) for p in facts.get("pulls", [])
             if not p.get("draft") or open_ask(_comments(p, s), s)]

    # H1.1: what needs you, oldest first. An item that needs you shows only here.
    needs = sorted((r for r in rows if r["waiting_on"] == "you"), key=lambda r: _t(r["since"]))
    rest = [r for r in rows if r["waiting_on"] != "you"]

    # H1.3, H1.4: stuck (fixing, then quiet) first, oldest first; then the rest, newest first.
    stuck = sorted((r for r in rest if r["state"] in _STUCK_ORDER), key=lambda r: (_STUCK_ORDER[r["state"]], _t(r["since"])))
    moving = sorted((r for r in rest if r["state"] not in _STUCK_ORDER), key=lambda r: _t(r["since"]), reverse=True)

    # H1.6: done = closed sub-issue; in progress = open and named by an open PR; the rest to do.
    in_pr = {n for p in facts.get("pulls", []) for n in p.get("closes", [])}
    epic_rows = []
    by_number = {e["number"]: e for e in facts.get("epics", [])}
    for n in s.epics:
        e = by_number.get(n)
        if not e:
            continue
        subs = e.get("sub_issues", [])
        done = sum(1 for x in subs if x["closed"])
        prog = sum(1 for x in subs if not x["closed"] and x["number"] in in_pr)
        epic_rows.append({"number": n, "title": e["title"], "url": e.get("url"), "done": done, "in_progress": prog, "to_do": len(subs) - done - prog})

    # H1.5: merged in the last N days, newest first; the latest three up front.
    cutoff = now - timedelta(days=s.merged_days)
    week = sorted((m for m in facts.get("merged", []) if _t(m["merged_at"]) >= cutoff), key=lambda m: _t(m["merged_at"]), reverse=True)
    week = [{"number": m["number"], "title": m["title"], "url": m.get("url"), "merged_at": m["merged_at"]} for m in week]

    return {
        "version": STATUS_VERSION,
        "repo": facts.get("repo"),
        "generated_at": facts["now"],  # H1.7: when it changed
        "event": facts.get("event"),  # H1.7: and which event changed it
        "needs_you": needs,
        "work": {"stuck": len(stuck), "moving": len(moving), "items": stuck + moving},
        "epics": epic_rows,
        "merged": {"latest": week[:LATEST_MERGES], "week": week},
        "app_version": app_version(facts.get("app_version_text"), s),
        "open_work": bool(needs or stuck or moving),  # the page warns when behind only while work is open
        "people": {a.key: a.name for a in s.agents} | {"claude": "Claude", "you": "You"},
        "marks": {a.key: a.icon for a in s.agents if a.icon} | {"claude": "claude"},  # icon per actor
        "owner_email": s.owner_email,  # whose sign-in may answer an ask on the page (H2.10)
    }


def app_version(text: str | None, s: Settings) -> str | None:
    """Read `key=value` or `key: value` from the app version file the settings name."""
    if not text or not s.app_version_key:
        return None
    m = re.search(rf"^\s*{re.escape(s.app_version_key)}\s*[=:]\s*['\"]?([^'\"\s]+)", text, re.M)
    return m.group(1) if m else None
