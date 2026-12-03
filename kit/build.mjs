#!/usr/bin/env node
// Kitflow build. Inlines kit.css and icons.svg into every src/*.html, writes the self-contained
// pages next to this file (drawing each <pre class="model"> as a data model diagram), a markdown twin of each flow in stories/, and the storybook index.html; then validates.
// Usage: node kit/build.mjs        (exit 1 when validation finds errors)
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { frontmatter, hasOutsideLink, issueList, meta, parseFlow, proofCounts, readChecks, readHistory, readProof, readProofs, readTracker, report, text, validate } from "./validate.mjs";
import { briefOnly, briefSource, renderStorybook, storyIndex, storyNumber } from "./storybook.mjs";
import { drawModels, mermaid } from "./erd.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, "kit.css"), "utf8");
const icons = readFileSync(join(here, "icons.svg"), "utf8");
const logo = existsSync(join(here, "logo.svg")) ? readFileSync(join(here, "logo.svg"), "utf8") : "";

// Runs first thing in <head>, before anything paints: inside the storybook the page's own bar and the
// storybook's theme are settled before the first frame, so nothing jumps or flashes while the page loads.
const EMBED = `<script>/* kitflow-embed */(()=>{const P=new URLSearchParams(location.search),s=P.get('scheme');if(!P.has('sb'))return;const r=document.documentElement;r.classList.add('in-storybook');if(['light dark','light','dark'].includes(s))r.style.colorScheme=s})();</script>
<style>html.in-storybook .kit-bar{display:none}.kit-chips{display:none}html.in-storybook .kit-chips{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 18px}.kit-chips a{text-decoration:none}</style>`;

// Every page gets this runtime: the theme switch, jumping to a check, and the width toggle. Inside the storybook
// (opened as page.html?sb) the page hides its own bar, turns the bar's section links into chips, takes theme and
// width from the storybook, and hands search keys and links to other pages back to it.
const RUNTIME = `<script>/* kitflow-runtime */
(()=>{const P=new URLSearchParams(location.search),inSb=P.has('sb'),SCHEMES=['light dark','light','dark'];
const m=document.querySelector('meta[name="color-scheme"]')||document.head.appendChild(Object.assign(document.createElement('meta'),{name:'color-scheme',content:'light dark'}));
const k='kit-scheme',set=v=>{if(!SCHEMES.includes(v))return;m.content=v;document.documentElement.style.colorScheme=v;document.querySelectorAll('[data-scheme]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.scheme===v)))};
let first='light dark';try{first=localStorage.getItem(k)||first}catch{}
set(inSb&&SCHEMES.includes(P.get('scheme'))?P.get('scheme'):first);
document.querySelectorAll('[data-scheme]').forEach(b=>b.addEventListener('click',()=>{const v=b.dataset.scheme;try{v==='light dark'?localStorage.removeItem(k):localStorage.setItem(k,v)}catch{}set(v)}));
const jump=id=>{const el=[...document.querySelectorAll('[data-check]')].find(x=>x.dataset.check===id);if(!el)return;el.scrollIntoView({block:'center'});el.style.outline='2px solid var(--sel)';el.style.outlineOffset='2px';setTimeout(()=>{el.style.outline='';el.style.outlineOffset=''},2000)};
const fromHash=()=>{if(location.hash.startsWith('#check-'))jump(decodeURIComponent(location.hash.slice(7)))};
const width=v=>{document.querySelectorAll('.steps').forEach(s=>{s.dataset.width=v;s.style.setProperty('--frame-w',/^[0-9]+$/.test(v)?v+'px':'none')});document.querySelectorAll('[data-width-set]').forEach(x=>x.setAttribute('aria-pressed',String(x.dataset.widthSet===v)))};
addEventListener('message',e=>{const d=e.data||{};if(SCHEMES.includes(d.kitScheme))set(d.kitScheme);if(d.kitJump)jump(String(d.kitJump));if(d.kitWidth)width(String(d.kitWidth))});
addEventListener('hashchange',fromHash);fromHash();
document.querySelectorAll('[data-width-set]').forEach(b=>b.addEventListener('click',()=>width(b.dataset.widthSet)));
if(inSb){document.documentElement.classList.add('in-storybook');
const up=msg=>{try{parent.postMessage(msg,'*')}catch{}};
document.addEventListener('keydown',e=>{const t=e.target,typing=t&&t.closest?t.closest('input,textarea,select,[contenteditable]'):null;
if((e.key==='k'||e.key==='K')&&(e.metaKey||e.ctrlKey)){e.preventDefault();up({kitSearch:true})}
else if(!typing&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&e.key==='/'){e.preventDefault();up({kitSearch:true})}
else if(!typing&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&e.key==='['){e.preventDefault();up({kitFold:true})}});
document.addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('a[href]');if(!a)return;const h=(a.getAttribute('href')||'').match(/^((?:(?:flow|screen)-[\\w-]+|kit)\\.html)(#.*)?$/);if(h){e.preventDefault();up({kitOpen:h[1],kitHash:h[2]||''})}});}})();
</script>`;

