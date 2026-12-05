"""Pure: one open item's facts in, its Detail out (flow 2, H2.2 to H2.6). No I/O, no clock, no AI.

A Detail is what the page's panel shows for one row, and `text` is the same for an agent in at most
TEXT_LIMIT characters (about 300 tokens). Times are absolute, so a stored Detail stays true.
"""

from __future__ import annotations

import hashlib
import json
import re

from .asks import addressed, open_ask, without_for
from .derive import _comments, _name
from .settings import Settings

DETAIL_VERSION = 1
BODY_LIMIT = 600
COMMENT_LIMIT = 1500
COMMENTS = 5
TEXT_LIMIT = 1200
_THREAD = re.compile(r"\[project thread\]\((https://claude\.ai/[^)\s]+)\)")
_MENTION = re.compile(r"(?<![\w/])#(\d+)\b")
_HIDDEN = re.compile(r"<!--.*?-->", re.S)


def _clean(body: str, s: Settings) -> str:
    """A comment as people read it: no hidden markers, no Claude Code footer."""
    out = _HIDDEN.sub("", body or "")
    if s.claude_footer and s.claude_footer in out:
        out = out.split(s.claude_footer)[0].rstrip().removesuffix("_").rstrip().removesuffix("---").rstrip()
    return out.strip()


def _body(item: dict, s: Settings) -> str:
    lines = [ln for ln in _clean(item.get("body", ""), s).splitlines() if not ln.startswith("_Requested by ")]
    text = "\n".join(lines).strip()
    return text if len(text) <= BODY_LIMIT else text[: BODY_LIMIT - 1].rstrip() + "…"


def _comment(c: dict, s: Settings) -> dict:
    """A comment for the panel. One the owner sent from the page says who it was for (flow 3, H3.7)."""
    to = addressed(c["body"], s) if c["who"] == "you" else None
    body = _clean(without_for(c["body"]) if to and to != "claude" else c["body"], s)[:COMMENT_LIMIT]
    out = {"who": c["who"], "at": c["created_at"], "body": body}
    if to:
        out["to"] = to
    return out


def _reach(d: dict, s: Settings) -> list[str]:
    """The agents a line from the page can go to, whoever has the item first (flow 3, H3.2): Claude through
    the PR (an issue's newest open PR that mentions it), an agent through its webhook."""
    keys = (["claude"] if d["kind"] == "pr" or d.get("mentioned_by") else []) + [a.key for a in s.agents if a.webhook]
    return sorted(keys, key=lambda k: k != d.get("waiting_on"))


def _mentions(pull: dict) -> set[int]:
    return set(pull.get("closes", [])) | {int(n) for n in _MENTION.findall(pull.get("body", ""))}


def details(facts: dict, status: dict, s: Settings) -> dict[int, dict]:
    """One Detail per row of the Status, and one per epic."""
    rows = {r["number"]: r for r in status["needs_you"] + status["work"]["items"]}
    issues = {i["number"]: i for i in facts.get("issues", [])}
    pulls = {p["number"]: p for p in facts.get("pulls", [])}
    epics = {e["number"]: e for e in facts.get("epics", [])}
    titles = {n: x["title"] for n, x in (issues | pulls).items()}
    titles |= {x["number"]: x["title"] for e in epics.values() for x in e.get("sub_issues", []) if x.get("title")}
    titles |= {n: e["title"] for n, e in epics.items()}

    def ref(n: int) -> dict:
        return {"number": n, "title": titles.get(n)}

    out: dict[int, dict] = {}
    for n, row in rows.items():
        kind = row["kind"]
        item = pulls[n] if kind == "pr" else issues[n]
        spoken = sorted(_comments(item, s), key=lambda c: c["created_at"], reverse=True)
        ask = open_ask(_comments(item, s), s)
        d = {
            "v": DETAIL_VERSION,
            **{k: row.get(k) for k in ("kind", "number", "url", "waiting_on", "state", "since", "note")},
            "title": item["title"],  # the item's own title; an ask's question is in `ask`
            "epic": ref(row["epic"]) if row.get("epic") else None,
            "body": _body(item, s),
            "comments": [_comment(c, s) for c in spoken[:COMMENTS]],
            "comments_total": len(spoken),
        }
        if row.get("action"):
            d["action"] = row["action"]
        if ask:
            d["ask"] = ask
        if kind == "pr":
            d["checks"] = item.get("check_runs", [])
            d["size"] = item.get("size")
            d["closes"] = [ref(x) for x in item.get("closes", [])]
            m = _THREAD.search(item.get("body", ""))
            d["thread"] = m.group(1) if m else None
        else:
            d["mentioned_by"] = [ref(p["number"]) for p in pulls.values() if n in _mentions(p)]
        d["reach"] = _reach(d, s)
        if kind != "pr" and d["mentioned_by"]:
            d["claude_pr"] = max(x["number"] for x in d["mentioned_by"])
        d["text"] = text(d, s)
        out[n] = d

    # A PR merged this week opens in the panel too: what it was, its checks, its size and what was said.
    done = {p["number"]: p for p in facts.get("merged_pulls", [])}
    for m in status["merged"]["week"]:
        item = done.get(m["number"])
        if not item or m["number"] in out:
            continue
        spoken = sorted(_comments(item, s), key=lambda c: c["created_at"], reverse=True)
        thread = _THREAD.search(item.get("body", ""))
        d = {
            "v": DETAIL_VERSION, "kind": "pr", "number": m["number"], "url": m.get("url"), "title": item["title"],
            "state": "merged", "since": m["merged_at"], "epic": None, "body": _body(item, s),
            "comments": [_comment(c, s) for c in spoken[:COMMENTS]], "comments_total": len(spoken),
            "checks": item.get("check_runs", []), "size": item.get("size"),
            "closes": [ref(x) for x in item.get("closes", [])], "thread": thread.group(1) if thread else None,
        }
        d["text"] = text(d, s)
        out[m["number"]] = d

    in_pr = {x for p in pulls.values() for x in p.get("closes", [])}
    for n, e in epics.items():
        subs = [{"number": x["number"], "title": x.get("title"),
                 "state": "done" if x["closed"] else "in progress" if x["number"] in in_pr else "to do"}
                for x in e.get("sub_issues", [])]
        d = {"v": DETAIL_VERSION, "kind": "epic", "number": n, "title": e["title"], "url": e.get("url"), "subs": subs}
        d["text"] = text(d, s)
        out[n] = d
    return out


