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
export function commentBody(ask: Ask, a: Answer): string {
  const quoted = ask.question.split("\n").map((l) => `> ${l}`).join("\n");
  return `${quoted}\n\n${a.meaning ? `**${a.label}**: ${a.meaning}` : `**${a.label}**`}\n${PAGE_MARK}`;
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
  o: { repo: string; number: number; url: string | null; ask: Ask; answer: Answer; token: string; hooks?: string; from: string },
): Promise<Sent> {
  const gh = await fetcher(`https://api.github.com/repos/${o.repo}/issues/${o.number}/comments`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${o.token}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "User-Agent": "project-status",
    },
    body: JSON.stringify({ body: commentBody(o.ask, o.answer) }),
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
