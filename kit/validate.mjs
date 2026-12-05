#!/usr/bin/env node
// Kitflow guardrails. Checks every kit/src/*.html against the kit contract.
// Usage: node kit/validate.mjs        (exit 1 when there are errors)
import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { checkModel, parseModel } from "./erd.mjs";

// A story's life: draft → for approval → approved → in development → shipped. A change request on an
// approved, in-development or shipped story makes it changed (small) or reopened (a new issue or a redesign),
// and both lead to the next version, for approval.
export const STATUSES = ["draft", "for approval", "approved", "in development", "shipped", "changed", "reopened"];
export const SETTLED = ["approved", "in development", "shipped"];
export const PRESETS = ["ux", "blueprint", "delta"];
export const CHECK_STATES = ["not started", "partly", "done"];

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", middot: "·", rarr: "→", larr: "←", mdash: "—", ndash: "–", hellip: "…", times: "×", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”" };

function decodeEntities(value) {
  return value
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}

function decode(html = "") {
  return decodeEntities(html.replace(/<[^>]+>/g, ""));
}

export function text(html = "") {
  return decode(html.replace(/<br\s*\/?>/gi, " ")).replace(/\s+/g, " ").trim();
}

export function meta(html, name) {
  const tag = html.match(new RegExp(`<meta[^>]*name="kit:${name}"[^>]*>`, "i"));
  return tag ? (tag[0].match(/content="([^"]*)"/i) || [])[1] : undefined;
}

const isOutsideUrl = (value) => {
  const url = value.trim();
  if (!/^https?:\/\//i.test(url)) return false;
  try { return new URL(url).hostname !== "www.w3.org"; } catch { return true; }
};

// Match CSS URLs while skipping comments and strings such as content: "url(…)".
function hasOutsideCssUrl(css) {
  const urls = /\/\*[\s\S]*?\*\/|\burl\(\s*(?:"([^"]*)"|'([^']*)'|([^\s)]+))\s*\)|@import(?:\s|\/\*[\s\S]*?\*\/)*(?:"([^"]*)"|'([^']*)')|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'/gi;
  for (const [, quoted, single, bare, importQuoted, importSingle] of css.matchAll(urls)) {
    if (isOutsideUrl(quoted ?? single ?? bare ?? importQuoted ?? importSingle ?? "")) return true;
  }
  return false;
}

export function hasOutsideLink(html, allowedHref) {
  const tags = /<!--[\s\S]*?-->|<([a-z][\w:-]*)(?=[\s/>])((?:"[^"]*"|'[^']*'|[^'">])*)>/gi;
  const attributes = /([^\s=/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+)))?/g;
  let tag;
  while ((tag = tags.exec(html))) {
    if (!tag[1]) continue;
    const name = tag[1].toLowerCase();
    for (const [, attr, quoted, single, bare] of tag[2].matchAll(attributes)) {
      const key = attr.toLowerCase();
      if (!/^(href|xlink:href|src|srcset|action|formaction|poster|style)$/.test(key)) continue;
      const value = decodeEntities(quoted ?? single ?? bare ?? "").trim();
      if (key === "style") {
        if (hasOutsideCssUrl(value)) return true;
      } else if (key === "srcset") {
        // A candidate's URL can contain commas, but a trailing comma ends it without a descriptor.
        for (const [, url] of value.matchAll(/([^,\s]\S*)(?:(?<!,)\s+[^,]*)?/g)) {
          if (isOutsideUrl(url.replace(/,+$/, ""))) return true;
        }
      } else if (isOutsideUrl(value) && !(key === "href" && allowedHref?.test(value))) return true;
    }
    // These elements hold text. Only <style> text can contain a CSS reference.
    if (/^(style|script|title|textarea|iframe|xmp|noembed|noframes)$/.test(name)) {
      const end = new RegExp(`</${name}\\s*>`, "ig");
      end.lastIndex = tags.lastIndex;
      const close = end.exec(html);
      if (name === "style" && hasOutsideCssUrl(html.slice(tags.lastIndex, close?.index))) return true;
      tags.lastIndex = close ? end.lastIndex : html.length;
    }
  }
  return false;
}

const all = (re, s) => [...s.matchAll(re)];
const blockById = (html, id) => (html.match(new RegExp(`<section[^>]*id="${id}"[^>]*>([\\s\\S]*?)</section>`, "i")) || [])[1];
const codeBlocks = (html = "") =>
  all(/<pre[^>]*class="[^"]*\bcode\b[^"]*"[^>]*>([\s\S]*?)<\/pre>/gi, html).map((m) => decode(m[1]).replace(/^\n+|\s+$/g, ""));
const items = (html = "") => all(/<li[^>]*>([\s\S]*?)<\/li>/gi, html).map((m) => text(m[1])).filter(Boolean);
const rows = (tableHtml = "") =>
  all(/<tr[^>]*>([\s\S]*?)<\/tr>/gi, tableHtml).map((r) => all(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi, r[1]).map((c) => text(c[1])));