def _t(iso: str | None) -> str:
    return (iso or "")[5:16].replace("T", " ")  # "12-03 14:20"


def _one_line(body: str, limit: int) -> str:
    flat = " ".join(body.split())
    return flat if len(flat) <= limit else flat[: limit - 1].rstrip() + "…"


def text(d: dict, s: Settings) -> str:
    """The Detail as a few lines, never more than TEXT_LIMIT characters (H2.6)."""
    if d["kind"] == "epic":
        by = {k: [x for x in d["subs"] if x["state"] == k] for k in ("in progress", "to do", "done")}
        lines = [f"epic #{d['number']} {d['title']}: {len(by['done'])}/{len(d['subs'])} done"]
        for k in ("in progress", "to do"):
            if by[k]:
                lines.append(f"{k}: " + "; ".join(f"#{x['number']} {x['title'] or ''}".strip() for x in by[k]))
        return _fit(lines, [])
    name = "PR" if d["kind"] == "pr" else "issue"
    head = f"{name} {'' if d['kind'] == 'pr' else '#'}{d['number']} {d['title']}"
    if d.get("state") == "merged":
        facts = [f"merged {_t(d['since'])}"]
    else:
        facts = [f"next: {_name(d['waiting_on'], s).lower()}", d["state"], f"since {_t(d['since'])}"]
    if d.get("action"):
        facts.insert(1, f"needs you to {d['action']}")
    if d.get("epic"):
        facts.append(f"epic #{d['epic']['number']}")
    if d.get("closes"):
        facts.append("closes " + " ".join(f"#{x['number']}" for x in d["closes"]))
    if d.get("mentioned_by"):
        facts.append("PRs " + " ".join(str(x["number"]) for x in d["mentioned_by"]))
    lines = [head, " · ".join(facts)]
    if d.get("ask"):
        a = d["ask"]
        lines.append(f"{_name(a['who'], s).lower()} asks: {a['question']}" + ("".join(f" | {o['label']}" for o in a["options"])))
    if d.get("thread"):
        lines.append(f"thread: {d['thread']}")
    if d.get("checks"):
        mark = {"fail": "FAIL", "pass": "ok", "run": "running"}
        lines.append("checks: " + " | ".join(f"{mark[c['state']]} {c['name']}" for c in d["checks"]))
    if d.get("size"):
        z = d["size"]
        lines.append(f"size: {z['files']} files +{z['added']} -{z['removed']}")
    said = [(f"{_name(c['who'], s).lower()} {_t(c['at'])}: ", c["body"]) for c in d["comments"][:3]]
    return _fit(lines, said)


def _fit(lines: list[str], said: list[tuple[str, str]]) -> str:
    fixed = "\n".join(_one_line(ln, 300) for ln in lines)[: TEXT_LIMIT - 1]
    room = TEXT_LIMIT - len(fixed) - 1
    each = max(40, room // len(said) - 20) if said else 0
    out = fixed
    for head, body in said:
        line = "\n" + head + _one_line(body, each)
        if len(out) + len(line) + 1 > TEXT_LIMIT:
            break
        out += line
    return out + "\n"


def digest(d: dict) -> str:
    """Changes only when the Detail does, so an event rewrites just the items it changed."""
    return hashlib.sha256(json.dumps(d, sort_keys=True, separators=(",", ":")).encode()).hexdigest()[:12]
