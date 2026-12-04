"""Green PRs merge themselves (H1.10, D-3, D-4).

A PR labelled `ready` squash-merges once every check is green and the branch is up to date. A branch that
is behind is brought up to date first; its checks then run again and the next event merges it. The label
is the decision; this only does the waiting. Merging uses the owner's MERGE_TOKEN, so the workflows that run
after a merge (deploys) still start.
"""

from __future__ import annotations

from dataclasses import dataclass

from .replies import GitHub
from .settings import Settings

MERGEABLE = {"clean", "has_hooks", "unstable"}  # unstable: only non-required checks are failing; we check ours below


@dataclass(frozen=True)
class Step:
    number: int
    do: str  # "merge" or "update"
    sha: str | None
    title: str = ""


def plan(pulls: list[dict], s: Settings) -> list[Step]:
    steps = []
    for p in pulls:
        if p.get("draft") or s.ready_label not in p.get("labels", []):
            continue
        if p.get("checks") not in ("success", None):  # red or still running: wait for the next event
            continue
        state = p.get("merge_state")
        if state in MERGEABLE:
            steps.append(Step(p["number"], "merge", p.get("head_sha"), p.get("title", "")))
        elif state == "behind":
            steps.append(Step(p["number"], "update", p.get("head_sha"), p.get("title", "")))
    return steps


def carry_out(steps: list[Step], gh: GitHub) -> list[str]:
    done = []
    for st in steps:
        try:
            if st.do == "merge":
                gh.call("PUT", f"/pulls/{st.number}/merge", {"merge_method": "squash", "sha": st.sha,
                                                              "commit_title": f"{st.title} (#{st.number})"})
                done.append(f"merged PR {st.number}")
            else:
                gh.call("PUT", f"/pulls/{st.number}/update-branch", {"expected_head_sha": st.sha})
                done.append(f"brought PR {st.number} up to date; it merges when its checks pass")
        except Exception as e:  # one PR's refusal (a race, a new push) must not stop the others or the refresh
            done.append(f"left PR {st.number}: {getattr(e, 'code', '')} {e}".strip())
    return done
