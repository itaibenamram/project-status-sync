"""H1.8: the Status is written to KV as one value, against a local HTTP server (no mocks)."""

import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import pytest

from status_sync import cli, publish

DATA = Path(__file__).parent / "data"


class KV(BaseHTTPRequestHandler):
    """The one Cloudflare KV route the Action uses: PUT a value under a key."""

    store: dict = {}
    seen: list = []

    def do_PUT(self):
        body = self.rfile.read(int(self.headers["Content-Length"]))
        KV.seen.append((self.path, self.headers.get("Authorization"), self.headers.get("Content-Type")))
        ok = self.headers.get("Authorization") == "Bearer t0k"
        if ok:
            KV.store[self.path] = body
        self.send_response(200 if ok else 403)
        self.end_headers()
        self.wfile.write(json.dumps({"success": ok, "errors": [] if ok else [{"message": "bad token"}]}).encode())

    def log_message(self, *a):
        pass


@pytest.fixture
def kv():
    KV.store, KV.seen = {}, []
    srv = HTTPServer(("127.0.0.1", 0), KV)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_port}/client/v4"
    srv.shutdown()


def env(api, token="t0k"):
    return {"CLOUDFLARE_ACCOUNT_ID": "acc", "STATUS_KV_NAMESPACE_ID": "ns", "CLOUDFLARE_API_TOKEN": token, "CLOUDFLARE_API_BASE": api}


def test_publish_writes_one_value_under_status(kv):
    publish.publish({"version": 1, "needs_you": []}, publish.Target.from_env(env(kv)))
    path = "/client/v4/accounts/acc/storage/kv/namespaces/ns/values/status"
    assert list(KV.store) == [path]
    assert json.loads(KV.store[path]) == {"version": 1, "needs_you": []}
    assert KV.seen[0][2] == "application/json"


def test_a_refused_write_fails_the_run(kv):
    with pytest.raises(Exception):
        publish.publish({"version": 1}, publish.Target.from_env(env(kv, token="wrong")))
    assert KV.store == {}


def test_not_set_up_yet_means_no_target():
    assert publish.Target.from_env({}) is None
    assert publish.Target.from_env({"CLOUDFLARE_ACCOUNT_ID": "acc"}) is None


def test_cli_publishes_the_status_it_derived(kv, tmp_path, monkeypatch, capsys):
    from status_sync import github, settings

    s = settings.load(DATA / "settings.yml")
    facts = github.normalize(json.loads((DATA / "graphql_answer.json").read_text()), s,
                             now="2026-12-03T14:22:00Z", event="PR 183 merged", repo="o/r")
    (tmp_path / "facts.json").write_text(json.dumps(facts))
    for k, v in env(kv).items():
        monkeypatch.setenv(k, v)
    out = tmp_path / "status.json"
    assert cli.main(["--settings", str(DATA / "settings.yml"), "--facts", str(tmp_path / "facts.json"),
                     "--out", str(out), "--publish"]) == 0
    written = json.loads(next(iter(KV.store.values())))
    assert written == json.loads(out.read_text())
    assert written["marks"] == {"grok": "sparkles", "sunny": "sun", "claude": "claude"}
    assert "model calls: 0" in capsys.readouterr().err


def test_the_page_fixture_is_what_derive_writes_today():
    """page/test reads tests/data/status.json; this keeps it the engine's real output."""
    from status_sync import derive, github, settings

    s = settings.load(DATA / "settings.yml")
    facts = github.normalize(json.loads((DATA / "graphql_answer.json").read_text()), s, now="2026-12-03T14:22:00Z",
                             event="PR 183 merged", repo="itaibenamram/Personal-finance")
    assert derive.derive(facts, s) == json.loads((DATA / "status.json").read_text())
