"""H1.8: one token is enough. Runs against a local stand-in of the Cloudflare API routes the Action uses."""

import json
import re
import urllib.parse
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import pytest

from status_sync import cli, cloudflare, derive, github, settings, text

DATA = Path(__file__).parent / "data"
ROOT = Path(__file__).parent.parent


class FakeCloudflare(BaseHTTPRequestHandler):
    """Just the routes the Action calls, with the state a real account would keep."""

    state: dict = {}

    def _send(self, code, result=None, raw=None):
        body = raw if raw is not None else json.dumps({"success": code < 400, "result": result, "errors": [] if code < 400 else [{"message": "no"}]}).encode()
        self.send_response(code)
        self.end_headers()
        self.wfile.write(body)

    def _route(self, method):
        st = FakeCloudflare.state
        st["calls"].append(f"{method} {self.path.split('?')[0]}")
        if self.headers.get("Authorization") != "Bearer cf-token":
            return self._send(403)
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        p = self.path.split("?")[0]
        if p == "/client/v4/accounts":
            return self._send(200, [{"id": "acc1", "name": "Itai"}])
        if p == "/client/v4/accounts/acc1/storage/kv/namespaces":
            if method == "POST":
                ns = {"id": "ns1", "title": json.loads(body)["title"]}
                st["namespaces"].append(ns)
                return self._send(200, ns)
            return self._send(200, st["namespaces"])
        if m := re.fullmatch(r"/client/v4/accounts/acc1/storage/kv/namespaces/ns1/values/(.+)", p):
            assert "/" not in m.group(1), "a KV key must be one encoded path segment"
            key = urllib.parse.unquote(m.group(1))
            if method == "PUT":
                st["kv"][key] = body
                return self._send(200, None)
            if method == "DELETE":
                st["kv"].pop(key, None)
                return self._send(200, None)
            return self._send(200, raw=st["kv"][key]) if key in st["kv"] else self._send(404)
        if p == "/client/v4/accounts/acc1/workers/scripts/project-status/secrets":
            if not st.get("deployed", True):
                return self._send(404)
            st.setdefault("secrets", {})[json.loads(body)["name"]] = json.loads(body)["text"]
            return self._send(200, None)
        if m := re.fullmatch(r"/client/v4/accounts/acc1/workers/scripts/project-status/secrets/(\w+)", p):
            st.setdefault("secrets", {}).pop(m.group(1), None)
            return self._send(200, None)
        if p == "/client/v4/accounts/acc1/workers/subdomain":
            return self._send(200, {"subdomain": "itai"})
        if p == "/client/v4/accounts/acc1/access/organizations":
            return self._send(200, {"auth_domain": "itai.cloudflareaccess.com"})
        if p == "/client/v4/accounts/acc1/access/apps":
            if method == "POST":
                app = json.loads(body) | {"aud": "aud-123"}
                st["apps"].append(app)
                return self._send(200, app)
            return self._send(200, st["apps"])
        return self._send(404)

    def do_GET(self):
        self._route("GET")

    def do_POST(self):
        self._route("POST")

    def do_PUT(self):
        self._route("PUT")

    def do_DELETE(self):
        self._route("DELETE")

    def log_message(self, *a):
        pass


@pytest.fixture
def cf_api():
    FakeCloudflare.state = {"calls": [], "namespaces": [], "kv": {}, "apps": []}
    srv = HTTPServer(("127.0.0.1", 0), FakeCloudflare)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_port}/client/v4"
    srv.shutdown()


def status():
    s = settings.load(DATA / "settings.yml")
    facts = github.normalize(json.loads((DATA / "graphql_answer.json").read_text()), s, now="2026-12-03T14:22:00Z",
                             event="PR 183 merged", repo="itaibenamram/Personal-finance")
    return s, facts, derive.derive(facts, s)


def test_one_token_sets_up_storage_and_access_once(cf_api):
    cf = cloudflare.Cloudflare("cf-token", api=cf_api)
    site = cloudflare.ensure(cf, viewers=["owner@example.com"])
    assert (site.account, site.namespace, site.host, site.team, site.aud) == (
        "acc1", "ns1", "project-status.itai.workers.dev", "https://itai.cloudflareaccess.com", "aud-123")
    assert site.made == ["KV namespace project-status", "Access app for project-status.itai.workers.dev"]
    app = FakeCloudflare.state["apps"][0]
    assert app["type"] == "self_hosted" and app["policies"][0]["include"] == [{"email": {"email": "owner@example.com"}}]

    again = cloudflare.ensure(cf, viewers=["owner@example.com"])  # every later run finds what's there
    assert again.made == [] and again.aud == "aud-123" and len(FakeCloudflare.state["apps"]) == 1


def test_without_viewers_the_page_stays_closed_and_says_why(cf_api):
    site = cloudflare.ensure(cloudflare.Cloudflare("cf-token", api=cf_api), viewers=[])
    assert site.aud is None and "viewers:" in site.notes[0]


def test_a_wrong_token_fails_the_run(cf_api):
    with pytest.raises(cloudflare.CloudflareError):
        cloudflare.ensure(cloudflare.Cloudflare("wrong", api=cf_api), viewers=[])


