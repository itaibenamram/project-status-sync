"""Pure: the open Ask on an item (flow 2, H2.7). No I/O.

An ask is a comment from Claude or an agent that carries the marker on its own line, then the question,
then up to four options:

    <!-- status:ask -->
    Should the export include closed accounts?
    - [ ] Only ones closed this year (recommended): adds the 4 accounts closed in 2025
    - [ ] Yes, all of them
    - [ ] No: open accounts only, as today

The newest one with no comment from the owner after it is open. The page's own answers carry PAGE_MARK.
"""

from __future__ import annotations

import re

from .settings import Settings

ASK_MARK = "<!-- status:ask -->"
PAGE_MARK = "<!-- status:page -->"
MAX_OPTIONS = 4
_OPTION = re.compile(r"^\s*[-*]\s*\[[ xX]?\]\s*(.+?)\s*$")
_REC = re.compile(r"\s*\(recommended\)\s*", re.I)
_FOR = re.compile(r"\A\s*For ([^:\n]{1,40}):[ \t]*(?:\n|\Z)")


def addressed(body: str, s: Settings) -> str | None:
    """Who a comment the page posted is for (flow 3, H3.4): the agent its first line names, "For <Agent>:",
    else Claude. None for a comment the page didn't post."""
    if PAGE_MARK not in (body or ""):
        return None
    m = _FOR.match(body)
    if not m:
        return "claude"
    name = m.group(1).strip().lower()
    agent = next((a for a in s.agents if name in (a.name.lower(), a.key.lower())), None)
    return agent.key if agent else "claude" if name == "claude" else None


def without_for(body: str) -> str:
    """The message under the "For <Agent>:" line."""
    return _FOR.sub("", body or "", count=1)


def parse(body: str) -> dict | None:
    """The question and options in one comment, or None when it isn't an ask."""
    lines = (body or "").splitlines()
    at = next((i for i, ln in enumerate(lines) if ln.strip() == ASK_MARK), None)
    if at is None:
        return None
    rest = [ln for ln in lines[at + 1:] if ln.strip()]
    if not rest or _OPTION.match(rest[0]):
        return None  # a marker with no question
    options = []
    for ln in rest[1:]:
        m = _OPTION.match(ln)
        if not m or len(options) == MAX_OPTIONS:
            break
        label, _, meaning = m.group(1).partition(":")
        recommended = bool(_REC.search(label))
        options.append({"label": _REC.sub(" ", label).strip(), "meaning": meaning.strip() or None, "recommended": recommended})
    options.sort(key=lambda o: not o["recommended"])  # the recommended one first, the rest in the asker's order
    return {"question": rest[0].strip(), "options": options}


def open_ask(comments: list[dict], s: Settings) -> dict | None:
    """`comments` are an item's, oldest first, each with `who` (derive._comments)."""
    found = None
    for c in comments:
        if c["who"] == "you":
            to = addressed(c.get("body", ""), s)
            if found and to and to != found["who"]:
                continue  # a line the owner sent someone else from the page (flow 3) answers nothing
            found = None  # the owner spoke after it: answered
        elif c["who"] != "other" and (ask := parse(c.get("body", ""))):
            agent = next((a for a in s.agents if a.key == c["who"]), None)
            found = {**ask, "who": c["who"], "at": c["created_at"], "webhook": bool(agent and agent.webhook)}
    return found
