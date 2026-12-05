"""Everything the page needs in Cloudflare, from one API token (H1.8).

On each run `ensure` finds or creates, in this order, and changes nothing that is already right:
  1. the account (the only one the token can see, unless one is named);
  2. the KV namespace `project-status`, which holds every project's Status;
  3. the Access application on the page's workers.dev host, letting in the settings' viewers.
Then `publish` writes this project's Status and its text view. The page Worker itself is deployed by the
Action with wrangler, only when its code changed since the last deploy (the `meta:page` key).
"""

from __future__ import annotations

import hashlib
import json
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path

API = "https://api.cloudflare.com/client/v4"
NAMESPACE = "project-status"
WORKER = "project-status"
PAGE_KEY = "meta:page"


class CloudflareError(RuntimeError):
    pass


@dataclass
class Cloudflare:
    token: str
    api: str = API

    def call(self, method: str, path: str, body: object = None, *, raw: bytes | None = None,
             ctype: str = "application/json", parse: bool = True):
        data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
        req = urllib.request.Request(f"{self.api}{path}", data=data, method=method, headers={
            "Authorization": f"Bearer {self.token}", "Content-Type": ctype, "User-Agent": "status-sync"})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                text = r.read()
        except urllib.error.HTTPError as e:
            if e.code == 404 and not parse:
                return None
            detail = e.read().decode(errors="replace")[:300]
            raise CloudflareError(f"{method} {path}: {e.code} {detail}") from None
        if not parse:
            return text
        answer = json.loads(text or b"{}")
        if answer.get("success") is False:
            raise CloudflareError(f"{method} {path}: {answer.get('errors')}")
        return answer.get("result")


@dataclass
class Site:
    account: str
    namespace: str
    host: str | None = None
    team: str | None = None
    aud: str | None = None
    made: list[str] = field(default_factory=list)  # what this run created, for the log
    notes: list[str] = field(default_factory=list)  # what the owner still has to do, if anything

    @property
    def url(self) -> str | None:
        return f"https://{self.host}" if self.host else None


def ensure(cf: Cloudflare, *, viewers: list[str], account: str | None = None) -> Site:
    if not account:
        accounts = cf.call("GET", "/accounts?per_page=50") or []
        if len(accounts) != 1:
            raise CloudflareError(f"The token sees {len(accounts)} accounts; name one with cloudflare-account-id")
        account = accounts[0]["id"]
    site = Site(account=account, namespace="")
    site.namespace = _namespace(cf, site)
    sub = (cf.call("GET", f"/accounts/{account}/workers/subdomain") or {}).get("subdomain")
    if not sub:
        site.notes.append("Turn on workers.dev once: Workers & Pages › Overview shows your subdomain.")
        return site
    site.host = f"{WORKER}.{sub}.workers.dev"
    _access(cf, site, viewers)
    return site


def _namespace(cf: Cloudflare, site: Site) -> str:
    for ns in cf.call("GET", f"/accounts/{site.account}/storage/kv/namespaces?per_page=100") or []:
        if ns.get("title") == NAMESPACE:
            return ns["id"]
    site.made.append(f"KV namespace {NAMESPACE}")
    return cf.call("POST", f"/accounts/{site.account}/storage/kv/namespaces", {"title": NAMESPACE})["id"]


def _access(cf: Cloudflare, site: Site, viewers: list[str]) -> None:
    try:
        org = cf.call("GET", f"/accounts/{site.account}/access/organizations") or {}
    except CloudflareError:
        org = {}
    if not org.get("auth_domain"):
        site.notes.append("Open Zero Trust once in the Cloudflare dashboard to pick a team name; the page stays closed until then.")
        return
    site.team = f"https://{org['auth_domain']}"
    for app in cf.call("GET", f"/accounts/{site.account}/access/apps?per_page=100") or []:
        if app.get("domain") == site.host:
            site.aud = app["aud"]
            return
    if not viewers:
        site.notes.append("Add your email under `viewers:` in the settings file, so the page knows who may open it.")
        return
    app = cf.call("POST", f"/accounts/{site.account}/access/apps", {
        "type": "self_hosted",
        "name": "Project status",
        "domain": site.host,
        "session_duration": "720h",
        "app_launcher_visible": True,
        "policies": [{"name": "Viewers", "decision": "allow",
                      "include": [{"email": {"email": e}} for e in viewers]}],
    })
    site.aud = app["aud"]
    site.made.append(f"Access app for {site.host}")


def _kv(site: Site, key: str) -> str:
    # Keys hold "/" (status:owner/repo), so they must be encoded as one path segment.
    return f"/accounts/{site.account}/storage/kv/namespaces/{site.namespace}/values/{urllib.parse.quote(key, safe='')}"


