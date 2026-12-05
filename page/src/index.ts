// The Status Worker: one page per project at /<owner>/<repo> (.json for the Status, .txt for agents), from KV,
// and one detail per open item at /<owner>/<repo>/<number> (flow 2), all behind Cloudflare Access. "/" lists the projects, or opens the only one.

import { teamKeys, verifyAccess, type Jwk } from "./access";
import { renderEmpty, renderIndex, renderStatus, type Detail, type Status } from "./render";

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
  
  const team = env.ACCESS_TEAM_DOMAIN.replace(/\/+$/, "");
  if (!team || !env.ACCESS_AUD) return new Response("Access is not set up for this page", { status: 503, headers: HEADERS });
  const now = deps.now();
  const token = req.headers.get("Cf-Access-Jwt-Assertion");
  const who = await verifyAccess(token, await deps.keys(team, now), { aud: env.ACCESS_AUD, issuer: team, now });
  if (!who) return new Response("Sign in through Cloudflare Access", { status: 403, headers: HEADERS });

  // One page per project: /<owner>/<repo>, with .json (the Status) and .txt (short text for agents).
  if (url.pathname === "/") {
    const { keys } = await env.STATUS.list({ prefix: "status:" });
    const repos = keys.map((k) => k.name.slice("status:".length)).sort();
    if (repos.length === 1) return Response.redirect(new URL(`/${repos[0]}`, url).toString(), 302);
    return html(renderIndex(repos));
  }
  const m = url.pathname.match(/^\/([\w.-]+\/[\w.-]+?)(?:\/(\d+))?(\.json|\.txt)?$/);
  if (!m) return new Response("Not found", { status: 404, headers: HEADERS });
  const [, repo, num, ext] = m;
  if (num) {
    // One item's detail: the panel beside the list, or .txt (short text for agents) and .json.
    const stored = await env.STATUS.get(`detail:${repo}#${num}`);
    const detail = stored ? (JSON.parse(stored) as Detail) : null;
    if (ext === ".txt") {
      return new Response(detail?.text ?? "No detail yet.\n", { status: detail ? 200 : 404, headers: { ...HEADERS, "Content-Type": "text/plain; charset=utf-8" } });
    }
    if (ext === ".json") {
      return new Response(stored ?? "null", { status: stored ? 200 : 404, headers: { ...HEADERS, "Content-Type": "application/json" } });
    }
    const status = await env.STATUS.get(`status:${repo}`);
    if (!status) return html(renderEmpty(repo), 404);
    return html(renderStatus(JSON.parse(status) as Status, new Date(now), { number: Number(num), detail }));
  }
  if (ext === ".txt") {
    const body = await env.STATUS.get(`text:${repo}`);
    return new Response(body ?? "No status yet.\n", { status: body ? 200 : 404, headers: { ...HEADERS, "Content-Type": "text/plain; charset=utf-8" } });
  }
  const raw = await env.STATUS.get(`status:${repo}`);
  if (ext === ".json") {
    return new Response(raw ?? "null", { status: raw ? 200 : 404, headers: { ...HEADERS, "Content-Type": "application/json" } });
  }
  return html(raw ? renderStatus(JSON.parse(raw) as Status, new Date(now)) : renderEmpty(repo), raw ? 200 : 404);
}

const html = (body: string, status = 200) =>
  new Response(body, { status, headers: { ...HEADERS, "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": PAGE_CSP } });

export default {
  fetch: (req: Request, env: Env) => handle(req, env, { now: Date.now, keys: teamKeys }),
} satisfies ExportedHandler<Env>;
