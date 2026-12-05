"""Flow 2, the detail panel (checks H2.2 to H2.6), from the Dec 3 example in tests/data."""

import copy
import json
from pathlib import Path

import pytest

from status_sync import cli, cloudflare, derive, detail, github, settings
from test_cloudflare import FakeCloudflare, cf_api  # noqa: F401  (the local stand-in for Cloudflare)

DATA = Path(__file__).parent / "data"
REPO = "itaibenamram/Personal-finance"


@pytest.fixture(scope="module")
def s():
    return settings.load(DATA / "settings.yml")


@pytest.fixture(scope="module")
def facts(s):
    answer = json.loads((DATA / "graphql_answer.json").read_text())
    return github.normalize(answer, s, now="2026-12-03T14:22:00Z", event="PR 183 merged", repo=REPO)


@pytest.fixture(scope="module")
def all_details(facts, s):
    return detail.details(facts, derive.derive(facts, s), s)


def test_there_is_one_detail_per_row_and_per_epic(facts, s, all_details):
    status = derive.derive(facts, s)
    rows = {r["number"] for r in status["needs_you"] + status["work"]["items"]}
    assert set(all_details) == rows | {58, 32, 80} | {183}  # and the merged PR whose detail was read
    assert 191 not in all_details  # a draft has no row, so no detail


# H2.2
def test_a_pr_detail_says_what_it_is_who_has_it_its_state_and_its_claude_thread(all_details):
    d = all_details[188]
    assert (d["kind"], d["title"], d["waiting_on"], d["state"]) == ("pr", "See what you spent at the same place before", "claude", "fixing")
    assert d["url"].endswith("/pull/188")
    assert d["thread"] == "https://claude.ai/code/project/chan_01?thread=cmsg_02"
    assert d["body"].startswith("Shows what you spent") and "Requested by" not in d["body"] and "attribution" not in d["body"]
    assert all_details[174]["action"] == "approve" and all_details[174]["thread"] is None


# H2.3
def test_a_pr_detail_lists_each_check_and_its_size(all_details):
    d = all_details[188]
    assert [(c["name"], c["state"]) for c in d["checks"]] == [
        ("test · android", "fail"), ("lint", "pass"), ("kit", "pass"), ("deploy preview", "run")]
    assert d["size"] == {"files": 6, "added": 214, "removed": 38}


# H2.4
def test_the_conversation_is_the_last_five_newest_first_without_the_relay_or_footers(facts, s, all_details):
    d = all_details[188]
    assert [c["who"] for c in d["comments"]] == ["claude", "sunny", "you", "claude"]  # the relay bot is left out
    assert d["comments"][0]["body"] == "Pushed the payee matcher. One test fails on the Cal date format (DD/MM in the export); fixing it now."
    assert d["comments_total"] == 4

    many = copy.deepcopy(facts)
    pr = next(p for p in many["pulls"] if p["number"] == 188)
    pr["comments"] += [{"author": "itaibenamram", "body": f"note {i}", "created_at": f"2026-12-03T14:1{i}:00Z"} for i in range(4)]
    more = detail.details(many, derive.derive(many, s), s)[188]
    assert len(more["comments"]) == 5 and more["comments_total"] == 8 and more["comments"][0]["body"] == "note 3"


def test_links_name_the_issue_a_pr_closes_the_prs_that_mention_an_issue_and_the_epic(all_details):
    assert all_details[188]["closes"] == [{"number": 169, "title": "Payee history for one place"}]
    assert all_details[188]["epic"] == {"number": 58, "title": "The everyday Sunup app"}
    assert all_details[176]["mentioned_by"] == [{"number": 188, "title": "See what you spent at the same place before"}]


# H2.5
def test_a_pr_merged_this_week_has_a_detail_with_its_checks_size_and_conversation(all_details):
    d = all_details[183]
    assert (d["kind"], d["state"], d["since"]) == ("pr", "merged", "2026-12-03T14:20:00Z")
    assert [c["name"] for c in d["checks"]] == ["test · android", "lint"] and d["size"]["files"] == 9
    assert d["comments"][0]["body"] == "Rebased on main; the chart test is green again." and "reach" not in d
    assert d["text"].splitlines()[1] == "merged 12-03 14:20 · closes #160"


