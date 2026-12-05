// The Status Worker: one page per project at /<owner>/<repo> (.json for the Status, .txt for agents), from KV,
// and one detail per open item at /<owner>/<repo>/<number> (flow 2), all behind Cloudflare Access. "/" lists the projects, or opens the only one.

import { teamKeys, verifyAccess, type Jwk } from "./access";
import { MAX_TEXT, deliver, hookFor, mention, secretName, tell, type Answer, type Fetcher } from "./deliver";
import { renderEmpty, renderIndex, renderRefused, renderStatus, type Answered, type Detail, type Status, type Told } from "./render";

export interface Env {
  STATUS: KVNamespace;
  ACCESS_TEAM_DOMAIN: string;
  ACCESS_AUD: string;
}

export interface Deps {
  now: () => number;
  keys: (team: string, now: number) => Promise<Jwk[]>;
  fetch?: Fetcher; // GitHub and the agents' webhooks; tests pass their own
}

const HEADERS = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "same-origin", // not no-referrer: that makes browsers send "Origin: null" with the page's own form posts
  "X-Frame-Options": "DENY",
};
const PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

export async function handle(req: Request, env: Env, deps: Deps): Promise<Response> {
  const url = new URL(req.url);
  const answering = req.method === "POST" && /\/\d+\/answer$/.test(url.pathname);
  const telling = req.method === "POST" && /\/\d+\/tell$/.test(url.pathname);
  if (req.method !== "GET" && req.method !== "HEAD" && !answering && !telling) return new Response("Method not allowed", { status: 405, headers: HEADERS });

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
  if (answering) return answer(req, url, env, deps, who, now);
  if (telling) return told(req, url, env, deps, who, now);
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
    return html(renderStatus(JSON.parse(status) as Status, new Date(now), await opened(env, repo, Number(num), detail, JSON.parse(status) as Status, who)));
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

/** A post is the page's own when the browser says so (Sec-Fetch-Site), or, without that header, when its Origin
 *  is ours. Origin alone isn't enough: under some referrer policies a browser sends "Origin: null" with a
 *  same-origin form post, which is what refused the first live message. */
function fromPage(req: Request, url: URL): boolean {
  const site = req.headers.get("Sec-Fetch-Site");
  if (site) return site === "same-origin";
  return req.headers.get("Origin") === url.origin;
}

const secrets = (env: Env) => env as unknown as Record<string, string | undefined>;
const isOwner = (s: Status, who: string) => !!s.owner_email && s.owner_email.toLowerCase() === who.toLowerCase();

/** What the panel needs besides the Detail: who is looking, whether the page can post, and a just-sent answer. */
async function opened(env: Env, repo: string, number: number, detail: Detail | null, s: Status, who: string) {
  const sent = detail?.ask ? await env.STATUS.get(`answered:${repo}#${number}`) : null;
  return {
    number, detail,
    owner: isOwner(s, who),
    token: !!secrets(env)[secretName("REPLY", repo)],
    answered: sent ? (JSON.parse(sent) as Answered) : null,
    reach: reachOf(env, repo, detail),
  };
}

/** Who a line from this item can go to: the Detail's reach, less the agents whose webhook the page doesn't hold. */
function reachOf(env: Env, repo: string, detail: Detail | null): string[] {
  const hooks = secrets(env)[secretName("HOOKS", repo)];
  return (detail?.reach ?? []).filter((w) => w === "claude" || !!hookFor(hooks, w));
}

/** POST /<owner>/<repo>/<number>/tell: one line to one agent (flow 3, H3.3, H3.4). Owner only, same origin only. */
async function told(req: Request, url: URL, env: Env, deps: Deps, who: string, now: number): Promise<Response> {
  const m = url.pathname.match(/^\/([\w.-]+\/[\w.-]+?)\/(\d+)\/tell$/);
  if (!m) return new Response("Not found", { status: 404, headers: HEADERS });
  const [, repo, num] = m;
  const refuse = (why: string, status = 403) => html(renderRefused(why, `/${repo}/${num}`), status);
  if (!fromPage(req, url)) return refuse("This didn't come from the page itself, so nothing was sent");
  const raw = await env.STATUS.get(`status:${repo}`);
  if (!raw) return refuse("Not found", 404);
  const s = JSON.parse(raw) as Status;
  if (!isOwner(s, who)) return refuse("Only the owner tells agents here");
  const token = secrets(env)[secretName("REPLY", repo)];
  if (!token) return refuse("The page has no reply token for this project", 409);
  const stored = await env.STATUS.get(`detail:${repo}#${num}`);
  const detail = stored ? (JSON.parse(stored) as Detail) : null;
  const reach = reachOf(env, repo, detail);
  if (!detail || !reach.length) return refuse("This item reaches no agent", 409);

  const form = await req.formData();
  const typed = String(form.get("text") ?? "").trim();
  if (typed.length > MAX_TEXT) return refuse(`A message is at most ${MAX_TEXT} characters`, 400);
  const names = Object.fromEntries(Object.keys(s.people).filter((k) => k !== "you").map((k) => [k, s.people[k]]));
  const at = mention(typed, names);
  const to = at.to ?? String(form.get("to") ?? "");
  if (!at.text) return refuse("Write a line", 400);
  const name = s.people[to] ?? to;
  const back = async (t: Told, status: number) =>
    html(renderStatus(s, new Date(now), { ...(await opened(env, repo, Number(num), detail, s, who)), told: t }), status);
  if (at.unknown) return back({ to: reach[0], text: typed, why: `No agent is called ${at.unknown}. Nothing was sent.` }, 400);
  if (!reach.includes(to)) return back({ to: reach[0], text: typed, why: `${name} can't be reached from this item. Nothing was sent.` }, 400);

  const r = await tell(deps.fetch ?? ((u, init) => fetch(u, init)), {
    repo, number: Number(num), url: detail.url, to, name, text: at.text, token,
    hooks: secrets(env)[secretName("HOOKS", repo)], from: "owner", // never the sign-in's email: the body leaves for another service
    claudePr: detail.claude_pr,
  });
  if (!r.sent) return back({ to, text: at.text, why: `${name} wasn't reached, so nothing was sent. Your line is kept.` }, 502);
  if (!r.recorded) return back({ to, text: "", why: `Sent to ${name}, but GitHub said ${r.status}, so it isn't in the conversation.` }, 200);
  return Response.redirect(new URL(`/${repo}/${num}`, url).toString(), 303);
}

/** POST /<owner>/<repo>/<number>/answer: the page's one write (H2.8, H2.10, H2.11). Owner only, same origin only. */
async function answer(req: Request, url: URL, env: Env, deps: Deps, who: string, now: number): Promise<Response> {
  const m = url.pathname.match(/^\/([\w.-]+\/[\w.-]+?)\/(\d+)\/answer$/);
  if (!m) return new Response("Not found", { status: 404, headers: HEADERS });
  const [, repo, num] = m;
  const refuse = (why: string, status = 403) => html(renderRefused(why, `/${repo}/${num}`), status);
  if (!fromPage(req, url)) return refuse("This didn't come from the page itself, so nothing was sent");
  const raw = await env.STATUS.get(`status:${repo}`);
  if (!raw) return refuse("Not found", 404);
  const s = JSON.parse(raw) as Status;
  if (!isOwner(s, who)) return refuse("Only the owner answers here");
  const token = secrets(env)[secretName("REPLY", repo)];
  if (!token) return refuse("The page has no reply token for this project", 409);
  const stored = await env.STATUS.get(`detail:${repo}#${num}`);
  const detail = stored ? (JSON.parse(stored) as Detail) : null;
  const panelUrl = new URL(`/${repo}/${num}`, url).toString();
  if (!detail?.ask) return Response.redirect(panelUrl, 303); // already answered, or nothing was asked

  const form = await req.formData();
  const typed = String(form.get("text") ?? "").trim();
  const pick = Number(form.get("choice") ?? 0);
  const option = pick >= 1 ? detail.ask.options[pick - 1] : undefined;
  if (typed.length > MAX_TEXT) return refuse(`An answer is at most ${MAX_TEXT} characters`, 400);
  const a: Answer | null = option ? { label: option.label, meaning: option.meaning } : typed ? { label: typed, meaning: null } : null;
  if (!a) return refuse("Pick an option or write a line", 400);

  const sent = await deliver(deps.fetch ?? ((u, init) => fetch(u, init)), {
    repo, number: Number(num), url: detail.url, ask: detail.ask, answer: a, token,
    hooks: secrets(env)[secretName("HOOKS", repo)], from: "owner", // never the sign-in's email: the body leaves for another service
    askerName: s.people[detail.ask.who],
  });
  if (!sent.ok) {
    // GitHub refused: nothing was sent anywhere. Say so and keep what was typed.
    const open = { ...(await opened(env, repo, Number(num), detail, s, who)), notSent: { status: sent.status, text: option ? "" : typed } };
    return html(renderStatus(s, new Date(now), open), 502);
  }
  const mark: Answered = { ask_at: detail.ask.at, choice: option ? pick : 0, text: a.label, at: new Date(now).toISOString(), delivered: sent.delivered };
  await env.STATUS.put(`answered:${repo}#${num}`, JSON.stringify(mark), { expirationTtl: 3600 });
  return Response.redirect(panelUrl, 303);
}

const html = (body: string, status = 200) =>
  new Response(body, { status, headers: { ...HEADERS, "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": PAGE_CSP } });

export default {
  fetch: (req: Request, env: Env) => handle(req, env, { now: Date.now, keys: teamKeys }),
} satisfies ExportedHandler<Env>;
