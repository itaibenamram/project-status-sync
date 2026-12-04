"""The Status as a few lines of plain text, for agents: what needs the owner, what's stuck, who has what.

Times are absolute (UTC), so the text stays true however long it is cached.
"""

from __future__ import annotations

REF = {"issue": "#{n}", "pr": "PR {n}"}


def _ref(r: dict) -> str:
    return REF.get(r.get("kind", "pr"), "PR {n}").format(n=r["number"])


def _t(iso: str | None) -> str:
    return (iso or "")[5:16].replace("T", " ")  # "12-03 14:20"


def render(s: dict) -> str:
    people = s.get("people") or {}
    out = [f"# {s.get('repo') or 'project'} status at {s['generated_at']}" + (f", after {s['event']}" if s.get("event") else "")]
    needs = s["needs_you"]
    out.append(f"needs {people.get('you', 'you').lower()} ({len(needs)})" + (":" if needs else ": nothing"))
    out += [f"- {r.get('action', 'look at')} {_ref(r)} {r['title']} · since {_t(r['since'])}" for r in needs]
    w = s["work"]
    out.append(f"work: {w['stuck']} stuck, {w['moving']} moving")
    for r in w["items"]:
        who = people.get(r["waiting_on"], r["waiting_on"])
        note = f" · {r['note']}" if r.get("note") else ""
        out.append(f"- {r['state']} {_ref(r)} {r['title']} · next: {who}{note} · since {_t(r['since'])}")
    if s.get("epics"):
        out.append("epics:")
        out += [f"- #{e['number']} {e['title']}: {e['done']}/{e['done'] + e['in_progress'] + e['to_do']} done, "
                f"{e['in_progress']} in progress" for e in s["epics"]]
    week = s["merged"]["week"]
    out.append(f"merged in 7 days ({len(week)})" + (": " + "; ".join(f"PR {m['number']} {m['title']} {_t(m['merged_at'])}" for m in week) if week else ""))
    if s.get("app_version"):
        out.append(f"app version {s['app_version']}")
    return "\n".join(out) + "\n"