function withRuntime(page) {
  return page.replace(/<\/body\s*>(?![\s\S]*<\/body\s*>)/i, (close) => `${RUNTIME}\n${close}`);
}

const tracker = readTracker(here);
const issueUrl = tracker?.url ?? null;
// With the tracker on, the only outside links a page may hold are its own issue links.
const ownIssueLink = issueUrl ? new RegExp(`^${issueUrl("\u0000").replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace("\u0000", "\\d+")}$`) : null;

// proof: off | show | require in kit.brief.md (missing means show). Under show and require each check chip on a
// page takes its proof state, and the markdown twin ticks a check only when it is proven.
const level = readProof(here);
const proof = level === "show" || level === "require" ? readProofs(here, { level }) : null;
const PROOF_CSS = `<style>/* kitflow-proof */[data-proof="proven"]{background:var(--okb);color:var(--ok);border-color:color-mix(in srgb,var(--ok) 30%,transparent)}[data-proof="failed"]{background:var(--badb);color:var(--bad);border-color:color-mix(in srgb,var(--bad) 30%,transparent)}[data-proof="unproven"]{background:var(--sunk)}</style>`;

if (process.argv.includes("--adopt-history")) adoptHistory();

const fail = [];
const built = [];
mkdirSync(join(here, "stories"), { recursive: true });
const names = storyNames();

for (const name of readdirSync(join(here, "src")).filter((n) => n.endsWith(".html")).sort()) {
  const raw = readFileSync(join(here, "src", name), "utf8");
  if (!raw.includes("/*KIT_CSS*/") || !raw.includes("<!--KIT_ICONS-->")) { fail.push(`src/${name}: missing markers, not built`); continue; }
  let page = drawModels(raw).page.replace("/*KIT_CSS*/", () => css).replace("<!--KIT_ICONS-->", () => icons).replaceAll("<!--KIT_LOGO-->", () => logo);
  if (!page.includes("kitflow-runtime")) page = withRuntime(page);
  if (!page.includes("kitflow-embed")) page = withChips(page.replace(/<head[^>]*>/i, (h) => `${h}\n${EMBED}`));
  if (meta(raw, "type") === "flow") page = withProof(withIssues(page, raw));
  page = withNames(page, names);
  if (hasOutsideLink(page, ownIssueLink)) { fail.push(`src/${name}: outside link, not built`); continue; }
  writeFileSync(join(here, name), page);
  built.push({ name, raw });
  if (meta(raw, "type") === "flow") writeFileSync(join(here, "stories", `${basename(name, ".html").replace(/^flow-/, "")}.md`), twin(raw, name));
  console.log(`built ${name} (${Math.round(Buffer.byteLength(page) / 1024)} KB)`);
}

// A story that is only a brief so far still belongs in the storybook: its page shows the brief, where the flow
// page will be once it is drawn. No markdown twin and no checks yet, so nothing here can fail the build.
const product = String(frontmatter(join(here, "kit.brief.md"))?.product ?? "").trim() || "Kit";
for (const slug of briefOnly(here)) {
  const name = `flow-${slug}.html`;
  const raw = briefSource(here, slug, { kitTitle: product });
  let page = raw.replace("/*KIT_CSS*/", () => css).replace("<!--KIT_ICONS-->", () => icons).replaceAll("<!--KIT_LOGO-->", () => logo);
  page = withNames(withIssues(withRuntime(page).replace(/<head[^>]*>/i, (h) => `${h}\n${EMBED}`), raw), names);
  if (hasOutsideLink(page, ownIssueLink)) { fail.push(`stories/${slug}.brief.md: outside link, not built`); continue; }
  writeFileSync(join(here, name), page);
  built.push({ name, raw });
  console.log(`built ${name} from the brief (${Math.round(Buffer.byteLength(page) / 1024)} KB)`);
}