export function parseFlow(html) {
  const parts = html.split(/(<section[^>]*class="[^"]*\bstep\b[^"]*"[^>]*>)/i);
  const steps = parts
    .slice(1)
    .flatMap((part, i) => (i % 2 ? [] : [{ open: part, s: parts[i + 2].split(/<\/section>/i)[0] }]))
    .map(({ open, s }) => {
      const cap = s.slice(Math.max(0, s.search(/class="cap"/i)));
      return {
        num: text((cap.match(/class="num"[^>]*>([\s\S]*?)<\//i) || [])[1]),
        title: text((cap.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i) || [])[1]),
        text: all(/<p(?:\s[^>]*)?>([\s\S]*?)<\/p>/gi, cap).map((m) => text(m[1])).join(" "),
        checks: all(/<[a-z]+([^>]*\bdata-check="([^"]+)"[^>]*)>([\s\S]*?)<\/[a-z]+>/gi, s).map((m) => ({ id: m[2], label: text(m[3]) })),
        code: codeBlocks(s),
        from: text((open.match(/\bdata-from="([^"]*)"/i) || [])[1]),
        screen: text(s),
      };
    });
  const needsHtml = (html.match(/<table[^>]*class="[^"]*\bneeds\b[^"]*"[^>]*>([\s\S]*?)<\/table>/i) || [])[1];
  const changedHtml = blockById(html, "changed");
  return {
    title: text((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1]),
    status: meta(html, "status"),
    version: meta(html, "version"),
    preset: meta(html, "preset"),
    epic: meta(html, "epic"),
    issues: meta(html, "issues"),
    story: text((html.match(/<p[^>]*class="[^"]*\bstory\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i) || [])[1]),
    roles: items((html.match(/<ul[^>]*class="[^"]*\broles\b[^"]*"[^>]*>([\s\S]*?)<\/ul>/i) || [])[1]),
    steps,
    needs: needsHtml ? rows(needsHtml) : [],
    open: items(blockById(html, "open")),
    decided: items(blockById(html, "decided")),
    changed: changedHtml ? rows(changedHtml) : [],
    modules: all(/<section[^>]*class="[^"]*\bmodule\b[^"]*"[^>]*>([\s\S]*?)<\/section>/gi, html).map((m) => ({
      id: (m[0].slice(0, m[0].indexOf(">")).match(/\bid="([^"]*)"/i) || [])[1] ?? "",
      title: text((m[1].match(/<h2[^>]*>([\s\S]*?)<\/h2>/i) || [])[1]),
      points: ((b) => [...all(/<p(?:\s[^>]*)?>([\s\S]*?)<\/p>/gi, b), ...all(/<li[^>]*>([\s\S]*?)<\/li>/gi, b)])(m[1].replace(/<table[\s\S]*?<\/table>/gi, "")).map((x) => text(x[1])).filter(Boolean),
      tables: all(/<table[^>]*>([\s\S]*?)<\/table>/gi, m[1]).map((t) => rows(t[1])).filter((r) => r.length > 1),
      code: codeBlocks(m[1]),
      models: all(/<pre[^>]*class="[^"]*\bmodel\b[^"]*"[^>]*>([\s\S]*?)<\/pre>/gi, m[1]).map((x) => x[1]),
      isDataModel: /\bid="data-model"/i.test(m[0].slice(0, m[0].indexOf(">"))) || /data model/i.test(text((m[1].match(/<h2[^>]*>([\s\S]*?)<\/h2>/i) || [])[1])),
      diagram: /<pre[^>]*class="[^"]*\bmodel\b|<svg[^>]*class="[^"]*\berd\b/i.test(m[1]),
    })),
  };
}

// A markdown table row split into cells. "\|" is a literal bar inside a cell, never a column break.
export const cells = (line) => line.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));

// Each registry has four columns; checks.md may add two more, Evidence and Verified, when its header names them.
// A row with more cells than its table (a "|" in the text) keeps its first and last columns, and the extra text is
// joined back into the text column, so nothing is lost; the build warns about it. A shorter row reads as empty cells.
const REGISTRY_WIDTH = 4;
const CHECKS_WIDTH = 6;

