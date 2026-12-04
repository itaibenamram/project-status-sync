// The Status page, drawn from one Status with kit v3.0's classes (story flow 1, steps 1 to 5).
// Pure: the same Status and clock always give the same HTML.

import { ICONS, KIT_CSS } from "./kit.gen";

export type Who = string; // "you", "claude", or an agent key from the settings
export type State = "fixing" | "quiet" | "ready" | "running" | "moving";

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
  action?: "approve" | "merge" | "decide";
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
};

function needRow(r: Row, now: Date): string {
  const a = ACTION[r.action ?? (r.kind === "pr" ? "merge" : "decide")];
  const label = `${a.verb} ${ref(r)}`;
  return (
    `<div class="item"><span class="need-bar"></span>` +
    `<span>${link(r.url, esc(r.title), ' class="t"')}<span class="m">${icon(r.kind === "pr" ? "pr" : "issue")}` +
    `<span class="ref">${esc(ref(r))}</span>· ${esc(age(r.since, now))}</span></span>` +
    `<span class="end">${link(r.url, icon(a.icon), ` class="act need" aria-label="${esc(label)}" title="${esc(label)}"`)}</span></div>`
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

function workRow(r: Row, s: Status, now: Date): string {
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
    `<div class="item">${whoMark(r.waiting_on, s)}` +
    `<span>${link(r.url, esc(r.title), ' class="t"')}<span class="m">${icon(r.kind === "pr" ? "pr" : "issue")}` +
    `<span class="ref">${esc(ref(r))}</span>· ${workMeta(r, now)}</span></span><span class="end">${end}</span></div>`
  );
}

function epicRow(e: Epic): string {
  const total = e.done + e.in_progress + e.to_do;
  const said = `${e.done} of ${total} done, ${e.in_progress} in progress, ${e.to_do} to do`;
  return (
    `<div class="epic">${link(e.url, esc(e.title), ' class="t"')}` +
    `<span class="f"><span class="ref">#${e.number}</span> · ${e.done} of ${total} done · ${e.in_progress} in progress</span>` +
    `<span class="bar" role="img" aria-label="${said}"><span class="d" style="flex:${e.done}"></span>` +
    `<span class="p" style="flex:${e.in_progress}"></span><span class="o" style="flex:${e.to_do}"></span></span></div>`
  );
}

function mergedRow(m: Merged, now: Date): string {
  return (
    `<div class="item"><span class="lead">${icon("merge")}</span>` +
    `<span>${link(m.url, esc(m.title), ' class="t"')}<span class="m"><span class="ref">PR ${m.number}</span>· ${esc(ago(m.merged_at, now))}</span></span>` +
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

export function renderStatus(s: Status, now: Date): string {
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
      s.needs_you.map((r) => needRow(r, now)).join("");

  const work =
    `<h2 class="sh">The work<span class="counts"><span><b>${s.work.stuck}</b>stuck</span><span><b>${s.work.moving}</b>moving</span></span></h2>` +
    s.work.items.map((r) => workRow(r, s, now)).join("");

  const week = s.merged.week.length;
  const more = week > s.merged.latest.length
    ? link(weekUrl(s, now), `All ${week} this week${icon("right", "i sm")}`, ' class="more"')
    : "";
  const ver = s.app_version ? `<span class="ver">${icon("phone")}App <b>${esc(s.app_version)}</b></span>` : "";
  const getting =
    (s.epics.length
      ? `<h2 class="sh">Getting there<span class="c">${s.epics.length} ${s.epics.length === 1 ? "epic" : "epics"}</span></h2>` +
        s.epics.map(epicRow).join("")
      : "") +
    `<h2 class="sh">Merged lately</h2>` +
    (week ? s.merged.latest.map((m) => mergedRow(m, now)).join("") : `<p class="sub">Nothing merged this week.</p>`) +
    (more || ver ? `<div class="row">${more}<span class="grow"></span>${ver}</div>` : "");

  return page(
    calm ? "Nothing needs you" : `${n} ${n === 1 ? "needs" : "need"} you`,
    `<div class="ps-wrap">${head}${behind}<div class="ps-desk"><div class="top">${top}</div><div>${work}</div><div>${getting}</div></div></div>`,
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