def publish(cf: Cloudflare, site: Site, repo: str, status: dict, text: str, details: dict[int, dict] | None = None) -> list[str]:
    """One project's Status and its text view, under status:<owner>/<repo> and text:<owner>/<repo>,
    and one Detail per open item under detail:<owner>/<repo>#<number> (H2.6).

    Only the Details this event changed are written, and those of closed items are removed. The digests of
    what is stored are kept in meta:details:<owner>/<repo>. Returns what it did to the Details, for the log.
    """
    _put(cf, _kv(site, f"status:{repo}"), json.dumps(status, separators=(",", ":")).encode(), "application/json")
    _put(cf, _kv(site, f"text:{repo}"), text.encode(), "text/plain; charset=utf-8")
    if details is None:
        return []
    from .detail import digest  # pure; kept out of the module top so this file stays about Cloudflare

    index_path = _kv(site, f"meta:details:{repo}")
    got = cf.call("GET", index_path, parse=False)
    before: dict[str, str] = json.loads(got) if got else {}
    now = {str(n): digest(d) for n, d in details.items()}
    done = []
    for n, d in details.items():
        if before.get(str(n)) != now[str(n)]:
            _put(cf, _kv(site, f"detail:{repo}#{n}"), json.dumps(d, separators=(",", ":")).encode(), "application/json")
            done.append(f"wrote {n}")
    for n in before.keys() - now.keys():
        cf.call("DELETE", _kv(site, f"detail:{repo}#{n}"), parse=False)
        done.append(f"removed {n}")
    if before != now:
        _put(cf, index_path, json.dumps(now, separators=(",", ":")).encode(), "application/json")
    return done


def _put(cf: Cloudflare, path: str, body: bytes, ctype: str, tries: int = 4) -> None:
    """A namespace made seconds ago can answer "not found" for a moment; wait it out briefly."""
    for i in range(tries):
        try:
            cf.call("PUT", path, raw=body, ctype=ctype)
            return
        except CloudflareError as e:
            if "10013" not in str(e) or i == tries - 1:
                raise
            time.sleep(2 * (i + 1))


def secret_name(prefix: str, repo: str) -> str:
    """A repo's own secret on the one Worker that serves every project (page/src/deliver.ts reads the same name)."""
    return f"{prefix}_" + "".join(c if c.isalnum() and c.isascii() else "_" for c in repo.upper())


def hand_over(cf: Cloudflare, site: Site, repo: str, *, reply_token: str | None, webhooks: str | None) -> list[str]:
    """Give the page what it needs to answer for this repo (H2.8, H2.13): the owner's token to comment with, and
    the agents' webhook lines. They go in as Worker secrets, never into KV or the browser, and only when they
    changed since the last hand-over. Returns what it did, for the log.
    """
    wanted = {secret_name("REPLY", repo): reply_token or "", secret_name("HOOKS", repo): (webhooks or "").strip()}
    mark = hashlib.sha256(json.dumps(wanted, sort_keys=True).encode()).hexdigest()[:16]
    key = _kv(site, f"meta:secrets:{repo}")
    got = cf.call("GET", key, parse=False)
    if (got.decode() if got else hashlib.sha256(json.dumps(dict.fromkeys(wanted, ""), sort_keys=True).encode()).hexdigest()[:16]) == mark:
        return []
    base = f"/accounts/{site.account}/workers/scripts/{WORKER}/secrets"
    done = []
    try:
        for name, value in wanted.items():
            if value:
                cf.call("PUT", base, {"name": name, "text": value, "type": "secret_text"})
                done.append(f"set {name}")
            else:
                cf.call("DELETE", f"{base}/{name}", parse=False)
    except CloudflareError as e:
        # The page isn't deployed yet on a first run; the next event hands them over.
        return [f"waiting for the page ({str(e)[:80]})"]
    _put(cf, key, mark.encode(), "text/plain")
    return done or ["cleared"]


def page_hash(page_dir: Path, kit_dir: Path) -> str:
    """Changes whenever the deployed page would change: its code, its lockfile, the kit's styles and icons."""
    h = hashlib.sha256()
    files = sorted((page_dir / "src").rglob("*.ts")) + [page_dir / "package-lock.json", page_dir / "wrangler.jsonc",
                                                          kit_dir / "kit.css", kit_dir / "icons.svg"]
    for f in files:
        if f.name.endswith(".gen.ts"):
            continue
        h.update(f.relative_to(page_dir.parent).as_posix().encode() + b"\0" + f.read_bytes())
    return h.hexdigest()[:16]


def deployed_hash(cf: Cloudflare, site: Site) -> str | None:
    got = cf.call("GET", _kv(site, PAGE_KEY), parse=False)
    return got.decode() if got else None


def mark_deployed(cf: Cloudflare, site: Site, digest: str) -> None:
    _put(cf, _kv(site, PAGE_KEY), digest.encode(), "text/plain")