function registryTable(kitDir, name) {
  const file = join(kitDir, "stories", name);
  if (!existsSync(file)) return { width: REGISTRY_WIDTH, lines: [] };
  const all = readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.trim().startsWith("|"))
    .map((line) => {
      const c = cells(line);
      return c.slice(1, c[c.length - 1] === "" ? -1 : undefined);
    });
  const head = all.find((inner) => /^(?:id|#)$/i.test(inner[0] ?? ""));
  const width = name === "checks.md" && head && head.length >= CHECKS_WIDTH && /evidence/i.test(head[4] ?? "") ? CHECKS_WIDTH : REGISTRY_WIDTH;
  const lines = all.filter((inner) => inner.length >= REGISTRY_WIDTH && inner[0] && !/^-+$/.test(inner[0]) && !/^(?:id|#)$/i.test(inner[0]));
  return { width, lines };
}

function registryRows(kitDir, name) {
  const { width, lines } = registryTable(kitDir, name);
  return lines.map((inner) => {
    const tail = width - 2;
    const fixed = inner.length > width ? [inner[0], inner.slice(1, inner.length - tail).join(" | "), ...inner.slice(inner.length - tail)] : [...inner, ...Array(width - inner.length).fill("")];
    return ["", ...fixed, ""];
  });
}

// Rows of checks.md and decisions.md with more cells than the registry has columns.
export function registryProblems(kitDir) {
  return ["checks.md", "decisions.md"].flatMap((name) => {
    const { width, lines } = registryTable(kitDir, name);
    return lines.filter((inner) => inner.length > width).map((inner) => ({ file: `stories/${name}`, id: inner[0], cells: inner.length, expected: width }));
  });
}

export function readChecks(kitDir) {
  return new Map(registryRows(kitDir, "checks.md").map((c) => [c[1], { check: c[2], status: c[3], flow: c[4], evidence: c[5] ?? "", verified: c[6] ?? "" }]));
}

export function readDecisions(kitDir) {
  return registryRows(kitDir, "decisions.md").map((c) => ({ id: c[1], decision: c[2], date: c[3], from: c[4] }));
}

export const problemText =(p) => `row ${p.id} has ${p.cells} cells, expected ${p.expected}. A "|" in the text splits the row; write it as \\|. The storybook still shows the row, with the extra text joined back in.`;

// Frontmatter: scalars, [a, b] lists and { key: value } maps on one line. Comments after " #" are dropped.
function parseValue(raw) {
  const value = raw.trim().replace(/^(["'])(.*)\1$/, "$2");
  if (/^\[.*\]$/.test(value)) return value.slice(1, -1).split(",").map((v) => v.trim()).filter(Boolean);
  if (/^\{.*\}$/.test(value))
    return Object.fromEntries(
      value.slice(1, -1).split(",").map((pair) => pair.split(":")).filter((kv) => kv.length >= 2).map(([k, ...v]) => [k.trim(), parseValue(v.join(":"))]),
    );
  return value;
}

export function frontmatter(file) {
  if (!existsSync(file)) return null;
  const head = (readFileSync(file, "utf8").match(/^---\r?\n([\s\S]*?)\r?\n---/) || [])[1];
  if (!head) return {};
  const out = {};
  for (const line of head.split(/\r?\n/)) {
    const m = line.match(/^([a-z_]+):\s*(.*?)\s*(?:\s#.*)?$/i);
    if (m) out[m[1]] = parseValue(m[2]);
  }
  return out;
}

export const readBrief = (kitDir, slug) => frontmatter(join(kitDir, "stories", `${slug}.brief.md`));

// A brief's "## History" table: one row per past version, kept in kit/history/flow-<slug>.v<N>.html.
//   | Version | Date | Status | Why it changed | Issues |
export function readHistory(kitDir, slug) {
  const file = join(kitDir, "stories", `${slug}.brief.md`);
  if (!existsSync(file)) return [];
  const body = readFileSync(file, "utf8").split(/^## History[^\n]*$/m)[1]?.split(/^## /m)[0] ?? "";
  return body
    .split("\n")
    .map(cells)
    .filter((c) => c.length >= 6 && /^v?\d+$/i.test(c[1]))
    .map((c) => ({ version: Number(c[1].replace(/^v/i, "")), date: c[2], status: c[3], why: c[4], issues: issueList(c[5]?.replace(/[—–-]/g, "") ?? "") }));
}

export const historyFile = (slug, version) => `history/flow-${slug}.v${version}.html`;

// Issue trackers. A kit turns one on in kit.brief.md: tracker: { kind: github, repo: owner/name }
// (GitLab adds host: gitlab.example.com). Off by default. The build stores numbers and never calls the tracker.
export const TRACKERS = {
  github: ({ repo, host = "github.com" }) => (n) => `https://${host}/${repo}/issues/${n}`,
  gitlab: ({ repo, host = "gitlab.com" }) => (n) => `https://${host}/${repo}/-/issues/${n}`,
};

export function readTracker(kitDir) {
  const t = frontmatter(join(kitDir, "kit.brief.md"))?.tracker;
  if (t?.kind === undefined && t?.repo === undefined) return null; // "off", or no tracker line
  const make = TRACKERS[t.kind];
  if (!make || !/^[\w.-]+(?:\/[\w.-]+)+$/.test(t.repo ?? "")) return { ...t, error: `tracker needs kind: ${Object.keys(TRACKERS).join(" | ")} and repo: owner/name` };
  return { ...t, url: make(t) };
}

// Proof. A kit sets proof: off | show | require in kit.brief.md; missing means show. Under show, every check gets
// a proof state and the build prints one summary line; under require, a story whose checks are all done or whose
// PR has merged also fails the build while any check is not proven. off is the storybook as it was before.
export const PROOF_LEVELS = ["off", "show", "require"];
export const PROOF_STATES = ["proven", "unproven", "failed"];

export function readProof(kitDir) {
  const v = frontmatter(join(kitDir, "kit.brief.md"))?.proof;
  return v === undefined || v === "" ? "show" : String(v);
}

// The Verified cell: pass|fail <date> @<short sha> by <who>.
const VERIFIED = /^(pass|fail)\s+(\d{4}-\d{2}-\d{2})\s+@([0-9a-f]{4,40})\s+by\s+(\S.*)$/i;
export function parseVerified(cell = "") {
  const v = String(cell).trim();
  if (!v) return null;
  const m = v.match(VERIFIED);
  return m ? { result: m[1].toLowerCase(), date: m[2], sha: m[3].toLowerCase(), by: m[4].trim() } : { error: v };
}

// The Evidence cell: items joined by " · ". "PR #84" is a pull request; "file › test name" (or " > ") is a test;
// anything else is a file, a screenshot when it ends in an image extension.
export function parseEvidence(cell = "") {
  return String(cell)
    .split(/\s+·\s+/)
    .map((x) => x.trim())
    .filter(Boolean)
    .map((label) => {
      const pr = label.match(/^PR\s*#?(\d+)$/i);
      if (pr) return { label, kind: "pr", pr: pr[1] };
      const t = label.match(/^(\S+?)\s+(?:›|>)\s+(.+)$/);
      if (t) return { label, kind: "test", file: t[1], name: t[2].trim() };
      return { label, kind: /\.(?:png|jpe?g|webp|gif|avif)$/i.test(label) ? "shot" : "file", file: label };
    });
}

// What git knows, read once per kit: merged pull requests (from merge and squash commit subjects), whether a commit
// resolves, when a file last changed, and when proof: require was turned on. Without git, nothing is known.
// In a shallow clone (CI's usual fetch-depth: 1) older commits and merges are missing, so none of this can be
// trusted: shallow is true, and proof doesn't judge by git until the clone has its history.
export function gitFacts(kitDir) {
  const git = (args, input) => {
    const r = spawnSync("git", args, { cwd: kitDir, encoding: "utf8", input });
    return r.status === 0 ? r.stdout : null;
  };
  const top = git(["rev-parse", "--show-toplevel"])?.trim() || null;
  if (!top) return { top: null, shallow: false, merged: new Map(), resolves: () => false, changedAt: () => null, requireSince: null };
  const shallow = git(["rev-parse", "--is-shallow-repository"])?.trim() === "true";
  const merged = new Map();
  for (const line of (git(["log", "--format=%cI%x09%s", "HEAD"]) ?? "").split("\n")) {
    const [when, subject = ""] = line.split("\t");
    const n = (subject.match(/^Merge pull request #(\d+)\b/) || subject.match(/\(#(\d+)\)\s*$/) || [])[1];
    if (n && !merged.has(n)) merged.set(n, when);
  }
  const seen = new Map();
  const resolves = (sha) => {
    if (!sha) return false;
    if (!seen.has(sha)) seen.set(sha, git(["cat-file", "-e", `${sha}^{commit}`]) !== null);
    return seen.get(sha);
  };
  const changedAt = (...files) => git(["log", "-1", "--format=%cI", "--", ...files])?.trim() || null;
  const committed = git(["log", "-1", "--format=%cI", "-G^proof:[[:space:]]*require", "--", "kit.brief.md"])?.trim();
  const now = readProof(kitDir) === "require" && !(git(["show", "HEAD:./kit.brief.md"]) ?? "").match(/^proof:\s*require\b/m);
  return { top, shallow, merged, resolves, changedAt, requireSince: now ? new Date().toISOString() : committed || null };
}

// The proof of one check: proven, unproven or failed, else its own status (not started, partly).
// level is the kit's proof setting; under require a commit that doesn't resolve leaves the check unproven.
export function proofOf(row, { kitDir, level, facts, slug }) {
  const evidence = parseEvidence(row.evidence).map((e) => ({ ...e, ...evidenceFound(e, kitDir, facts) }));
  const verified = parseVerified(row.verified);
  const base = { evidence, verified, note: "" };
  if (verified?.result === "fail") return { ...base, state: "failed", why: `failed on @${verified.sha}` };
  const missing = evidence.find((e) => !e.ok);
  const why =
    !evidence.length ? "no evidence named; add a screenshot or a test"
    : missing ? missing.why
    : verified?.error ? `the Verified cell "${verified.error}" doesn't read as pass|fail <date> @<sha> by <who>`
    : !verified ? `not verified yet; run kitflow:verify ${slug ?? "<story>"}`
    : !facts.resolves(verified.sha) && level === "require" && !facts.shallow ? `commit @${verified.sha} doesn't resolve; verify again on the merged code`
    : "";
  if (!why) return { ...base, state: "proven", why: "", note: facts.resolves(verified.sha) ? "" : facts.shallow ? "commit not in this shallow clone" : "commit unknown" };
  return row.status === "done" ? { ...base, state: "unproven", why } : { ...base, state: row.status, why: "" };
}

function evidenceFound(e, kitDir, facts) {
  if (e.kind === "pr") return facts.merged.has(e.pr) || facts.shallow ? { ok: true } : { ok: false, why: `PR #${e.pr} is not merged here` };
  const bases = [kitDir, facts.top, dirname(kitDir)].filter(Boolean);
  const file = bases.map((b) => join(b, e.file)).find((p) => existsSync(p));
  if (!file) return { ok: false, why: `evidence ${e.file} does not exist` };
  if (e.kind === "test" && !readFileSync(file, "utf8").includes(e.name)) return { ok: false, why: `${e.file} has no test named "${e.name}"` };
  return { ok: true };
}

// Every check's proof, and each story's counts, merged PRs and whether the gate holds it.
export function readProofs(kitDir, { level = readProof(kitDir), facts = gitFacts(kitDir) } = {}) {
  const checks = readChecks(kitDir);
  const proofs = new Map();
  for (const [id, row] of checks) proofs.set(id, level === "off" ? { state: row.status, evidence: [], verified: null, why: "", note: "" } : proofOf(row, { kitDir, level, facts, slug: row.flow?.replace(/^flow-/, "") }));
  return { level, facts, checks, proofs };
}

export function proofCounts(ids, proofs) {
  const n = (s) => ids.filter((id) => proofs.get(id)?.state === s).length;
  const proven = n("proven"), unproven = n("unproven"), failed = n("failed");
  const partly = n("partly");
  const todo = ids.length - proven - unproven - failed - partly;
  const sentence = [`${proven} of ${ids.length} proven`, unproven && `${unproven} unproven`, failed && `${failed} failed`, partly && `${partly} partly`, todo && `${todo} not started`].filter(Boolean).join(" · ");
  return { total: ids.length, proven, unproven, failed, partly, todo, sentence };
}

// The gate: a story is built when one of its PRs merged (or it shipped) or all its checks are done. A built story
// with checks that aren't proven is "built, not proven". Under require it fails the build, unless it was built before
// proof: require was turned on; that one only warns, and its next version must pass.
// A story built across several PRs stays "in development" (or changed, reopened) until its last part ships. While it
// does, only the checks already delivered must be proven: those marked done whose PR evidence, if any, has merged.
// The rest are still to build and never fail the build. Shipped, or any other status, holds every check to proof.
export const PARTLY_BUILT = ["in development", "changed", "reopened"];
export function storyGate({ slug, status, prs, ids, checks, proofs, facts }) {
  const merged = prs.filter((n) => facts.merged.has(n));
  const shipped = status === "shipped";
  const allDone = ids.length > 0 && ids.every((id) => checks.get(id)?.status === "done");
  const built = merged.length > 0 || shipped || allDone;
  const waitsOn = (id) => parseEvidence(checks.get(id)?.evidence).filter((e) => e.kind === "pr" && !facts.merged.has(e.pr) && !facts.shallow).map((e) => e.pr);
  const delivered = (id) => checks.get(id)?.status === "done" && !waitsOn(id).length;
  const partly = PARTLY_BUILT.includes(status) && !ids.every(delivered);
  const toBuild = partly ? ids.filter((id) => !delivered(id)) : [];
  const open = ids.filter((id) => !toBuild.includes(id) && proofs.get(id)?.state !== "proven");
  // Git dates carry their own time zone, so they are compared as times, never as text.
  const when = merged.length ? Math.max(...merged.map((n) => Date.parse(facts.merged.get(n)))) : Date.parse(facts.changedAt(`stories/${slug}.brief.md`, `src/flow-${slug}.html`) ?? "");
  const before = Boolean(facts.requireSince) && when < Date.parse(facts.requireSince);
  const reason = merged.length ? `PR ${merged.map((n) => `#${n}`).join(", ")} merged` : shipped ? "shipped" : "all checks done";
  return { built, notProven: built && open.length > 0, open, toBuild, waitsOn, merged, reason, before, partly };
}

// "#60, 57" and "60,57" both read as [60, 57]. Anything that isn't a whole number is kept, so the check can name it.
export const issueList = (v) => (v === undefined || v === "" ? [] : (Array.isArray(v) ? v : String(v).split(",")).map((x) => String(x).trim().replace(/^#/, "")).filter(Boolean));

export function readEpics(kitDir) {
  return new Map(
    existsSync(join(kitDir, "stories", "epics.md"))
      ? readFileSync(join(kitDir, "stories", "epics.md"), "utf8")
          .split("\n")
          .map(cells)
          .filter((c) => c.length >= 5 && c[1] && c[1] !== "#" && !/^-+$/.test(c[1]) && !/^(?:id|epic|number)$/i.test(c[1]))
          .map((c) => [c[1].replace(/^#/, ""), { title: c[2], purpose: c[3] }])
      : [],
  );
}

// A module counts as one of the required sections by its id, or by an older title agents have used.
export const SECTIONS = {
  "data-model": { ids: ["data-model"], title: /^data model$/i },
  "code-hygiene": { ids: ["code-hygiene", "code", "files"], title: /code hygiene|files touched|^files$|file layout|implementation areas/i },
};
export const section = (flow, name) => flow.modules.find((m) => SECTIONS[name].ids.includes(m.id) || SECTIONS[name].title.test(m.title));

// Words a person would type for a thing: "API key" is found in "API keys" and "api key".
const mentions = (haystack, name) => new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+")}(?:s|es)?\\b`, "i").test(haystack);

const COLOR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|lab|lch)\(/i;

function lintColors(raw) {
  const scoped = raw.replace(/<!--\s*drift:start\s*-->[\s\S]*?<!--\s*drift:end\s*-->/gi, "").replace("/*KIT_CSS*/", "");
  const found = [];
  for (const m of scoped.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)) if (COLOR.test(m[1])) found.push(`<style>: ${m[1].match(COLOR)[0]}`);
  for (const m of scoped.matchAll(/style="([^"]*)"/gi)) if (COLOR.test(m[1])) found.push(`style="${m[1].slice(0, 60)}"`);
  return found;
}

export function validate(kitDir) {
  const errors = [];
  const warnings = [];
  const notes = [];
  const err = (f, m) => errors.push(`${f}: ${m}`);
  const warn = (f, m) => warnings.push(`${f}: ${m}`);
  const srcDir = join(kitDir, "src");

  if (!existsSync(join(kitDir, "kit.brief.md"))) err("kit", "missing kit.brief.md (run the kit interview first)");
  if (!existsSync(join(kitDir, "kit.css"))) err("kit", "missing kit.css");
  if (!existsSync(join(kitDir, "icons.svg"))) err("kit", "missing icons.svg");
  if (!existsSync(srcDir)) return { errors: [...errors, "kit: missing src/"], warnings, notes };

  const checks = readChecks(kitDir);
  const tracker = readTracker(kitDir);
  if (tracker?.error) err("kit.brief.md", tracker.error);
  const epics = readEpics(kitDir);
  const level = readProof(kitDir);
  if (!PROOF_LEVELS.includes(level)) err("kit.brief.md", `proof: "${level}" must be one of: ${PROOF_LEVELS.join(", ")} (missing means show)`);
  const proof = PROOF_LEVELS.includes(level) && level !== "off" ? readProofs(kitDir, { level }) : null;
  const builtNotProven = [];
  const twice = (ids, file) => ids.filter((id, i) => ids.indexOf(id) !== i).forEach((id) => err(file, `${id} is used twice; give the newer one the next free number`));
  twice(readDecisions(kitDir).map((d) => d.id), "stories/decisions.md");
  twice(registryRows(kitDir, "checks.md").map((c) => c[1]), "stories/checks.md");
  for (const p of registryProblems(kitDir)) warn(p.file, problemText(p));
  const pages = readdirSync(srcDir).filter((n) => n.endsWith(".html")).sort();
  if (!pages.includes("kit.html")) err("kit", "missing src/kit.html");

  for (const name of pages) {
    const raw = readFileSync(join(srcDir, name), "utf8");
    const f = `src/${name}`;
    const type = meta(raw, "type");
    for (const marker of ["/*KIT_CSS*/", "<!--KIT_ICONS-->"]) if (!raw.includes(marker)) err(f, `missing marker ${marker}`);
    if (!["kit", "flow", "screen"].includes(type)) err(f, 'needs <meta name="kit:type" content="kit|flow|screen">');
    if (hasOutsideLink(raw)) err(f, "outside link found; pages must be self-contained");
    if (/<link[^>]+stylesheet|<script[^>]+src=/i.test(raw)) err(f, "external stylesheet or script; use kit.css only");
    for (const c of lintColors(raw)) err(f, `raw color outside kit.css (${c}); use a token, or wrap a drift sample in <!-- drift:start --> … <!-- drift:end -->`);

    if (type === "kit" && !meta(raw, "version")) err(f, 'needs <meta name="kit:version">');
    if (type === "kit" || type === "screen") {
      const figs = all(/<figure[^>]*>([\s\S]*?)<\/figure>/gi, raw);
      const bare = figs.filter((m) => !/<figcaption/i.test(m[1])).length;
      if (bare) err(f, `${bare} figure(s) without a figcaption`);
      if (type === "kit" && figs.length < 6) warn(f, `only ${figs.length} figures; a kit usually has 15+`);
    }

    if (type === "flow") {
      const flow = parseFlow(raw);
      const slug = basename(name, ".html").replace(/^flow-/, "");
      if (!STATUSES.includes(flow.status)) err(f, `kit:status must be one of: ${STATUSES.join(", ")}`);
      if (!PRESETS.includes(flow.preset)) err(f, `kit:preset must be one of: ${PRESETS.join(", ")}`);
      const version = Number(flow.version);
      if (!Number.isInteger(version) || version < 1) err(f, "kit:version must be a whole number (1, 2, …)");
      if (!/^As an? /i.test(flow.story)) err(f, 'story (<p class="story">) must start with "As a" or "As an"');
      if (flow.steps.length < 3 || flow.steps.length > 9) err(f, `${flow.steps.length} steps; a story has 3–9`);
      flow.steps.forEach((s, i) => {
        if (!s.num) err(f, `step ${i + 1} has no caption number (.cap .num)`);
        if (!s.text) err(f, `step ${i + 1} caption has no <p> saying what happens`);
        if (!s.checks.length) err(f, `step ${i + 1} has no check (data-check)`);
      });
      if (flow.needs.length < 2) err(f, 'missing "What this flow needs" (<table class="needs"> with a header and rows)');
      if (!flow.open.length && !flow.decided.length) err(f, 'missing <section id="open"> or <section id="decided"> with <li> items');
      if ((version > 1 || flow.preset === "delta") && flow.changed.length < 2) err(f, 'version > 1 needs <section id="changed"> with a table of what changed');
      if (flow.preset !== "ux" && !flow.modules.length) warn(f, 'blueprint/delta with no <section class="module">');
      for (const m of flow.modules.filter((x) => x.isDataModel)) {
        if (!m.diagram || m.code.length) err(f, `Data model must be a diagram: write things and links in <pre class="model"> (see story-anatomy.md), not text or <pre class="code">`);
        for (const src of m.models) for (const e of checkModel(src)) err(f, `data model: ${e}`);
      }

      // Story rules added in 0.3.0. An approved flow written before them gets a warning; its next version must pass.
      const brief = readBrief(kitDir, slug);
      const settled = SETTLED.includes(flow.status);
      const rule = settled ? warn : err;
      const later = settled ? " (fix it in the next version)" : "";
      if (!brief) warn(f, `no story brief at stories/${slug}.brief.md`);
      else {
        const b = `stories/${slug}.brief.md`;
        if (brief.version === undefined) err(b, `needs version: ${flow.version ?? "N"} to match the page`);
        else if (String(brief.version) !== String(flow.version)) err(b, `version ${brief.version} doesn't match the page (kit:version ${flow.version}); the brief and page always change together`);
        if (brief.created !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(String(brief.created))) warn(b, `created: "${brief.created}" is not a date; write it as YYYY-MM-DD, or leave it out and the build takes it from git`);
        if (brief.status !== flow.status) err(b, `status "${brief.status ?? ""}" doesn't match the page (kit:status "${flow.status ?? ""}"); the brief and page always change together`);
      }

      if (tracker || flow.epic !== undefined || flow.issues !== undefined || brief?.epic !== undefined || brief?.issues !== undefined) {
        const b = `stories/${slug}.brief.md`;
        const pageEpic = issueList(flow.epic);
        const pageIssues = issueList(flow.issues);
        const briefEpic = issueList(brief?.epic);
        const briefIssues = issueList(brief?.issues);
        for (const n of [...(tracker ? [...pageEpic, ...briefEpic] : []), ...pageIssues, ...briefIssues]) if (!/^\d+$/.test(n)) err(f, `"${n}" is not an issue number; ${tracker ? "epic and issues hold" : "issues hold"} numbers only`);
        if (pageEpic.length > 1 || briefEpic.length > 1) err(f, "a flow belongs to one epic");
        if (tracker && !pageEpic.length) err(f, `needs <meta name="kit:epic" content="<issue number>">: the tracker is on, so every flow names its epic`);
        if (tracker && !pageIssues.length) err(f, `needs <meta name="kit:issues" content="<n>, <n>">: the tracker is on, so every flow names the issues it covers (no issue, no story)`);
        if (brief && pageEpic.join() !== briefEpic.join()) err(b, `epic ${briefEpic.join() || "(none)"} doesn't match the page (kit:epic ${pageEpic.join() || "(none)"})`);
        if (brief && [...pageIssues].sort().join() !== [...briefIssues].sort().join()) err(b, `issues [${briefIssues.join(", ")}] don't match the page (kit:issues ${pageIssues.join(", ") || "(none)"})`);
        if (epics.size && pageEpic.length && !epics.has(pageEpic[0])) warn(f, `epic ${pageEpic[0]} has no row in stories/epics.md; add | ${pageEpic[0]} | title | what it's for |`);
      }

      // History and the lifecycle past approval.
      const history = readHistory(kitDir, slug);
      const b = `stories/${slug}.brief.md`;
      for (const h of history) if (!existsSync(join(kitDir, historyFile(slug, h.version)))) err(b, `history row v${h.version} has no copy at ${historyFile(slug, h.version)}`);
      for (const n of (existsSync(join(kitDir, "history")) ? readdirSync(join(kitDir, "history")) : []).filter((x) => x.startsWith(`flow-${slug}.v`) && x.endsWith(".html"))) {
        const v = Number((n.match(/\.v(\d+)\.html$/) || [])[1]);
        if (v && !history.some((h) => h.version === v)) rule(b, `history/${n} has no row in the brief's ## History table (run node kit/build.mjs --adopt-history)${later}`);
      }
      if (["changed", "reopened"].includes(flow.status)) {
        if (!history.some((h) => h.version === version)) err(b, `a ${flow.status} flow keeps the version it reopens: copy kit/flow-${slug}.html to ${historyFile(slug, version)} and add its row to ## History`);
        if (flow.changed.length < 2) err(f, `a ${flow.status} flow needs <section id="changed"> with a row whose Why names the request`);
        if (flow.status === "reopened" && tracker) {
          const before = [...history].reverse().find((h) => SETTLED.includes(h.status));
          const fresh = issueList(flow.issues).filter((n) => !before?.issues.includes(n));
          if (!fresh.length) err(f, `reopened, but every issue in kit:issues was already in v${before?.version ?? "?"}; add the issue that reopens it`);
        }
      }
      if (["in development", "shipped"].includes(flow.status) && !issueList(brief?.prs).length) err(b, `a flow that is ${flow.status} names its pull requests: prs: [<number>, …]`);

      const storesData = brief?.stores_data;
      const contractData = flow.modules.some((m) => /contract/i.test(m.title) && m.code.some((c) => /\b(?:GET|POST|PUT|PATCH|DELETE) \/|CREATE TABLE|\bmigration/i.test(c)));
      const dataModel = section(flow, "data-model");
      if (brief && !["yes", "no"].includes(storesData)) rule(`stories/${slug}.brief.md`, `needs stores_data: yes or no (does this flow store or read data?)${later}`);
      if ((storesData === "yes" || (storesData === undefined && contractData)) && !dataModel) rule(f, `stores or reads data but has no Data model diagram (<section class="module" id="data-model"> with <pre class="model">)${later}`);
      for (const src of dataModel?.models ?? []) {
        const { things } = parseModel(src);
        const screens = flow.steps.map((st) => `${st.title} ${st.text} ${st.screen}`).join(" ");
        const unseen = things.filter((t) => t.key && !mentions(screens, t.name)).map((t) => t.name);
        if (!things.some((t) => t.key)) rule(f, `data model: mark the thing the screens are built on with * (for example *${things[0]?.name ?? "Goal"})${later}`);
        if (unseen.length) rule(f, `data model: ${unseen.join(", ")} never appears on a screen; name things in the screens' words${later}`);
      }

      if (flow.preset !== "ux") {
        const hygiene = section(flow, "code-hygiene");
        const body = hygiene ? [...hygiene.points, ...hygiene.code, ...hygiene.tables.flat(2)].join("\n") : "";
        if (!hygiene) rule(f, `blueprint/delta needs a Code hygiene section (<section class="module" id="code-hygiene">): the files it adds, changes and removes, migrations, and the tests${later}`);
        else {
          if (!/[\w-]+\/[\w.-]|\b[\w-]+\.(?:[jt]sx?|mjs|py|kt|swift|go|rs|rb|sql|css|html)\b/i.test(body)) rule(f, `Code hygiene names no files; list the files this flow adds, changes and removes${later}`);
          if (!/\btests?\b/i.test(body)) rule(f, `Code hygiene says nothing about tests; say which tests prove the checks${later}`);
          if (storesData === "yes" && !/migration|schema|no (?:database|schema|storage) change/i.test(body)) rule(f, `Code hygiene: the flow stores data, so say what the migration is, or "no schema change"${later}`);
        }
      }

      if (flow.steps.length && !flow.steps[0].from) rule(f, `step 1 needs data-from="<screen> › <control>": where the person starts, so a reader knows how they got here${later}`);
      const ids = new Set(flow.steps.flatMap((s) => s.checks.map((c) => c.id)));
      if (!checks.size && ids.size) err(f, "stories/checks.md is missing; every check needs a row there");
      for (const id of ids) {
        const row = checks.get(id);
        if (checks.size && !row) err(f, `check ${id} is not in stories/checks.md`);
        else if (row && !CHECK_STATES.includes(row.status)) err("stories/checks.md", `${id} status "${row.status}" must be one of: ${CHECK_STATES.join(", ")}`);
      }

      if (proof) {
        const gate = storyGate({ slug, status: flow.status, prs: issueList(brief?.prs), ids: [...ids], checks, proofs: proof.proofs, facts: proof.facts });
        if (gate.notProven) {
          builtNotProven.push({ slug, prs: gate.merged, failed: gate.open.filter((id) => proof.proofs.get(id)?.state === "failed").length });
          if (level === "require" && !proof.facts.shallow) {
            const lines = gate.open.map((id) => `    ${id}  ${proof.proofs.get(id).why || proof.proofs.get(id).state}`);
            const later = gate.toBuild.length ? `\n    Still to build (not held to proof while ${flow.status}): ${gate.toBuild.map((id) => `${id}${gate.waitsOn(id).length ? ` (waits on PR ${gate.waitsOn(id).map((n) => `#${n}`).join(", ")})` : ""}`).join(", ")}.` : "";
            const split = gate.merged.length && ![...PARTLY_BUILT, "shipped"].includes(flow.status) ? `\n    If this story is built across several PRs, set status: in development; then only checks already done must be proven.` : "";
            const say = `${slug}: ${gate.reason}, but ${gate.open.length === 1 ? "1 check is" : `${gate.open.length} checks are`} not proven:\n${lines.join("\n")}\n    Fix them and run kitflow:verify ${slug}.${later}${split}`;
            if (gate.before) warn(f, `${say}\n    It was built before proof: require, so this only warns; its next version must pass.`);
            else err(f, say);
          }
        }
      }
    }
  }
  if (proof?.facts.shallow) {
    const say = `proof: git history is shallow, so merged PRs and verified commits can't be checked${level === "require" ? " and the proof gate is off for this build" : ""}; fetch with fetch-depth: 0 (actions/checkout) to check proof.`;
    if (level === "require") warnings.unshift(say);
    else notes.push(say);
  }
  if (proof) {
    const unproven = [...proof.proofs].filter(([, p]) => p.state === "unproven");
    const failed = [...proof.proofs].filter(([, p]) => p.state === "failed").map(([id]) => id);
    const bare = unproven.filter(([id]) => !proof.checks.get(id).evidence.trim()).length;
    if (unproven.length)
      notes.push(`proof: ${unproven.length === 1 ? "1 check is" : `${unproven.length} checks are`} marked done ${bare === unproven.length ? "with no evidence" : "but not proven"} and ${unproven.length === 1 ? "reads" : "now read"} as unproven.\n       Run kitflow:verify <story> to prove them, story by story.`);
    if (failed.length) notes.push(`proof: ${failed.length === 1 ? "1 check failed" : `${failed.length} checks failed`}: ${failed.join(", ")}.`);
    if (builtNotProven.length && level === "show")
      notes.push(`proof: ${builtNotProven.length === 1 ? "1 story" : `${builtNotProven.length} stories`} built, not proven: ${builtNotProven.map((b) => `${b.slug}${b.prs.length ? ` (PR ${b.prs.map((n) => `#${n}`).join(", ")})` : ""}`).join(", ")}.`);
  }
  return { errors, warnings, notes };
}

export function report({ errors, warnings, notes = [] }) {
  for (const n of notes) console.log(n);
  for (const w of warnings) console.log(`warn  ${w}`);
  for (const e of errors) console.log(`ERROR ${e}`);
  console.log(errors.length ? `\n${errors.length} error(s), ${warnings.length} warning(s)` : `\nvalid · ${warnings.length} warning(s)`);
}

// Writes one check's Evidence and Verified cells: what kitflow:verify calls after running a check's evidence.
// Widens checks.md to six columns when it has four (the header and divider only; other rows read their new cells
// as empty). The commit is the current HEAD, or sha when given (after a squash merge, the merged commit on main);
// a sha must resolve here and is written short.
export function recordVerified(kitDir, id, { result, evidence = "", by = "agent", date = new Date().toISOString().slice(0, 10), sha } = {}) {
  if (!["pass", "fail"].includes(result)) throw new Error(`result must be pass or fail, not "${result}"`);
  const file = join(kitDir, "stories", "checks.md");
  if (!existsSync(file)) throw new Error("stories/checks.md is missing");
  const commit = sha === undefined ? shortSha(kitDir, "HEAD") : shortSha(kitDir, String(sha).trim());
  if (!commit && sha !== undefined) throw new Error(`commit ${sha} doesn't resolve here; fetch it first (git fetch origin main)`);
  if (!commit) throw new Error("no commit to record; commit first, or pass --sha <commit>");
  const esc = (v) => String(v).replace(/\|/g, "\\|");
  let found = false;
  const out = readFileSync(file, "utf8").split("\n").map((line) => {
    if (!line.trim().startsWith("|")) return line;
    const c = cells(line);
    const inner = c.slice(1, c[c.length - 1] === "" ? -1 : undefined);
    if (/^(?:id|#)$/i.test(inner[0] ?? "") && inner.length < CHECKS_WIDTH) return `${line.replace(/\s*$/, "")} Evidence | Verified |`;
    if (/^-+$/.test(inner[0] ?? "") && inner.length < CHECKS_WIDTH) return `${line.replace(/\s*$/, "")}---|---|`;
    if (inner[0] !== id) return line;
    found = true;
    const keep = line.split(/(?<!\\)\|/).slice(1, 5).map((x) => x.trim());
    return `| ${keep.join(" | ")} | ${esc(evidence)} | ${result} ${date} @${commit} by ${by} |`;
  });
  if (!found) throw new Error(`${id} is not in stories/checks.md`);
  writeFileSync(file, out.join("\n"));
  return `${result} ${date} @${commit} by ${by}`;
}

// A commit's short sha, or null when it doesn't resolve here.
function shortSha(kitDir, ref) {
  if (!/^[\w./~^-]+$/.test(ref) || ref.startsWith("-")) return null;
  const r = spawnSync("git", ["rev-parse", "--short", "--verify", "--quiet", `${ref}^{commit}`], { cwd: kitDir, encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() || null : null;
}

// The arguments after --record: <ID> pass|fail "<evidence>", and the flags --by <who> and --sha <commit>.
export function recordArgs(argv) {
  const flags = {};
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const m = argv[i].match(/^--(by|sha)(?:=(.*))?$/);
    if (!m) rest.push(argv[i]);
    else if (m[2] !== undefined) flags[m[1]] = m[2];
    else flags[m[1]] = argv[++i] ?? "";
  }
  const [id, result, evidence = ""] = rest;
  const opts = { result, evidence, by: flags.by || "agent" };
  if (flags.sha !== undefined) opts.sha = flags.sha;
  return { id, opts };
}

const script = fileURLToPath(import.meta.url);
const isMain = process.argv[1] && existsSync(process.argv[1]) && realpathSync(script) === realpathSync(process.argv[1]);
if (isMain && process.argv[2] === "--record") {
  // node kit/validate.mjs --record <ID> pass|fail "<evidence>" [--by <who>] [--sha <commit>]
  const { id, opts } = recordArgs(process.argv.slice(3));
  try {
    console.log(`${id}  ${recordVerified(dirname(script), id, opts)}`);
  } catch (e) {
    console.log(`ERROR ${e.message}`);
    process.exit(1);
  }
} else if (isMain) {
  const result = validate(dirname(script));
  report(result);
  process.exit(result.errors.length ? 1 : 0);
}