markPastVersions();

writeFileSync(join(here, "index.html"), renderStorybook(storyIndex(here, built, { dates: gitDates() }), { css, icons, runtime: RUNTIME }));
console.log("built index.html");

const result = validate(here);
result.errors.unshift(...fail);
report(result);
process.exit(result.errors.length ? 1 : 0);

// Past versions live in kit/history/flow-<slug>.v<N>.html. Each one gets a bar saying it is not the current
// version, with a link to the one that is, so nobody builds from an old page.
function markPastVersions() {
  const dir = join(here, "history");
  if (!existsSync(dir)) return;
  for (const n of readdirSync(dir).filter((x) => /^flow-.+\.v\d+\.html$/.test(x))) {
    const page = readFileSync(join(dir, n), "utf8");
    if (page.includes("kit-past")) continue;
    const [, slug, v] = n.match(/^flow-(.+)\.v(\d+)\.html$/);
    const bar = `<div class="kit-bar kit-past"><span class="chip warn">past version</span><span class="sm">v${v} · ${meta(page, "status") ?? ""}</span><span class="grow"></span><a class="sm" href="../flow-${slug}.html">Open the current version</a></div>`;
    writeFileSync(join(dir, n), page.replace(/(<body[^>]*>)/i, `$1\n${bar}`));
  }
}

