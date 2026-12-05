// The Status page, drawn from one Status with the kit's classes (story flow 1, steps 1 to 5), and an item's
// detail panel beside it (story flow 2, steps 1 to 3).
// Pure: the same Status and clock always give the same HTML.

import type { Ask } from "./deliver";
import { md } from "./md";
import { ICONS, KIT_CSS } from "./kit.gen";

export type Who = string; // "you", "claude", or an agent key from the settings
export type State = "fixing" | "quiet" | "ready" | "running" | "moving";
export type DetailState = State | "merged"; // a PR merged this week opens in the panel too

export interface Row {
  kind: "issue" | "pr";
  number: number;
  title: string;
  url: string | null;
  waiting_on: Who;
  state: State;
  since: string;
  note: string | null;
  epic: number | null;
  action?: "approve" | "merge" | "decide" | "answer";
}

export interface Epic {
  number: number;
  title: string;
  url: string | null;
  done: number;
  in_progress: number;
  to_do: number;
}

export interface Merged {
  number: number;
  title: string;
  url: string | null;
  merged_at: string;
}

export interface Status {
  version: 1;
  repo: string | null;
  generated_at: string;
  event: string | null;
  needs_you: Row[];
  work: { stuck: number; moving: number; items: Row[] };
  epics: Epic[];
  merged: { latest: Merged[]; week: Merged[] };
  app_version: string | null;
  open_work: boolean;
  people: Record<string, string>;
  marks?: Record<string, string>;
  owner_email?: string | null;
}

/** One open item's panel, written by the Action (src/status_sync/detail.py). */
export interface Ref {
  number: number;
  title: string | null;
}
export interface Detail {
  v: 1;
  kind: "issue" | "pr" | "epic";
  number: number;
  title: string;
  url: string | null;
  text: string;
  waiting_on?: Who;
  state?: DetailState;
  since?: string;
  note?: string | null;
  action?: Row["action"];
  epic?: Ref | null;
  body?: string;
  comments?: { who: Who; at: string; body: string; to?: Who }[];
  reach?: Who[]; // who a line from the page can go to, whoever has the item first (flow 3)
  claude_pr?: number; // an issue's line for Claude goes to this PR
  comments_total?: number;
  checks?: { name: string; state: "pass" | "fail" | "run"; at: string | null }[];
  size?: { files: number; added: number; removed: number } | null;
  closes?: Ref[];
  mentioned_by?: Ref[];
  thread?: string | null;
  subs?: { number: number; title: string | null; state: "done" | "in progress" | "to do" }[];
  ask?: Ask;
}
/** Which item is open, and its Detail when one is stored. */
export interface Open {
  number: number;
  detail: Detail | null;
  owner?: boolean; // the signed-in viewer is the owner
  token?: boolean; // the page holds a reply token for this project
  answered?: Answered | null;
  notSent?: { status: number; text: string }; // GitHub refused the answer
  reach?: Who[]; // the Detail's reach, less the agents whose webhook the page doesn't hold (flow 3)
  told?: Told; // what the Tell row has to say after a post that didn't go through
}
/** A line that wasn't sent, kept in the Tell row with the reason (H3.7). */
export interface Told {
  to: Who;
  text: string;
  why: string;
}
/** An answer the page just posted, kept for an hour so the panel can say so before the next refresh. */
export interface Answered {
  ask_at: string;
  choice: number; // 1-based option, 0 for a typed line
  text: string;
  at: string;
  delivered: boolean | null; // the asker's webhook took it; null when it has none
}

