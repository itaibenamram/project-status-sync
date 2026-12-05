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
