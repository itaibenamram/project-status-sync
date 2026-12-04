// The Status Worker: "/" is the page and "/status.json" the Status, both from KV, both behind Cloudflare Access.

import { teamKeys, verifyAccess, type Jwk } from "./access";
import { renderEmpty, renderStatus, type Status } from "./render";

export interface Env {
  STATUS: KVNamespace;
  ACCESS_TEAM_DOMAIN: string;
  ACCESS_AUD: string;
}

export interface Deps {
  now: () => number;
  keys: (team: string, now: number) => Promise<Jwk[]>;
}

const HEADERS = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
};
const PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

export async function handle(req: Request, env: Env, deps: Deps): Promise<Response> {
  const url = new URL(req.url);
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: HEADERS });
  if (url.pathname !== "/" && url.pathname !== "/status.json") return new Response("Not found", { status: 404, headers: HEADERS });

  const team = env.ACCESS_TEAM_DOMAIN.replace(/\/+$/, "");
  if (!team || !env.ACCESS_AUD) return new Response("Access is not set up for this page", { status: 503, headers: HEADERS });
  const now = deps.now();
  const token = req.headers.get("Cf-Access-Jwt-Assertion");
  const who = await verifyAccess(token, await deps.keys(team, now), { aud: env.ACCESS_AUD, issuer: team, now });
  if (!who) return new Response("Sign in through Cloudflare Access", { status: 403, headers: HEADERS });

  const raw = await env.STATUS.get("status");
  if (url.pathname === "/status.json") {
    return new Response(raw ?? "null", { status: raw ? 200 : 404, headers: { ...HEADERS, "Content-Type": "application/json" } });
  }
  const html = raw ? renderStatus(JSON.parse(raw) as Status, new Date(now)) : renderEmpty();
  return new Response(html, { headers: { ...HEADERS, "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": PAGE_CSP } });
}

export default {
  fetch: (req: Request, env: Env) => handle(req, env, { now: Date.now, keys: teamKeys }),
} satisfies ExportedHandler<Env>;
