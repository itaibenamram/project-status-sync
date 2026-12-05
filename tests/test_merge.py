"""H1.10: a PR labelled ready squash-merges once every check is green and its branch is up to date."""

import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import pytest

from status_sync import github, merge, replies, settings

DATA = Path(__file__).parent / "data"
S = settings.load(DATA / "settings.yml")


def pr(n, labels=("ready",), checks="success", state="clean", draft=False):
    return {"number": n, "title": f"PR {n}", "labels": list(labels), "checks": checks, "merge_state": state,
            "draft": draft, "head_sha": f"sha{n}"}


def test_only_ready_green_up_to_date_prs_merge():
    steps = merge.plan([
        pr(1),                                   # ready, green, clean: merges
        pr(2, labels=()),                        # not ready
        pr(3, checks="failure"),                 # red: waits
        pr(4, checks="pending"),                 # running: waits
        pr(5, state="behind"),                   # behind: brought up to date first
        pr(6, state="dirty"),                    # a conflict: left for its thread
        pr(7, state="blocked"),                  # a required review is missing
        pr(8, draft=True),                       # drafts never merge
        pr(9, checks=None),                      # a repo with no checks at all
    ], S)
    assert [(st.number, st.do, st.sha) for st in steps] == [(1, "merge", "sha1"), (5, "update", "sha5"), (9, "merge", "sha9")]


def test_the_read_carries_what_merging_needs():
    q = github.query(S)
    assert "mergeStateStatus headRefOid" in q
    answer = json.loads((DATA / "graphql_answer.json").read_text())
    node = answer["data"]["repository"]["pullRequests"]["nodes"][0]
    node |= {"mergeStateStatus": "BEHIND", "headRefOid": "abc"}
    f = github.normalize(answer, S, now="2026-12-03T14:22:00Z", event=None, repo="o/r")
    p = next(p for p in f["pulls"] if p["number"] == node["number"])
    assert (p["merge_state"], p["head_sha"]) == ("behind", "abc")


class FakeGitHub(BaseHTTPRequestHandler):
    calls: list = []

    def do_PUT(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        FakeGitHub.calls.append((self.path, body, self.headers["Authorization"]))
        if self.path.endswith("/3/merge"):  # the head moved since the read: GitHub refuses
            self.send_response(409)
            self.end_headers()
            self.wfile.write(b'{"message":"Head branch was modified"}')
            return
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b'{"merged":true}')

    def log_message(self, *a):
        pass


@pytest.fixture
def gh():
    FakeGitHub.calls = []
    srv = HTTPServer(("127.0.0.1", 0), FakeGitHub)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield replies.GitHub("o/r", "merge-token", api=f"http://127.0.0.1:{srv.server_port}")
    srv.shutdown()


def test_squash_merges_with_the_merge_token_and_the_read_sha(gh):
    done = merge.carry_out([merge.Step(1, "merge", "sha1", "Share grants export"), merge.Step(3, "merge", "sha3"),
                            merge.Step(5, "update", "sha5")], gh)
    assert FakeGitHub.calls[0] == ("/repos/o/r/pulls/1/merge",
                                   {"merge_method": "squash", "sha": "sha1", "commit_title": "Share grants export (#1)"},
                                   "bearer merge-token")
    assert FakeGitHub.calls[2][:2] == ("/repos/o/r/pulls/5/update-branch", {"expected_head_sha": "sha5"})
    assert done[0] == "merged PR 1"
    assert done[1].startswith("left PR 3: 409")
    assert done[2] == "brought PR 5 up to date; it merges when its checks pass"
