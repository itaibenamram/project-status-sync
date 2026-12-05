import json
from pathlib import Path

from status_sync import cli, github, settings

DATA = Path(__file__).parent / "data"


def test_one_query_asks_for_every_epic_and_the_app_version():
    s = settings.load(DATA / "settings.yml")
    q = github.query(s)
    for n in (58, 32, 80):
        assert f"e{n}: issue(number: {n})" in q
    assert 'object(expression: "HEAD:finance/android/gradle.properties")' in q
    assert q.count("query(") == 1


def test_normalize_reads_checks_closes_and_merges():
    s = settings.load(DATA / "settings.yml")
    answer = json.loads((DATA / "graphql_answer.json").read_text())
    f = github.normalize(answer, s, now="2026-12-03T14:22:00Z", event=None, repo="o/r")
    pr = {p["number"]: p for p in f["pulls"]}
    assert pr[188]["checks"] == "failure" and pr[184]["checks"] == "pending" and pr[191]["checks"] is None
    assert pr[189]["closes"] == [170]
    assert [m["number"] for m in f["merged"]] == [183, 181, 180, 178, 160]  # unmerged PR 159 dropped
    assert f["app_version_text"].startswith("# app")


def test_describe_event():
    assert cli.describe_event("pull_request", {"action": "closed", "pull_request": {"number": 183, "merged": True}}) == "PR 183 merged"
    assert cli.describe_event("pull_request", {"action": "labeled", "pull_request": {"number": 184}, "label": {"name": "ready"}}) == "PR 184 labelled ready"
    assert cli.describe_event("issues", {"action": "closed", "issue": {"number": 169}}) == "issue #169 closed"
    assert cli.describe_event("issue_comment", {"issue": {"number": 150}}) == "comment on #150"
    assert cli.describe_event(None, {}) is None


def test_cli_derives_from_saved_facts(tmp_path):
    s = settings.load(DATA / "settings.yml")
    answer = json.loads((DATA / "graphql_answer.json").read_text())
    facts = github.normalize(answer, s, now="2026-12-03T14:22:00Z", event="PR 183 merged", repo="o/r")
    (tmp_path / "facts.json").write_text(json.dumps(facts))
    out = tmp_path / "status.json"
    assert cli.main(["--settings", str(DATA / "settings.yml"), "--facts", str(tmp_path / "facts.json"), "--out", str(out)]) == 0
    status = json.loads(out.read_text())
    assert status["version"] == 1 and len(status["needs_you"]) == 3


def test_a_cancelled_run_is_not_a_red_check():
    """This Action cancels its own older runs; GitHub's rollup calls that a failure, which left ready PRs unmerged."""
    from status_sync.github import _check_runs, _verdict
    run = lambda name, conclusion, status="COMPLETED": {"__typename": "CheckRun", "name": name, "status": status, "conclusion": conclusion, "completedAt": None}  # noqa: E731
    rollup = {"state": "FAILURE", "contexts": {"nodes": [run("refresh", "CANCELLED"), run("test", "SUCCESS"), run("kit", "SKIPPED")]}}
    runs = _check_runs(rollup)
    assert [r["name"] for r in runs] == ["test", "kit"] and _verdict(runs, "FAILURE") == "success"
    assert _verdict(_check_runs({"contexts": {"nodes": [run("test", "FAILURE"), run("lint", None, "IN_PROGRESS")]}}), "FAILURE") == "failure"
    assert _verdict(_check_runs({"contexts": {"nodes": [run("lint", None, "IN_PROGRESS")]}}), "PENDING") == "pending"
    assert _verdict([], "SUCCESS") == "success" and _verdict([], None) is None


def test_this_runs_own_job_is_not_a_running_check():
    """On a PR event this Action is itself a check on that PR; it must not make the PR wait for itself."""
    from status_sync.github import _check_runs, _verdict
    nodes = [{"__typename": "CheckRun", "name": "refresh", "status": "IN_PROGRESS", "conclusion": None, "completedAt": None},
             {"__typename": "CheckRun", "name": "test", "status": "COMPLETED", "conclusion": "SUCCESS", "completedAt": None}]
    assert _verdict(_check_runs({"contexts": {"nodes": nodes}}), None) == "pending"
    assert _verdict(_check_runs({"contexts": {"nodes": nodes}}, own_job="refresh"), None) == "success"
