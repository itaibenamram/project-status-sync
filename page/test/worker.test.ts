// The Worker against local KV (Miniflare): Access first, then the page and the Status from KV.
import { env } from "cloudflare:test";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import details from "../../tests/data/details.json";
import fixture from "../../tests/data/status.json";
import type { Jwk } from "../src/access";
import { handle, type Env } from "../src/index";

const TEAM = "https://test.cloudflareaccess.com";
const AUD = "test-aud";
const NOW = Date.parse("2026-12-03T14:24:00Z");
const enc = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const b64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

let pair: CryptoKeyPair;
let keys: Jwk[];
async function token(claims: Record<string, unknown>, kid = "k1", signer = pair.privateKey) {
  const head = `${enc({ alg: "RS256", kid })}.${enc({ aud: [AUD], iss: TEAM, exp: NOW / 1000 + 3600, email: "owner@example.com", ...claims })}`;
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", signer, new TextEncoder().encode(head));
  return `${head}.${b64(sig)}`;
}
const e = () => env as unknown as Env;
const get = (path: string, jwt?: string) =>
  handle(new Request(`https://status.example.com${path}`, { headers: jwt ? { "Cf-Access-Jwt-Assertion": jwt } : {} }), e(), {
    now: () => NOW,
    keys: async () => keys,
  });