const BEHIND_AFTER_MS = 60 * 60 * 1000; // H1.7: warn after an hour while work is open

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#x27;" };
export const esc = (s: unknown): string => String(s ?? "").replace(/[&<>"']/g, (c) => ESC[c]);

const icon = (name: string, cls = "i") => `<svg class="${cls}" aria-hidden="true"><use href="#i-${esc(name)}"/></svg>`;

/** "2 min", "3 h", "1 day", "4 days": how long ago, short. */
export function age(iso: string, now: Date): string {
  const ms = Math.max(0, now.getTime() - Date.parse(iso));
  const min = Math.floor(ms / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h`;
  const d = Math.floor(h / 24);
  return d === 1 ? "1 day" : `${d} days`;
}
const ago = (iso: string, now: Date) => {
  const a = age(iso, now);
  return a === "just now" ? a : `${a} ago`;
};

const ref = (r: { kind?: string; number: number }) => (r.kind === "issue" ? `#${r.number}` : `PR ${r.number}`);
const link = (url: string | null, inner: string, attrs = "") =>
  url ? `<a href="${esc(url)}"${attrs}>${inner}</a>` : `<span${attrs}>${inner}</span>`;

const ACTION: Record<string, { icon: string; verb: string }> = {
  approve: { icon: "approve", verb: "Approve" },
  merge: { icon: "merge", verb: "Merge" },
  decide: { icon: "decide", verb: "Decide on" },
  answer: { icon: "ask", verb: "Answer" },
};

/** Where a row's detail opens: /<owner>/<repo>/<number> (H2.1). */
const at = (s: Status, n: number) => (s.repo ? `/${s.repo}/${n}` : null);
const itemCls = (n: number, open?: Open) => (open?.number === n ? "item open" : "item");

function needRow(r: Row, s: Status, now: Date, open?: Open): string {
  const a = ACTION[r.action ?? (r.kind === "pr" ? "merge" : "decide")];
  const label = `${a.verb} ${ref(r)}`;
  return (
    `<div class="${itemCls(r.number, open)}"><span class="need-bar"></span>` +
    `<span>${link(at(s, r.number) ?? r.url, esc(r.title), ' class="t"')}<span class="m">${icon(r.kind === "pr" ? "pr" : "issue")}` +
    `<span class="ref">${esc(ref(r))}</span>· ${r.action === "answer" && r.note ? `${esc(r.note)} · ` : ""}${esc(age(r.since, now))}</span></span>` +
    `<span class="end">${link(r.action === "answer" ? at(s, r.number) ?? r.url : r.url, icon(a.icon), ` class="act need" aria-label="${esc(label)}" title="${esc(label)}"`)}</span></div>`
  );
}

function whoMark(who: Who, s: Status): string {
  const name = s.people[who] ?? who;
  const mark = s.marks?.[who];
  const inner = mark ? icon(mark) : esc(name.slice(0, 1).toUpperCase());
  return `<span class="who${who === "you" ? " you" : ""}" aria-label="${esc(name)}" title="${esc(name)}">${inner}</span>`;
}

const STATE: Partial<Record<State, { icon: string; label: string }>> = {
  fixing: { icon: "wrench", label: "Fixing" },
  quiet: { icon: "moon", label: "Quiet" },
  ready: { icon: "merge", label: "Merges itself" },
};

function workMeta(r: Row, now: Date): string {
  if (r.state === "quiet") return `nothing for ${esc(age(r.since, now))}`;
  if (r.note?.endsWith(" replied")) return `${icon("reply")}${esc(r.note)} ${esc(ago(r.since, now))}`;
  if (r.note === "asked") return `asked ${esc(ago(r.since, now))}`;
  if (r.state === "running") return `${icon("running")}checks running`;
  if (r.state === "fixing") return "a check is red";
  return esc(r.note ?? `${ago(r.since, now)}`);
}

function workRow(r: Row, s: Status, now: Date, open?: Open): string {
  const st = STATE[r.state];
  let end = "";
  if (st) {
    end = `<span class="state ${r.state}" aria-label="${st.label}" title="${st.label}">${icon(st.icon)}<span class="ps-wide">${st.label}</span></span>`;
    if (r.state === "fixing" && r.url && r.kind === "pr") {
      const l = `See the checks on ${ref(r)}`;
      end += link(`${r.url}/checks`, icon("refresh"), ` class="act ps-wide" aria-label="${esc(l)}" title="${esc(l)}"`);
    }
  }
  return (
    `<div class="${itemCls(r.number, open)}">${whoMark(r.waiting_on, s)}` +
    `<span>${link(at(s, r.number) ?? r.url, esc(r.title), ' class="t"')}<span class="m">${icon(r.kind === "pr" ? "pr" : "issue")}` +
    `<span class="ref">${esc(ref(r))}</span>· ${workMeta(r, now)}</span></span><span class="end">${end}</span></div>`
  );
}

function epicBar(done: number, prog: number, todo: number): string {
  const said = `${done} of ${done + prog + todo} done, ${prog} in progress, ${todo} to do`;
  return (
    `<span class="bar" role="img" aria-label="${said}"><span class="d" style="flex:${done}"></span>` +
    `<span class="p" style="flex:${prog}"></span><span class="o" style="flex:${todo}"></span></span>`
  );
}

function epicRow(e: Epic, s: Status): string {
  const total = e.done + e.in_progress + e.to_do;
  return (
    `<div class="epic">${link(at(s, e.number) ?? e.url, esc(e.title), ' class="t"')}` +
    `<span class="f"><span class="ref">#${e.number}</span> · ${e.done} of ${total} done · ${e.in_progress} in progress</span>` +
    `${epicBar(e.done, e.in_progress, e.to_do)}</div>`
  );
}

function mergedRow(m: Merged, s: Status, now: Date, open?: Open): string {
  return (
    `<div class="${itemCls(m.number, open)}"><span class="lead">${icon("merge")}</span>` +
    `<span>${link(at(s, m.number) ?? m.url, esc(m.title), ' class="t"')}<span class="m"><span class="ref">PR ${m.number}</span>· ${esc(ago(m.merged_at, now))}</span></span>` +
    `<span class="end"></span></div>`
  );
}

function weekUrl(s: Status, now: Date, days = 7): string | null {
  if (!s.repo) return null;
  const since = new Date(now.getTime() - days * 86400000).toISOString().slice(0, 10);
  return `https://github.com/${s.repo}/pulls?q=${encodeURIComponent(`is:pr is:merged merged:>=${since}`)}`;
}

export function isBehind(s: Status, now: Date): boolean {
  return s.open_work && now.getTime() - Date.parse(s.generated_at) > BEHIND_AFTER_MS;
}

export function renderStatus(s: Status, now: Date, open?: Open): string {
  const n = s.needs_you.length;
  const calm = n === 0;
  const updated = `Updated ${ago(s.generated_at, now)}`;
  const why = s.event ? `<span class="ps-wide">, after ${esc(s.event)}</span>` : "";
  const head =
    `<div class="ps-head"><a class="brand" href="/"><span class="mark${calm ? " calm" : ""}"></span>Project status</a>` +
    `<span class="fresh" title="${esc(s.generated_at)}"><span>${esc(updated)}${why}</span></span></div>`;

  const behind = isBehind(s, now)
    ? `<div class="behind" role="status">${icon("warn")}<span>Last updated ${esc(ago(s.generated_at, now))}. The page may be behind.</span></div><div class="ps-gap"></div>`
    : "";

  const top = calm
    ? `<div class="calm-box"><span class="mark lg calm"></span><div class="answer calm"><span class="n">Nothing</span> needs you</div>` +
      `<p class="sub">${esc(updated)}${s.event ? `, after ${esc(s.event)}` : ""}</p></div>`
    : `<h1 class="answer"><span class="n">${n === 1 ? "1 thing" : `${n} things`}</span> ${n === 1 ? "needs" : "need"} you</h1>` +
      `<p class="sub">${s.work.items.length ? "The rest is moving." : "Nothing else is open."}</p>` +
      s.needs_you.map((r) => needRow(r, s, now, open)).join("");

  const work =
    `<h2 class="sh">The work<span class="counts"><span><b>${s.work.stuck}</b>stuck</span><span><b>${s.work.moving}</b>moving</span></span></h2>` +
    s.work.items.map((r) => workRow(r, s, now, open)).join("");

  const week = s.merged.week.length;
  const more = week > s.merged.latest.length
    ? link(weekUrl(s, now), `All ${week} this week${icon("right", "i sm")}`, ' class="more"')
    : "";
  const ver = s.app_version ? `<span class="ver">${icon("phone")}App <b>${esc(s.app_version)}</b></span>` : "";
  const getting =
    (s.epics.length
      ? `<h2 class="sh">Getting there<span class="c">${s.epics.length} ${s.epics.length === 1 ? "epic" : "epics"}</span></h2>` +
        s.epics.map((e) => epicRow(e, s)).join("")
      : "") +
    `<h2 class="sh">Merged lately</h2>` +
    (week ? s.merged.latest.map((m) => mergedRow(m, s, now, open)).join("") : `<p class="sub">Nothing merged this week.</p>`) +
    (more || ver ? `<div class="row">${more}<span class="grow"></span>${ver}</div>` : "");

  if (open) {
    // H2.1: the list keeps the left, the panel takes the right 480 px; on a phone the panel is the whole screen.
    return page(
      panelTitle(s, open),
      `<div class="ps-wrap split">${head}${behind}<div class="ps-split"><div class="ps-list"><div class="top">${top}</div>${work}${getting}</div>` +
        `${panel(s, open, now)}</div></div>`,
    );
  }
  return page(
    calm ? "Nothing needs you" : `${n} ${n === 1 ? "needs" : "need"} you`,
    `<div class="ps-wrap">${head}${behind}<div class="ps-desk"><div class="top">${top}</div><div>${work}</div><div>${getting}</div></div></div>`,
  );
}

// ---- The detail panel (flow 2)

const rowOf = (s: Status, n: number) => [...s.needs_you, ...s.work.items].find((r) => r.number === n);
const act = (href: string | null, name: string, label: string, cls = "act") =>
  href ? `<a class="${cls}" href="${esc(href)}" aria-label="${esc(label)}" title="${esc(label)}">${icon(name)}</a>` : "";
const sh = (title: string, count = "") => `<h2 class="sh">${esc(title)}${count ? `<span class="c">${esc(count)}</span>` : ""}</h2>`;

function panelTitle(s: Status, open: Open): string {
  return open.detail?.title ?? rowOf(s, open.number)?.title ?? `#${open.number}`;
}

function panelHead(s: Status, title: string, acts: string, meta: string): string {
  const home = s.repo ? `/${s.repo}` : "/";
  return (
    `<a class="pn-back" href="${esc(home)}">${icon("arrow-left")}Project status</a>` +
    `<div class="pn-head"><h1 class="t">${esc(title)}</h1><span class="pn-acts">${acts}${act(home, "close", "Close", "act ghost")}</span>` +
    `<span class="m">${meta}</span></div>`
  );
}

function itemMeta(d: { kind: string; number: number; waiting_on?: Who; state?: DetailState; since?: string }, s: Status, now: Date): string {
  if (d.state === "merged") return `${icon("merge")}<span class="ref">${esc(ref(d))}</span>· Merged${d.since ? ` ${esc(ago(d.since, now))}` : ""}`;
  const who = d.waiting_on ?? "claude";
  const name = s.people[who] ?? who;
  const st = d.state ? STATE[d.state as State] : undefined;
  return (
    `${whoMark(who, s)}${icon(d.kind === "pr" ? "pr" : "issue")}<span class="ref">${esc(ref(d))}</span>` +
    `· ${who === "you" ? "Needs you" : `${esc(name)} has it`}${d.since ? ` · ${esc(age(d.since, now))}` : ""}` +
    (st ? ` <span class="state ${d.state}">${icon(st.icon)}${st.label}</span>` : "")
  );
}

function refRow(s: Status, name: string, label: string, r: Ref, pr = false): string {
  const text = [label, r.title].filter(Boolean).join(": ") || `#${r.number}`;
  return `<div class="lnk">${icon(name)}${link(at(s, r.number), esc(text))}<span class="ref">${pr ? `PR ${r.number}` : `#${r.number}`}</span></div>`;
}

/** The ask on top of the panel, like Claude's own questions: a numbered row per option, then Something else (H2.7).
 *  Each row is a button in a form that posts to the page; no script. */
function askBox(s: Status, d: Detail, ask: Ask, open: Open, now: Date): string {
  const asker = s.people[ask.who] ?? ask.who;
  const head = `<span class="hd">${icon("ask")}${esc(asker)} asks · ${esc(ago(ask.at, now))}</span><span class="q">${esc(ask.question)}</span>`;
  const row = (o: Ask["options"][number], k: string, cls = "", attrs = "") =>
    `<${attrs ? "button" : "span"} class="choice${cls}"${attrs}><span class="k">${k}</span>` +
    `<span class="l">${esc(o.label)}${o.recommended ? `<span class="rec">Recommended</span>` : ""}</span>` +
    (o.meaning ? `<span class="c">${esc(o.meaning)}</span>` : "") + `</${attrs ? "button" : "span"}>`;
  const done = open.answered && open.answered.ask_at === ask.at ? open.answered : null;
  if (done) {
    // H2.9: sent. The chosen row is marked in ink, the others grey out; the next refresh moves it to the conversation.
    const rows = ask.options.map((o, i) => row(o, i + 1 === done.choice ? icon("check") : String(i + 1), i + 1 === done.choice ? " sent" : " off")).join("");
    const typed = done.choice === 0 ? `<span class="choice sent"><span class="k">${icon("check")}</span><span class="l">${esc(done.text)}</span></span>` : "";
    const also = done.delivered === true ? ` and to ${esc(asker)}` : "";
    const missed = done.delivered === false ? `<span class="pn-note">${icon("warn")}${esc(asker)}'s webhook wasn't reached; the answer is on GitHub</span>` : "";
    return (
      `<div class="ask done">${head}<span class="choices">${rows}${typed}</span>` +
      `<span class="pn-note">${icon("send")}Sent to ${esc(ref(d))} as you${also}, ${esc(ago(done.at, now))}</span>${missed}</div>`
    );
  }
  if (!open.owner) return `<div class="ask done">${head}<span class="pn-note">${icon("lock")}Only the owner answers here</span></div>`;
  if (!open.token) {
    const tokens = "https://github.com/settings/personal-access-tokens";
    return `<div class="ask">${head}<span class="pn-note">${icon("key")}<a href="${tokens}">To answer here, give MERGE_TOKEN issues write</a></span></div>`;
  }
  const post = s.repo ? `/${s.repo}/${d.number}/answer` : "";
  const failed = open.notSent
    ? `<span class="pn-note" role="alert">${icon("warn")}Not sent: GitHub said ${open.notSent.status}. Nothing was posted.</span>`
    : "";
  return (
    `<div class="ask">${head}${failed}` +
    `<form class="choices" method="post" action="${esc(post)}">` +
    ask.options.map((o, i) => row(o, String(i + 1), "", ` type="submit" name="choice" value="${i + 1}"`)).join("") +
    `</form>` +
    `<form class="choice other" method="post" action="${esc(post)}"><span class="k">${icon("edit")}</span>` +
    `<input class="l" name="text" maxlength="2000" required placeholder="Something else…" aria-label="Something else" value="${esc(open.notSent?.text ?? "")}">` +
    `<button class="act" type="submit" aria-label="Send" title="Send">${icon("send")}</button></form></div>`
  );
}

/** The Tell row (flow 3): one line to one agent. One mark shows who it is for; it opens a menu of everyone the
 *  item can reach, whoever has it first. Radio buttons in a form, so no script. A line that starts with @name
 *  goes to that agent whatever the menu says. */
function tellRow(s: Status, d: Detail, open: Open): string {
  const reach = open.reach ?? [];
  if (!open.owner || !open.token || !reach.length || !s.repo || d.state === "merged") return "";
  const on = open.told && reach.includes(open.told.to) ? open.told.to : reach[0];
  const name = (w: Who) => s.people[w] ?? w;
  const marks = reach.map((w) => whoMark(w, s)).join("");
  const items = reach.map((w) =>
    `<label class="mi"><input type="radio" name="to" value="${esc(w)}"${w === on ? " checked" : ""}>${whoMark(w, s)}<span>${esc(name(w))}</span>` +
    (w === d.waiting_on ? `<span class="hint">has it</span>` : "") + `</label>`).join("");
  const picker = reach.length > 1
    ? `<details class="to"><summary aria-label="Who it is for" title="Who it is for">${marks}${icon("down", "i sm")}</summary><div class="menu">${items}</div></details>`
    : `<span class="to"><input type="hidden" name="to" value="${esc(on)}">${whoMark(on, s)}</span>`;
  const hint = reach.length > 1 ? "Write a line, or @name…" : `Tell ${name(on)}…`;
  const failed = open.told ? `<span class="pn-note" role="alert">${icon("warn")}${esc(open.told.why)}</span>` : "";
  return (
    `<form class="tell" method="post" action="${esc(`/${s.repo}/${d.number}/tell`)}">${picker}` +
    `<input class="l" name="text" maxlength="2000" required placeholder="${esc(hint)}" aria-label="Tell an agent" value="${esc(open.told?.text ?? "")}">` +
    `<button class="act" type="submit" aria-label="Send" title="Send">${icon("send")}</button></form>${failed}`
  );
}

function panel(s: Status, open: Open, now: Date): string {
  const d = open.detail;
  const gh = (n: number) => (s.repo ? `https://github.com/${s.repo}/issues/${n}` : null);
  if (!d) {
    // Opened before its Detail exists (or already closed): the row's own facts, and GitHub one icon away.
    const r = rowOf(s, open.number);
    const url = r?.url ?? gh(open.number);
    return (
      `<div class="ps-panel">` +
      panelHead(s, r?.title ?? `#${open.number}`, act(url, "external", `Open ${r ? ref(r) : `#${open.number}`} on GitHub`), r ? itemMeta(r, s, now) : `<span class="ref">#${open.number}</span>`) +
      `<p class="pn-note">${icon("info")}No detail is stored for this one${r ? " yet; the next event on it writes one" : ". It may be closed"}.</p></div>`
    );
  }
  if (d.kind === "epic") {
    const subs = d.subs ?? [];
    const by = (k: string) => subs.filter((x) => x.state === k);
    const [prog, todo, done] = [by("in progress"), by("to do"), by("done")];
    const list = (title: string, xs: typeof subs) =>
      xs.length ? sh(title, String(xs.length)) + xs.map((x) => refRow(s, x.state === "done" ? "check" : "issue", "", x)).join("") : "";
    return (
      `<div class="ps-panel">` +
      panelHead(s, d.title, act(d.url, "external", `Open #${d.number} on GitHub`),
        `${icon("flag")}<span class="ref">#${d.number}</span>· ${done.length} of ${subs.length} done · ${prog.length} in progress`) +
      `<div class="epic">${epicBar(done.length, prog.length, todo.length)}</div>` +
      list("In progress", prog) + list("To do", todo) + list("Done", done) +
      `</div>`
    );
  }
  const a = d.action && d.action !== "answer" ? ACTION[d.action] : null; // an ask is answered in its box below
  const acts =
    (a ? act(d.url, a.icon, `${a.verb} ${ref(d)}`, "act need") : "") +
    act(d.url, "external", `Open ${ref(d)} on GitHub`) +
    act(d.thread ?? null, "claude", "Open the Claude thread");
  let out = `<div class="ps-panel">` + panelHead(s, d.title, acts, itemMeta(d, s, now));
  if (d.ask) out += askBox(s, d, d.ask, open, now);
  const checks = d.checks ?? [];
  if (checks.length) {
    const red = checks.filter((c) => c.state === "fail").length;
    const running = checks.filter((c) => c.state === "run").length;
    const count = red ? `${red} of ${checks.length} red` : running ? `${running} of ${checks.length} running` : `all ${checks.length} green`;
    const mark = { pass: "check", fail: "close", run: "running" } as const;
    out += sh("Checks", count) + checks.map((c) =>
      `<div class="ck ${c.state}">${icon(mark[c.state])}${esc(c.name)}<span class="d">${c.state === "run" || !c.at ? "running" : esc(ago(c.at, now))}</span></div>`).join("");
  }
  if (d.size?.files) {
    out += `<div class="size"><span><b>${d.size.files}</b> ${d.size.files === 1 ? "file" : "files"}</span><span><b>+${d.size.added}</b> added</span><span><b>−${d.size.removed}</b> removed</span></div>`;
  }
  const said = d.comments ?? [];
  if (said.length) {
    out += sh("Latest", `${said.length} of ${d.comments_total ?? said.length}`) + said.map((c) =>
      `<div class="cmt">${whoMark(c.who, s)}<span class="hd"><b>${esc(s.people[c.who] ?? c.who)}</b>${c.to ? `<span class="to">${icon("arrow-right")}${whoMark(c.to, s)}</span>` : ""}· ${esc(ago(c.at, now))}</span>` +
      `<span class="bd md">${md(c.body)}</span></div>`).join("");
  } else if (d.body) {
    out += `<p class="sub md">${md(d.body)}</p>`;
  }
  const links =
    (d.closes ?? []).map((r) => refRow(s, "issue", "Closes", r)).join("") +
    (d.mentioned_by ?? []).map((r) => refRow(s, "pr", "Mentioned by", r, true)).join("") +
    (d.epic ? refRow(s, "flag", "Epic", { ...d.epic, title: d.epic.title?.replace(/^Epic:\s*/i, "") ?? null }) : "");
  if (links) out += sh("Links") + links;
  return out + tellRow(s, d, open) + `</div>`;
}

/** A post the page refused: what happened in one line, and the way back to the item. */
export function renderRefused(why: string, back: string): string {
  return page(
    "Not sent",
    `<div class="ps-wrap">${brandHead(true)}` +
      `<div class="calm-box"><div class="answer calm"><span class="n">Not sent</span></div>` +
      `<p class="sub">${esc(why)}.</p><p class="sub"><a href="${esc(back)}">Back to the item</a></p></div></div>`,
  );
}

export function renderEmpty(repo?: string): string {
  return page(
    "Project status",
    `<div class="ps-wrap">${brandHead(true)}` +
      `<div class="calm-box"><span class="mark lg calm"></span><div class="answer calm"><span class="n">No status</span> yet</div>` +
      `<p class="sub">${repo ? `Nothing has been published for ${esc(repo)}. ` : ""}The first refresh runs on the next issue or PR event.</p></div></div>`,
  );
}

/** "/": every project that publishes here. */
export function renderIndex(repos: string[]): string {
  if (!repos.length) return renderEmpty();
  return page(
    "Projects",
    `<div class="ps-wrap">${brandHead(false)}<h1 class="sh">Projects<span class="c">${repos.length}</span></h1>` +
      repos.map((r) => `<div class="item"><span class="lead">${icon("list")}</span><span><a class="t" href="/${esc(r)}">${esc(r)}</a></span><span class="end"></span></div>`).join("") +
      `</div>`,
  );
}

const brandHead = (calm: boolean) =>
  `<div class="ps-head"><a class="brand" href="/"><span class="mark${calm ? " calm" : ""}"></span>Project status</a></div>`;

function page(title: string, body: string): string {
  return (
    `<!doctype html><html lang="en"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">` +
    `<meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Status">` +
    `<meta name="robots" content="noindex"><title>${esc(title)} · Project status</title>` +
    `<style>${KIT_CSS}</style></head><body>${ICONS}${body}</body></html>`
  );
}
