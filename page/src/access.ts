// Cloudflare Access: the page answers only requests that carry a valid Access token for this application.
// Access signs in at the edge; this checks its token again so a route that skips Access still shows nothing.

export interface Jwk extends JsonWebKey {
  kid: string;
}

const b64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const json = (s: string) => JSON.parse(new TextDecoder().decode(b64url(s)));

/** The email in a valid token, or null. `keys` are the team's signing keys (its /cdn-cgi/access/certs). */
export async function verifyAccess(
  token: string | null,
  keys: Jwk[],
  opts: { aud: string; issuer: string; now: number },
): Promise<string | null> {
  if (!token || !opts.aud) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  let header: { alg?: string; kid?: string };
  let claims: { aud?: string | string[]; iss?: string; exp?: number; nbf?: number; email?: string };
  try {
    header = json(parts[0]);
    claims = json(parts[1]);
  } catch {
    return null;
  }
  const jwk = keys.find((k) => k.kid === header.kid);
  if (header.alg !== "RS256" || !jwk) return null;
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    b64url(parts[2]),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
  );
  if (!ok) return null;
  const auds = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  const sec = opts.now / 1000;
  if (!auds.includes(opts.aud) || claims.iss !== opts.issuer) return null;
  if (typeof claims.exp !== "number" || claims.exp < sec) return null;
  if (typeof claims.nbf === "number" && claims.nbf > sec + 60) return null;
  return claims.email ?? "service";
}

let cached: { team: string; keys: Jwk[]; at: number } | null = null;

/** The team's signing keys, fetched at most every 10 minutes per isolate. */
export async function teamKeys(team: string, now: number): Promise<Jwk[]> {
  if (cached && cached.team === team && now - cached.at < 600_000) return cached.keys;
  const r = await fetch(`${team}/cdn-cgi/access/certs`);
  if (!r.ok) throw new Error(`Access keys: ${r.status}`);
  const { keys } = (await r.json()) as { keys: Jwk[] };
  cached = { team, keys, at: now };
  return keys;
}