def test_cli_publishes_status_and_text_and_deploys_the_page_only_when_it_changed(cf_api, tmp_path, monkeypatch, capsys):
    s, facts, _ = status()
    (tmp_path / "facts.json").write_text(json.dumps(facts))
    (tmp_path / "settings.yml").write_text((DATA / "settings.yml").read_text() + "viewers: [owner@example.com]\n")
    outputs = tmp_path / "out.txt"
    for k, v in {"CLOUDFLARE_API_TOKEN": "cf-token", "CLOUDFLARE_API_BASE": cf_api, "GITHUB_OUTPUT": str(outputs)}.items():
        monkeypatch.setenv(k, v)
    args = ["--settings", str(tmp_path / "settings.yml"), "--facts", str(tmp_path / "facts.json"),
            "--out", str(tmp_path / "status.json"), "--cloudflare", "--page-dir", str(ROOT / "page")]
    assert cli.main(args) == 0
    kv = FakeCloudflare.state["kv"]
    assert json.loads(kv["status:itaibenamram/Personal-finance"]) == json.loads((tmp_path / "status.json").read_text())
    assert kv["text:itaibenamram/Personal-finance"].decode().startswith("# itaibenamram/Personal-finance status")
    out = dict(line.split("=", 1) for line in outputs.read_text().split())
    assert out["deploy"] == "true" and out["aud"] == "aud-123" and out["url"] == "https://project-status.itai.workers.dev/itaibenamram/Personal-finance"
    assert "model calls: 0" in capsys.readouterr().err

    assert cli.main(["--mark-deployed", out["hash"]]) == 0
    outputs.write_text("")
    assert cli.main(args) == 0
    assert dict(line.split("=", 1) for line in outputs.read_text().split())["deploy"] == "false"


def test_no_token_means_no_cloudflare(tmp_path, monkeypatch, capsys):
    s, facts, _ = status()
    (tmp_path / "facts.json").write_text(json.dumps(facts))
    monkeypatch.delenv("CLOUDFLARE_API_TOKEN", raising=False)
    assert cli.main(["--settings", str(DATA / "settings.yml"), "--facts", str(tmp_path / "facts.json"),
                     "--out", str(tmp_path / "s.json"), "--cloudflare"]) == 0
    assert "skipped" in capsys.readouterr().err


def test_text_view_is_short_and_complete():
    _, _, st = status()
    t = text.render(st)
    assert t.splitlines()[:3] == [
        "# itaibenamram/Personal-finance status at 2026-12-03T14:22:00Z, after PR 183 merged",
        "needs you (3):",
        "- decide #131 Keep or drop the idea: US estate tax · since 12-02 10:00",
    ]
    assert "- fixing PR 188 See what you spent at the same place before · next: Claude · a check is red" in t
    assert "- #58 The everyday Sunup app: 3/8 done, 2 in progress" in t
    assert len(t) < 2500  # about 600 tokens for 15 open items


def test_the_page_fixture_is_what_derive_writes_today():
    """page/test reads tests/data/status.json; this keeps it the engine's real output."""
    assert status()[2] == json.loads((DATA / "status.json").read_text())


# H2.8, H2.13
def test_the_reply_token_and_webhooks_reach_the_page_as_secrets_only_when_they_change(cf_api):
    cf = cloudflare.Cloudflare("cf-token", api=cf_api)
    site = cloudflare.ensure(cf, viewers=["owner@example.com"])
    repo = "itaibenamram/Personal-finance"
    assert cloudflare.hand_over(cf, site, repo, reply_token=None, webhooks=None) == []  # nothing to give, nothing called
    hooks = "grok https://bots.example.com/r/grok k-grok\n"
    assert cloudflare.hand_over(cf, site, repo, reply_token="gh-token", webhooks=hooks) == [
        "set REPLY_ITAIBENAMRAM_PERSONAL_FINANCE", "set HOOKS_ITAIBENAMRAM_PERSONAL_FINANCE"]
    st = FakeCloudflare.state
    assert st["secrets"] == {"REPLY_ITAIBENAMRAM_PERSONAL_FINANCE": "gh-token", "HOOKS_ITAIBENAMRAM_PERSONAL_FINANCE": hooks.strip()}
    assert not any(b"gh-token" in v or b"k-grok" in v for v in st["kv"].values())  # never in KV
    before = len(st["calls"])
    assert cloudflare.hand_over(cf, site, repo, reply_token="gh-token", webhooks=hooks) == []
    assert len(st["calls"]) == before + 1  # one read of the mark, no writes
    assert cloudflare.hand_over(cf, site, repo, reply_token="gh-token", webhooks=None) == ["set REPLY_ITAIBENAMRAM_PERSONAL_FINANCE"]
    assert "HOOKS_ITAIBENAMRAM_PERSONAL_FINANCE" not in st["secrets"]


def test_secrets_wait_for_the_first_deploy(cf_api):
    cf = cloudflare.Cloudflare("cf-token", api=cf_api)
    site = cloudflare.ensure(cf, viewers=["owner@example.com"])
    FakeCloudflare.state["deployed"] = False
    assert cloudflare.hand_over(cf, site, "o/r", reply_token="t", webhooks=None)[0].startswith("waiting for the page")
    FakeCloudflare.state["deployed"] = True
    assert cloudflare.hand_over(cf, site, "o/r", reply_token="t", webhooks=None) == ["set REPLY_O_R"]