beforeAll(async () => {
  pair = (await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  keys = [{ ...((await crypto.subtle.exportKey("jwk", pair.publicKey)) as JsonWebKey), kid: "k1" }];
});
const REPO = "itaibenamram/Personal-finance";
beforeEach(async () => {
  for (const { name } of (await e().STATUS.list()).keys) await e().STATUS.delete(name);
  await e().STATUS.put(`status:${REPO}`, JSON.stringify(fixture));
  await e().STATUS.put(`text:${REPO}`, "# itaibenamram/Personal-finance status at 2026-12-03T14:22:00Z\n");
});

describe("Access", () => {
  it("refuses a request with no Access token", async () => {
    expect((await get("/")).status).toBe(403);
    expect((await get("/status.json")).status).toBe(403);
  });
  it("refuses a token for another application, an expired one, or one signed by someone else", async () => {
    expect((await get("/", await token({ aud: ["other"] }))).status).toBe(403);
    expect((await get("/", await token({ exp: NOW / 1000 - 1 }))).status).toBe(403);
    expect((await get("/", await token({ iss: "https://evil.cloudflareaccess.com" }))).status).toBe(403);
    const other = (await crypto.subtle.generateKey(
      { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
      true,
      ["sign", "verify"],
    )) as CryptoKeyPair;
    expect((await get("/", await token({}, "k1", other.privateKey))).status).toBe(403);
  });
  it("shows nothing until Access is set up", async () => {
    const r = await handle(new Request("https://status.example.com/"), { ...e(), ACCESS_AUD: "" }, { now: () => NOW, keys: async () => keys });
    expect(r.status).toBe(503);
  });
});

describe("the page from KV", () => {
  it("serves each project's page at /<owner>/<repo>", async () => {
    const r = await get(`/${REPO}`, await token({}));
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Type")).toContain("text/html");
    expect(r.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
    expect(await r.text()).toContain("3 things</span> need you");
  });
  it("serves the Status at .json and the short text for agents at .txt", async () => {
    const jwt = await token({});
    const j = await get(`/${REPO}.json`, jwt);
    expect(await j.json()).toEqual(fixture);
    expect(j.headers.get("Cache-Control")).toBe("no-store");
    const t = await get(`/${REPO}.txt`, jwt);
    expect(t.headers.get("Content-Type")).toContain("text/plain");
    expect(await t.text()).toMatch(/^# itaibenamram\/Personal-finance status/);
  });
  it("opens the only project from /, and lists them when there are more", async () => {
    const jwt = await token({});
    const one = await get("/", jwt);
    expect(one.status).toBe(302);
    expect(one.headers.get("Location")).toBe(`https://status.example.com/${REPO}`);
    await e().STATUS.put("status:itaibenamram/project-status-sync", JSON.stringify(fixture));
    const list = await (await get("/", jwt)).text();
    expect(list).toContain('href="/itaibenamram/Personal-finance"');
    expect(list).toContain('href="/itaibenamram/project-status-sync"');
  });
  it("explains itself before a project's first refresh", async () => {
    const jwt = await token({});
    const r = await get("/someone/else", jwt);
    expect(r.status).toBe(404);
    expect(await r.text()).toContain("Nothing has been published for someone/else");
    expect((await get("/someone/else.json", jwt)).status).toBe(404);
  });
  it("serves an item's detail as a panel, as short text for agents, and as JSON (H2.1, H2.6)", async () => {
    const jwt = await token({});
    await e().STATUS.put(`detail:${REPO}#188`, JSON.stringify((details as Record<string, unknown>)["188"]));
    const page = await get(`/${REPO}/188`, jwt);
    expect(page.status).toBe(200);
    expect(page.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
    const html = await page.text();
    expect(html).toContain('class="item open"');
    expect(html).toContain("Checks");
    const t = await get(`/${REPO}/188.txt`, jwt);
    expect(t.headers.get("Content-Type")).toContain("text/plain");
    const body = await t.text();
    expect(body).toMatch(/^PR 188 See what you spent/);
    expect(body.length).toBeLessThanOrEqual(1200); // about 300 tokens
    expect(((await (await get(`/${REPO}/188.json`, jwt)).json()) as { number: number }).number).toBe(188);
    expect((await get(`/${REPO}/188`)).status).toBe(403); // Access first, as everywhere
  });
  it("opens an item with no stored detail from its row, and says so for agents", async () => {
    const jwt = await token({});
    const page = await get(`/${REPO}/184`, jwt);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("No detail is stored for this one yet");
    expect((await get(`/${REPO}/184.txt`, jwt)).status).toBe(404);
    expect((await get("/someone/else/5", jwt)).status).toBe(404);
  });
  it("has no other routes and takes no writes", async () => {
    const jwt = await token({});
    expect((await get("/a/b/c", jwt)).status).toBe(404);
    expect((await get("/a/b/5/6", jwt)).status).toBe(404);
    const put = await handle(new Request(`https://status.example.com/${REPO}.json`, { method: "PUT", body: "{}", headers: { "Cf-Access-Jwt-Assertion": jwt } }), e(), { now: () => NOW, keys: async () => keys });
    expect(put.status).toBe(405);
  });
});

// Flow 2: the page's one write. GitHub and the agents' webhooks are a recorder here.
describe("answering an ask", () => {
  const OWNER = "owner@example.com";
  const SECRET = "REPLY_ITAIBENAMRAM_PERSONAL_FINANCE";
  const HOOKS = "HOOKS_ITAIBENAMRAM_PERSONAL_FINANCE";
  const base = (details as Record<string, Record<string, unknown>>)["184"];
  const askOf = (who: string, webhook: boolean) => ({
    question: "Should the export include closed accounts?",
    options: [{ label: "Only ones closed this year", meaning: "Adds the 4 accounts closed in 2025.", recommended: true }, { label: "No", meaning: null, recommended: false }],
    who, at: "2026-12-03T14:12:00Z", webhook,
  });
  let calls: { url: string; auth: string | null; body: Record<string, unknown> }[];
  let github = 201;
  let hook = 200;
  const recorder = async (url: string, init: RequestInit) => {
    calls.push({ url, auth: new Headers(init.headers).get("Authorization"), body: JSON.parse(String(init.body)) });
    return new Response("{}", { status: url.includes("api.github.com") ? github : hook });
  };
  const post = async (form: Record<string, string>, o: { email?: string; origin?: string; env?: Record<string, string>; path?: string } = {}) =>
    handle(
      new Request(`https://status.example.com${o.path ?? `/${REPO}/184/answer`}`, {
        method: "POST",
        headers: { "Cf-Access-Jwt-Assertion": await token({ email: o.email ?? OWNER }), Origin: o.origin ?? "https://status.example.com", "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(form).toString(),
      }),
      { ...e(), [SECRET]: "gh-token", ...(o.env ?? {}) } as unknown as Env,
      { now: () => NOW, keys: async () => keys, fetch: recorder },
    );
  beforeEach(async () => {
    calls = [];
    github = 201;
    hook = 200;
    await e().STATUS.put(`status:${REPO}`, JSON.stringify({ ...fixture, owner_email: OWNER }));
    await e().STATUS.put(`detail:${REPO}#184`, JSON.stringify({ ...base, ask: askOf("claude", false) }));
  });

  it("posts one comment as the owner with the question, the choice and what it means, and nothing else (H2.8, H2.11)", async () => {
    const r = await post({ choice: "1" });
    expect(r.status).toBe(303);
    expect(r.headers.get("Location")).toBe(`https://status.example.com/${REPO}/184`);
    expect(calls).toHaveLength(1); // one write: no quote elsewhere, no mention, no label, no webhook
    expect(calls[0].url).toBe(`https://api.github.com/repos/${REPO}/issues/184/comments`);
    expect(calls[0].auth).toBe("Bearer gh-token");
    expect(calls[0].body.body).toBe("> Should the export include closed accounts?\n\n**Only ones closed this year**: Adds the 4 accounts closed in 2025.\n<!-- status:page -->");
    const panel = await (await get(`/${REPO}/184`, await token({ email: OWNER }))).text();
    expect(panel).toContain('class="ask done"');
    expect(panel).toContain("Sent to PR 184 as you");
  });

  it("posts a typed line the same way", async () => {
    expect((await post({ text: "  Ask me next week  " })).status).toBe(303);
    expect(calls[0].body.body).toBe("> Should the export include closed accounts?\n\n**Ask me next week**\n<!-- status:page -->");
  });

  it("also sends the whole answer to the asking agent's webhook, and to no one else (H2.13)", async () => {
    await e().STATUS.put(`detail:${REPO}#184`, JSON.stringify({ ...base, ask: askOf("grok", true) }));
    const hooks = "sunny https://bots.example.com/r/sunny k-sunny\ngrok https://bots.example.com/r/grok k-grok";
    expect((await post({ choice: "2" }, { env: { [HOOKS]: hooks } })).status).toBe(303);
    expect(calls.map((c) => c.url)).toEqual([`https://api.github.com/repos/${REPO}/issues/184/comments`, "https://bots.example.com/r/grok"]);
    expect(calls[1].auth).toBe("Bearer k-grok");
    expect(calls[1].body).toEqual({
      repo: REPO, item: 184, url: "https://github.com/itaibenamram/Personal-finance/pull/184",
      question: "Should the export include closed accounts?", answer: "No", meaning: null, from: "owner",
    });
    expect(await (await get(`/${REPO}/184`, await token({ email: OWNER }))).text()).toContain("as you and to Grok");
  });

  it("sends nothing to an agent with no webhook line, and says when a webhook refuses", async () => {
    await e().STATUS.put(`detail:${REPO}#184`, JSON.stringify({ ...base, ask: askOf("grok", true) }));
    expect((await post({ choice: "1" })).status).toBe(303); // no HOOKS secret
    expect(calls).toHaveLength(1);
    hook = 500;
    calls = [];
    await post({ choice: "1" }, { env: { [HOOKS]: "grok https://bots.example.com/r/grok k-grok" } });
    expect(calls).toHaveLength(2);
    expect(await (await get(`/${REPO}/184`, await token({ email: OWNER }))).text()).toContain("webhook wasn't reached");
  });

  // Flow 3: one line to one agent.
  const HOOK_LINES = "sunny https://bots.example.com/r/sunny k-sunny\ngrok https://bots.example.com/r/grok k-grok";
  const tellPath = (n: number) => ({ path: `/${REPO}/${n}/tell`, env: { [HOOKS]: HOOK_LINES } });
  const reachable = async (n: number, extra: Record<string, unknown>) =>
    e().STATUS.put(`detail:${REPO}#${n}`, JSON.stringify({ ...(details as Record<string, Record<string, unknown>>)[String(n)], ...extra }));

  it("tells Claude with one comment on the PR, and nothing else (H3.3)", async () => {
    await reachable(184, { reach: ["claude", "sunny", "grok"] });
    const r = await post({ to: "claude", text: " Match the weekend payments too. " }, tellPath(184));
    expect(r.status).toBe(303);
    expect(r.headers.get("Location")).toBe(`https://status.example.com/${REPO}/184`);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`https://api.github.com/repos/${REPO}/issues/184/comments`);
    expect(calls[0].body.body).toBe("Match the weekend payments too.\n<!-- status:page -->");
  });

  it("tells Claude from an issue on the newest PR that mentions it, naming the issue (H3.3)", async () => {
    await reachable(176, { reach: ["sunny", "claude"], claude_pr: 188 });
    expect((await post({ to: "claude", text: "Match the weekend payments too." }, tellPath(176))).status).toBe(303);
    expect(calls.map((c) => [c.url, c.body.body])).toEqual([
      [`https://api.github.com/repos/${REPO}/issues/188/comments`, "On #176: Match the weekend payments too.\n<!-- status:page -->"]]);
  });

  it("tells an agent with one POST to its webhook, then one For comment on the item (H3.4)", async () => {
    await reachable(176, { reach: ["sunny", "claude"], claude_pr: 188 });
    expect((await post({ to: "sunny", text: "Use the bank's date." }, tellPath(176))).status).toBe(303);
    expect(calls.map((c) => c.url)).toEqual(["https://bots.example.com/r/sunny", `https://api.github.com/repos/${REPO}/issues/176/comments`]);
    expect(calls[0].auth).toBe("Bearer k-sunny");
    expect(calls[0].body).toEqual({ repo: REPO, item: 176, url: "https://github.com/itaibenamram/Personal-finance/issues/176", message: "Use the bank's date.", from: "owner" });
    expect(calls[1].body.body).toBe("For Sunny:\nUse the bank's date.\n<!-- status:page -->");
  });

  it("sends a line that starts with @name to that agent, whatever the menu says (D-16)", async () => {
    await reachable(176, { reach: ["sunny", "claude", "grok"], claude_pr: 188 });
    expect((await post({ to: "sunny", text: "@Grok is this one yours?" }, tellPath(176))).status).toBe(303);
    expect(calls[0].url).toBe("https://bots.example.com/r/grok");
    expect(calls[0].body.message).toBe("is this one yours?");
    expect(calls[1].body.body).toBe("For Grok:\nis this one yours?\n<!-- status:page -->");
    calls = [];
    const r = await post({ to: "sunny", text: "@nobody hello" }, tellPath(176));
    expect(r.status).toBe(400);
    expect(calls).toHaveLength(0);
    const page = await r.text();
    expect(page).toContain("No agent is called nobody. Nothing was sent.");
    expect(page).toContain('value="@nobody hello"');
  });

  it("posts nothing when the webhook refuses, says so and keeps the line (H3.7)", async () => {
    await reachable(176, { reach: ["sunny", "claude"], claude_pr: 188 });
    hook = 500;
    const r = await post({ to: "sunny", text: "Use the bank's date." }, tellPath(176));
    expect(r.status).toBe(502);
    expect(calls.map((c) => c.url)).toEqual(["https://bots.example.com/r/sunny"]);
    const page = await r.text();
    expect(page).toContain("Sunny wasn&#x27;t reached, so nothing was sent. Your line is kept.");
    expect(page).toContain('value="Use the bank&#x27;s date."');
    expect(page).toMatch(/value="sunny" checked/);
  });

  it("offers only agents whose webhook the page holds, and refuses the rest (H3.2, H3.7)", async () => {
    await reachable(176, { reach: ["sunny", "claude", "grok"], claude_pr: 188 });
    const only = { path: `/${REPO}/176/tell`, env: { [HOOKS]: "sunny https://bots.example.com/r/sunny k-sunny" } };
    expect((await post({ to: "grok", text: "hello" }, only)).status).toBe(400);
    expect(calls).toHaveLength(0);
    expect((await post({ to: "sunny", text: "hello" }, { ...only, email: "viewer@example.com" })).status).toBe(403);
    expect((await post({ to: "sunny", text: "hello" }, { ...only, origin: "https://evil.example.com" })).status).toBe(403);
    expect((await post({ to: "sunny", text: "hello" }, { ...only, env: { ...only.env, [SECRET]: "" } })).status).toBe(409);
    expect((await post({ to: "sunny", text: "  " }, only)).status).toBe(400);
    expect((await post({ to: "sunny", text: "x".repeat(2001) }, only)).status).toBe(400);
    await reachable(176, { reach: [] });
    expect((await post({ to: "sunny", text: "hello" }, only)).status).toBe(409);
    expect(calls).toHaveLength(0);
  });

  it("takes the page's own post when the browser sends Origin: null, and still refuses another site's", async () => {
    await reachable(184, { reach: ["claude"] });
    const send = async (headers: Record<string, string>) =>
      handle(
        new Request(`https://status.example.com/${REPO}/184/tell`, {
          method: "POST",
          headers: { "Cf-Access-Jwt-Assertion": await token({ email: OWNER }), "Content-Type": "application/x-www-form-urlencoded", ...headers },
          body: "to=claude&text=hello",
        }),
        { ...e(), [SECRET]: "gh-token" } as unknown as Env,
        { now: () => NOW, keys: async () => keys, fetch: recorder },
      );
    expect((await send({ Origin: "null", "Sec-Fetch-Site": "same-origin" })).status).toBe(303);
    expect(calls).toHaveLength(1);
    const others: Record<string, string>[] = [{ Origin: "null" }, {}, { Origin: "https://status.example.com", "Sec-Fetch-Site": "cross-site" }, { Origin: "null", "Sec-Fetch-Site": "same-site" }];
    for (const h of others) {
      const r = await send(h);
      expect(r.status).toBe(403);
      const page = await r.text();
      expect(page).toContain("Not sent");
      expect(page).toContain(`<a href="/${REPO}/184">Back to the item</a>`);
    }
    expect(calls).toHaveLength(1);
    expect((await get(`/${REPO}`, await token({}))).headers.get("Referrer-Policy")).toBe("same-origin");
  });

  it("opens an answer to an agent's ask with For <agent>: (H3.6)", async () => {
    await e().STATUS.put(`detail:${REPO}#184`, JSON.stringify({ ...base, ask: askOf("grok", true) }));
    await post({ choice: "2" }, { env: { [HOOKS]: HOOK_LINES } });
    expect(calls[0].body.body).toBe("For Grok:\n> Should the export include closed accounts?\n\n**No**\n<!-- status:page -->");
  });

  it("refuses anyone but the owner, another origin, a missing token and an empty or long answer (H2.10)", async () => {
    expect((await post({ choice: "1" }, { email: "viewer@example.com" })).status).toBe(403);
    expect((await post({ choice: "1" }, { origin: "https://evil.example.com" })).status).toBe(403);
    expect((await post({ choice: "1" }, { env: { [SECRET]: "" } })).status).toBe(409);
    expect((await post({})).status).toBe(400);
    expect((await post({ choice: "9" })).status).toBe(400);
    expect((await post({ text: "x".repeat(2001) })).status).toBe(400);
    expect((await post({ choice: "1" }, { path: `/${REPO}/184/answer/more` })).status).toBe(405);
    expect(calls).toHaveLength(0);
  });

  it("says Not sent and keeps the text when GitHub refuses, and records nothing", async () => {
    github = 403;
    const r = await post({ text: "Ask me next week" }, { env: { [HOOKS]: "claude https://bots.example.com/r/x k" } });
    expect(r.status).toBe(502);
    const body = await r.text();
    expect(body).toContain("Not sent: GitHub said 403");
    expect(body).toContain('value="Ask me next week"');
    expect(calls).toHaveLength(1);
    expect(await e().STATUS.get(`answered:${REPO}#184`)).toBeNull();
  });

  it("goes back to the panel when nothing is being asked", async () => {
    await e().STATUS.put(`detail:${REPO}#184`, JSON.stringify(base));
    expect((await post({ choice: "1" })).status).toBe(303);
    expect(calls).toHaveLength(0);
  });
});
