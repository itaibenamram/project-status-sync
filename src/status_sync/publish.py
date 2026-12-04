"""Write the Status to Cloudflare KV, where the page Worker reads it (H1.8).

One PUT of one JSON value under the key `status`. Each refresh replaces the last.
"""

from __future__ import annotations

import json
import os
import urllib.request
from dataclasses import dataclass

KEY = "status"
API = "https://api.cloudflare.com/client/v4"


@dataclass(frozen=True)
class Target:
    account_id: str
    namespace_id: str
    token: str
    api: str = API

    @classmethod
    def from_env(cls, env: dict[str, str] | None = None) -> "Target | None":
        """The KV namespace named by the environment, or None when it isn't set up yet."""
        env = os.environ if env is None else env
        names = ("CLOUDFLARE_ACCOUNT_ID", "STATUS_KV_NAMESPACE_ID", "CLOUDFLARE_API_TOKEN")
        if not all(env.get(n) for n in names):
            return None
        return cls(*(env[n] for n in names), api=env.get("CLOUDFLARE_API_BASE") or API)

    def url(self) -> str:
        return f"{self.api}/accounts/{self.account_id}/storage/kv/namespaces/{self.namespace_id}/values/{KEY}"


def publish(status: dict, target: Target, *, timeout: float = 20) -> None:
    body = json.dumps(status, separators=(",", ":")).encode()
    req = urllib.request.Request(
        target.url(),
        data=body,
        method="PUT",
        headers={"Authorization": f"Bearer {target.token}", "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=timeout) as r:
        answer = json.loads(r.read() or b"{}")
    if answer.get("success") is False:
        raise RuntimeError(f"Cloudflare refused the write: {answer.get('errors')}")