// Writes a ## History row into each brief for every copy in kit/history/ that has none: version, the date the copy
// was made (git, else the file's date), the status it had, the Why the next version gives for it, and its issues.
function adoptHistory() {
  const dir = join(here, "history");
  if (!existsSync(dir)) return;
  const bySlug = new Map();
  for (const n of readdirSync(dir)) {
    const m = n.match(/^flow-(.+)\.v(\d+)\.html$/);
    if (m) bySlug.set(m[1], [...(bySlug.get(m[1]) ?? []), Number(m[2])]);
  }
  for (const [slug, versions] of bySlug) {
    const briefFile = join(here, "stories", `${slug}.brief.md`);
    if (!existsSync(briefFile)) continue;
    const have = new Set(readHistory(here, slug).map((h) => h.version));
    const current = existsSync(join(here, "src", `flow-${slug}.html`)) ? parseFlow(readFileSync(join(here, "src", `flow-${slug}.html`), "utf8")) : null;
    const rows = versions.filter((v) => !have.has(v)).sort((a, b) => a - b).map((v) => {
      const file = join(dir, `flow-${slug}.v${v}.html`);
      const page = readFileSync(file, "utf8");
      const git = spawnSync("git", ["log", "-1", "--format=%cs", "--", file], { cwd: here, encoding: "utf8" });
      const date = (git.status === 0 && git.stdout.trim()) || statSync(file).mtime.toISOString().slice(0, 10);
      const why = current?.changed.slice(1).find((r) => new RegExp(`^v${v}\\b`, "i").test(r[0]))?.[2] ?? "";
      const cell = (x) => text(x).replaceAll("|", "/").slice(0, 160) || "—";
      return `| v${v} | ${date} | ${meta(page, "status") ?? "—"} | ${cell(why)} | ${issueList(meta(page, "issues")).join(", ") || "—"} |`;
    });
    if (!rows.length) continue;
    let brief = readFileSync(briefFile, "utf8");
    if (!/^## History/m.test(brief)) brief = `${brief.replace(/\s*$/, "")}\n\n## History\n\n| Version | Date | Status | Why it changed | Issues |\n|---|---|---|---|---|\n`;
    const head = brief.slice(0, brief.search(/^## History/m));
    const [hist, ...rest] = brief.slice(head.length).split(/(?=^## (?!History))/m);
    writeFileSync(briefFile, head + hist.replace(/\s*$/, "\n") + rows.join("\n") + "\n" + (rest.length ? "\n" + rest.join("") : ""));
    console.log(`adopted ${rows.length} past version(s) into stories/${slug}.brief.md`);
  }
}

// The bar's section links, drawn again as chips at the top of the page. They show only inside the storybook,
// where the bar is hidden; built into the page so they don't appear late and push the page down.
function withChips(page) {
  const nav = (page.match(/<div class="kit-bar[^"]*">[\s\S]*?<nav>([\s\S]*?)<\/nav>/i) || [])[1];
  const links = nav ? [...nav.matchAll(/<a\s+href="(#[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)] : [];
  if (!links.length) return page;
  const chips = `<nav class="kit-chips" aria-label="Sections">${links.map((m) => `<a class="chip line" href="${m[1]}">${m[2]}</a>`).join("")}</nav>`;
  return page.replace(/(<div class="page[^"]*">)/i, `$1\n  ${chips}`);
}

// Story titles by number, so a link the source writes as "Flow 7" (or "Flow 7, step 3") reads as the story's name.
function storyNames() {
  const out = new Map();
  for (const name of readdirSync(join(here, "src")).filter((n) => /^flow-.+\.html$/.test(n))) {
    const raw = readFileSync(join(here, "src", name), "utf8");
    if (meta(raw, "type") !== "flow") continue;
    const num = storyNumber(here, name.replace(/^flow-/, "").replace(/\.html$/, ""), raw);
    const title = parseFlow(raw).title.replace(/^Flow\s*·\s*/, "");
    if (num !== null && title) out.set(num, title);
  }
  for (const slug of briefOnly(here)) {
    const b = frontmatter(join(here, "stories", `${slug}.brief.md`)) ?? {};
    if (/^\d+$/.test(String(b.number ?? "")) && b.title && !out.has(Number(b.number))) out.set(Number(b.number), String(b.title));
  }
  return out;
}

function withNames(page, names) {
  const html = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return page.replace(/(<a\b[^>]*>)\s*Flow\s+(\d+)(\s*,\s*step\s+\d+)?\s*(<\/a>)/gi, (m, open, n, step, close) => (names.has(Number(n)) ? `${open}${html(names.get(Number(n)))}${step ?? ""}${close}` : m));
}

// Created and changed dates for each story, from git: created is the brief's first commit, changed the last commit
// to its brief or page. In a shallow clone only changed is read; created then comes from the brief's created: field.
// Without git, no dates, and the build carries on.
function gitDates() {
  const git = (...args) => {
    const r = spawnSync("git", args, { cwd: here, encoding: "utf8" });
    return r.status === 0 ? r.stdout.trim() : null;
  };
  const top = git("rev-parse", "--show-toplevel");
  if (top === null) return () => ({});
  const shallow = git("rev-parse", "--is-shallow-repository") === "true";
  return (slug) => {
    const brief = join("stories", `${slug}.brief.md`);
    const page = join("src", `flow-${slug}.html`);
    const changed = git("log", "-1", "--format=%cs", "--", brief, page) || null;
    const created = shallow ? null : (git("log", "--diff-filter=A", "--format=%cs", "--", brief) || git("log", "--diff-filter=A", "--format=%cs", "--", page) || "").split("\n").pop() || null;
    return { created, changed };
  };
}

// The flow's epic and issues as chips at the end of its header: links when the tracker is on, plain numbers when it isn't.
function withIssues(page, raw) {
  const epic = issueList(meta(raw, "epic"));
  const issues = issueList(meta(raw, "issues"));
  if (!epic.length && !issues.length) return page;
  const chip = (n, label) => (issueUrl ? `<a class="chip line" href="${issueUrl(n)}" target="_blank" rel="noopener">${label}</a>` : `<span class="chip line">${label}</span>`);
  const chips = [...epic.map((n) => chip(n, `epic ${/^\d+$/.test(n) ? "#" : ""}${n}`)), ...issues.map((n) => chip(n, `#${n}`))].join("");
  return page.replace(/(<div[^>]*class="[^"]*\bflow-head\b[^"]*"[^>]*>[\s\S]*?)(<\/div>)/i, (_, head, close) => `${head}<span class="row kit-issues">${chips}</span>${close}`);
}

// Each check chip on the page gets data-proof (proven, unproven, failed) and the colors that go with it.
function withProof(page) {
  if (!proof) return page;
  const marked = page.replace(/(<[a-z]+\b[^>]*\bdata-check="([^"]+)")/gi, (m, open, id) => {
    const state = proof.proofs.get(id)?.state;
    return ["proven", "unproven", "failed"].includes(state) ? `${open} data-proof="${state}" title="${state}${proof.proofs.get(id).why ? `: ${proof.proofs.get(id).why.replace(/"/g, "&quot;")}` : ""}"` : m;
  });
  return marked === page ? page : marked.replace(/<\/head>/i, `${PROOF_CSS}\n</head>`);
}

function twin(raw, name) {
  const f = parseFlow(raw);
  const checks = readChecks(here);
  const out = [
    `<!-- Generated by kit/build.mjs from src/${name}. Edit the HTML, then rebuild. -->`,
    `# ${f.title}`,
    "",
    `Status: ${f.status} · version ${f.version} · preset ${f.preset}`,
    ...issueLine(f),
    ...(proof ? ["", `Proof: ${proofCounts([...new Set(f.steps.flatMap((s) => s.checks.map((c) => c.id)))], proof.proofs).sentence}`] : []),
    "",
    "## Story",
    "",
    f.story,
  ];
  if (f.roles.length) out.push("", "## Roles", "", ...f.roles.map((r) => `- ${r}`));
  out.push("", "## Screens", "");
  if (f.steps[0]?.from) out.push(`Starts from: ${f.steps[0].from}`, "");
  for (const s of f.steps) {
    out.push(`${s.num}. ${s.title ? `**${s.title}.** ` : ""}${s.text}`);
    for (const c of s.checks) out.push(`   - [${(proof ? proof.proofs.get(c.id)?.state === "proven" : checks.get(c.id)?.status === "done") ? "x" : " "}] \`${c.id}\` ${checks.get(c.id)?.check ?? c.label}${proof && ["unproven", "failed"].includes(proof.proofs.get(c.id)?.state) ? ` (${proof.proofs.get(c.id).state})` : ""}`);
    for (const c of s.code) out.push("", fence(c, "   "), "");
  }
  for (const m of f.modules) {
    out.push("", `## ${m.title}`, "", ...m.points.map((p) => `- ${p}`));
    for (const src of m.models) out.push(mermaid(src));
    for (const t of m.tables) out.push("", table(t));
    for (const c of m.code) out.push("", fence(c, ""));
  }
  if (f.needs.length) out.push("", "## What this flow needs", "", table(f.needs));
  if (f.changed.length) out.push("", "## What changed", "", table(f.changed));
  const slug = basename(name, ".html").replace(/^flow-/, "");
  const history = readHistory(here, slug);
  if (history.length) out.push("", "## Past versions", "", table([["Version", "Date", "Status", "Why it changed", "Page"], ...history.map((h) => [`v${h.version}`, h.date, h.status, h.why, `history/flow-${slug}.v${h.version}.html`])]));
  if (f.decided.length) out.push("", "## Decided", "", ...f.decided.map((d) => `- ${d}`));
  if (f.open.length) out.push("", "## Open questions", "", ...f.open.map((q, i) => `${i + 1}. ${q}`));
  return out.join("\n") + "\n";
}

function issueLine(f) {
  const ref = (n) => (issueUrl ? `[#${n}](${issueUrl(n)})` : `#${n}`);
  const epic = issueList(f.epic);
  const issues = issueList(f.issues);
  const parts = [epic.length && `Epic: ${ref(epic[0])}`, issues.length && `Issues: ${issues.map(ref).join(", ")}`].filter(Boolean);
  return parts.length ? ["", parts.join(" · ")] : [];
}

function fence(code, indent) {
  return [`${indent}\`\`\``, ...code.split("\n").map((l) => indent + l), `${indent}\`\`\``].join("\n");
}

function table(rows) {
  const [head, ...body] = rows;
  const esc = (c) => c.replaceAll("|", "\\|");
  return [`| ${head.map(esc).join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`, ...body.map((r) => `| ${r.map(esc).join(" | ")} |`)].join("\n");
}
