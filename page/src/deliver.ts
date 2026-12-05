// One answer, one message (flow 2, H2.8, H2.11, H2.13): the owner's tap becomes one comment on the asking item,
// and, when the asker is an agent with a webhook, one POST to that agent. Nothing else is written anywhere.

export interface Option {
  label: string;
  meaning: string | null;
  recommended: boolean;
}
export interface Ask {
  question: string;
  options: Option[];
  who: string; // "claude" or an agent key
  at: string;
  webhook: boolean; // the settings give this agent a webhook
}
export interface Answer {
  label: string; // the chosen option's label, or the typed line
  meaning: string | null;
}
export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

export const PAGE_MARK = "<!-- status:page -->";
export const MAX_TEXT = 2000;

/** A repo's own secret on the one Worker that serves every project: REPLY_<OWNER>_<REPO>, HOOKS_<OWNER>_<REPO>. */
export const secretName = (prefix: "REPLY" | "HOOKS", repo: string) => `${prefix}_${repo.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`;

/** The comment: the question, the answer and what it means, so the asker reads nothing else (H2.8). */
export function commentBody(ask: Ask, a: Answer, forName?: string): string {
  const quoted = ask.question.split("\n").map((l) => `> ${l}`).join("\n");
  // An answer to an agent opens with who it is for, so a Claude thread on the same PR stops at the first line (H3.6).
  const head = forName ? `For ${forName}:\n` : "";
  return `${head}${quoted}\n\n${a.meaning ? `**${a.label}**: ${a.meaning}` : `**${a.label}**`}\n${PAGE_MARK}`;
}

/** One agent's webhook from the HOOKS secret: a line per agent, "<agent key> <url> <key>". */
export function hookFor(lines: string | undefined, agent: string): { url: string; key: string } | null {
  for (const line of (lines ?? "").split("\n")) {
    const [who, url, key] = line.trim().split(/\s+/);
    if (who === agent && /^https:\/\//.test(url ?? "") && key) return { url, key };
  }
  return null;
}

export interface Sent {
  ok: boolean; // the comment was posted
  status: number; // GitHub's answer
  delivered: boolean | null; // the webhook took it; null when the asker has none
}

export async function deliver(
  fetcher: Fetcher,
  o: { repo: string; number: number; url: string | null; ask: Ask; answer: Answer; token: string; hooks?: string; from: string; askerName?: string },
): Promise<Sent> {
  const gh = await fetcher(`https://api.github.com/repos/${o.repo}/issues/${o.number}/comments`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${o.token}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "User-Agent": "project-status",
    },
    body: JSON.stringify({ body: commentBody(o.ask, o.answer, o.ask.who === "claude" ? undefined : o.askerName) }),
  });
  if (!gh.ok) return { ok: false, status: gh.status, delivered: null };
  const hook = o.ask.webhook ? hookFor(o.hooks, o.ask.who) : null;
  if (!o.ask.webhook) return { ok: true, status: gh.status, delivered: null };
  if (!hook) return { ok: true, status: gh.status, delivered: false };
  let delivered = false;
  try {
    const r = await fetcher(hook.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${hook.key}`, "Content-Type": "application/json", "User-Agent": "project-status" },
      body: JSON.stringify({
        repo: o.repo, item: o.number, url: o.url, question: o.ask.question,
        answer: o.answer.label, meaning: o.answer.meaning, from: o.from,
      }),
    });
    delivered = r.ok;
  } catch {
    delivered = false;
  }
  return { ok: true, status: gh.status, delivered };
}

// One line, one agent (flow 3, H3.3, H3.4): the owner's Tell becomes one comment for a Claude thread, or one POST
// to an agent's webhook and then one record comment that opens with "For <Agent>:". Nothing else is written.

const GH_HEADERS = (token: string) => ({
  Authorization: `Bearer ${token}`,
  Accept: "application/vnd.github+json",
  "Content-Type": "application/json",
  "User-Agent": "project-status",
});

export interface ToldResult {
  sent: boolean; // the recipient got it
  recorded: boolean; // the comment is on GitHub
  status: number; // the answer of whichever call failed, else GitHub's
}

/** A line that starts with @name is for that agent (key or shown name, any case); the rest is the message. */
export function mention(text: string, names: Record<string, string>): { to: string | null; unknown: string | null; text: string } {
  const m = text.match(/^@([\w-]{1,40})[\s,:]*/);
  if (!m) return { to: null, unknown: null, text };
  const want = m[1].toLowerCase();
  const to = Object.keys(names).find((k) => k.toLowerCase() === want || names[k].toLowerCase() === want) ?? null;
  return { to, unknown: to ? null : m[1], text: text.slice(m[0].length).trim() };
}

export async function tell(
  fetcher: Fetcher,
  o: { repo: string; number: number; url: string | null; to: string; name: string; text: string; token: string; hooks?: string; from: string; claudePr?: number },
): Promise<ToldResult> {
  const comment = (n: number, body: string) =>
    fetcher(`https://api.github.com/repos/${o.repo}/issues/${n}/comments`, { method: "POST", headers: GH_HEADERS(o.token), body: JSON.stringify({ body }) });
  if (o.to === "claude") {
    // From an issue the line goes straight to the PR a thread watches, and names the issue (D-15).
    const onPr = !!o.claudePr && o.claudePr !== o.number;
    const gh = await comment(onPr ? o.claudePr! : o.number, `${onPr ? `On #${o.number}: ` : ""}${o.text}\n${PAGE_MARK}`);
    return { sent: gh.ok, recorded: gh.ok, status: gh.status };
  }
  const hook = hookFor(o.hooks, o.to);
  if (!hook) return { sent: false, recorded: false, status: 0 };
  let status = 0;
  try {
    const r = await fetcher(hook.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${hook.key}`, "Content-Type": "application/json", "User-Agent": "project-status" },
      body: JSON.stringify({ repo: o.repo, item: o.number, url: o.url, message: o.text, from: o.from }),
    });
    status = r.status;
    if (!r.ok) return { sent: false, recorded: false, status };
  } catch {
    return { sent: false, recorded: false, status: 0 };
  }
  // The webhook took it. The record keeps the conversation whole, and its first line says who it is for (D-14).
  const gh = await comment(o.number, `For ${o.name}:\n${o.text}\n${PAGE_MARK}`);
  return { sent: true, recorded: gh.ok, status: gh.ok ? status : gh.status };
}