def test_an_epic_detail_lists_its_sub_issues_with_their_state(all_details):
    subs = {x["number"]: x["state"] for x in all_details[58]["subs"]}
    assert subs == {100: "done", 101: "done", 102: "done", 142: "to do", 169: "in progress", 171: "in progress", 176: "to do", 150: "to do"}
    assert all_details[58]["subs"][4]["title"] == "Payee history for one place"


# H2.6
def test_an_agent_reads_a_detail_as_short_text_under_300_tokens(all_details):
    t = all_details[188]["text"]
    assert t.splitlines()[:5] == [
        "PR 188 See what you spent at the same place before",
        "next: claude · fixing · since 12-03 14:04 · epic #58 · closes #169",
        "thread: https://claude.ai/code/project/chan_01?thread=cmsg_02",
        "checks: FAIL test · android | ok lint | ok kit | running deploy preview",
        "size: 6 files +214 -38",
    ]
    assert t.splitlines()[5].startswith("claude 12-03 14:04: Pushed the payee matcher.")
    assert all(len(d["text"]) <= detail.TEXT_LIMIT for d in all_details.values())
    assert all_details[58]["text"].startswith("epic #58 The everyday Sunup app: 3/8 done\nin progress: #169 Payee history")


def test_text_stays_under_the_limit_however_long_the_comments_are(facts, s):
    long = copy.deepcopy(facts)
    pr = next(p for p in long["pulls"] if p["number"] == 188)
    for c in pr["comments"]:
        c["body"] = "word " * 2000
    t = detail.details(long, derive.derive(long, s), s)[188]["text"]
    assert len(t) <= detail.TEXT_LIMIT and t.count("\n") >= 7


def test_cli_prints_one_items_text(facts, tmp_path, capsys):
    (tmp_path / "facts.json").write_text(json.dumps(facts))
    args = ["--settings", str(DATA / "settings.yml"), "--facts", str(tmp_path / "facts.json"), "--text", "--item"]
    assert cli.main([*args, "188"]) == 0
    assert capsys.readouterr().out.startswith("PR 188 See what you spent")
    with pytest.raises(SystemExit, match="999 isn't an open item"):
        cli.main([*args, "999"])


def test_an_event_rewrites_only_the_details_it_changed_and_removes_closed_ones(cf_api, facts, s):  # noqa: F811
    cf = cloudflare.Cloudflare("cf-token", api=cf_api)
    site = cloudflare.ensure(cf, viewers=["owner@example.com"])
    status = derive.derive(facts, s)
    first = cloudflare.publish(cf, site, REPO, status, "t", detail.details(facts, status, s))
    kv = FakeCloudflare.state["kv"]
    assert len(first) == 16 and json.loads(kv[f"detail:{REPO}#188"])["size"]["files"] == 6

    assert cloudflare.publish(cf, site, REPO, status, "t", detail.details(facts, status, s)) == []  # nothing changed

    later = copy.deepcopy(facts)
    later["pulls"] = [p for p in later["pulls"] if p["number"] != 189]  # merged
    next(p for p in later["pulls"] if p["number"] == 184)["comments"].append(
        {"author": "itaibenamram", "body": "Looks right.", "created_at": "2026-12-03T14:21:00Z"})
    status2 = derive.derive(later, s)
    assert sorted(cloudflare.publish(cf, site, REPO, status2, "t", detail.details(later, status2, s))) == [
        "removed 189", "wrote 184", "wrote 32"]  # epic 32 loses the PR that had one of its issues in progress
    assert f"detail:{REPO}#189" not in kv and "189" not in json.loads(kv[f"meta:details:{REPO}"])


def test_the_page_fixture_is_what_detail_writes_today(all_details):
    """page/test reads tests/data/details.json; this keeps it the engine's real output."""
    assert {str(n): d for n, d in all_details.items()} == json.loads((DATA / "details.json").read_text())
