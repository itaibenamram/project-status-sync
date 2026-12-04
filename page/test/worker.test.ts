// The Worker against local KV (Miniflare): Access first, then the page and the Status from KV.
import { env } from "cloudflare:test";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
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
beforeEach(async () => {
  await e().STATUS.put("status", JSON.stringify(fixture));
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
  it("serves the page from the Status in KV", async () => {
    const r = await get("/", await token({}));
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Type")).toContain("text/html");
    expect(r.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
    expect(await r.text()).toContain("3 things</span> need you");
  });
  it("serves the Status itself at /status.json", async () => {
    const r = await get("/status.json", await token({}));
    expect(await r.json()).toEqual(fixture);
    expect(r.headers.get("Cache-Control")).toBe("no-store");
  });
  it("explains itself before the first refresh", async () => {
    await e().STATUS.delete("status");
    expect(await (await get("/", await token({}))).text()).toContain("The first refresh hasn't run");
    expect((await get("/status.json", await token({}))).status).toBe(404);
  });
  it("has no other routes and takes no writes", async () => {
    const jwt = await token({});
    expect((await get("/admin", jwt)).status).toBe(404);
    const put = await handle(new Request("https://status.example.com/status.json", { method: "PUT", body: "{}", headers: { "Cf-Access-Jwt-Assertion": jwt } }), e(), { now: () => NOW, keys: async () => keys });
    expect(put.status).toBe(405);
  });
});
