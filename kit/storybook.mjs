// Kitflow storybook. Turns the built pages and the registries into kit/index.html: one calm shell with one bar
// and one theme switch, a sidebar that folds to a rail, one search over stories, checks and decisions, a home
// with numbers, filters and folding epics, and checks and decisions grouped by the story they belong to.
// Imported by build.mjs; copied from the plugin, don't edit.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { frontmatter, issueList, meta, parseFlow, problemText, proofCounts, readBrief, readDecisions, readEpics, readHistory, readProof, readProofs, readTracker, registryProblems, storyGate, text } from "./validate.mjs";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

// The Kitflow release these assets ship with, shown at the far right of the storybook's top bar (at the foot of the
// drawer on a phone) so an owner can tell which Kitflow a project's kit/ was built with. Bump it with the plugin manifests; a test holds them equal.
export const KITFLOW_VERSION = "0.12.0";

// The Kitflow mark (brand/icon-minimal.svg, trimmed to its shapes), inlined so the storybook stays one offline file.
// It is the browser tab's icon and sits before the version tag; the title stays the product's own.
const KITFLOW_MARK = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="t" x1="8%" y1="6%" x2="94%" y2="96%"><stop offset="0" stop-color="#191B24"/><stop offset="1" stop-color="#0D0E12"/></linearGradient><linearGradient id="p" x2="0" y2="1"><stop offset="0" stop-color="#B8A6FF"/><stop offset="1" stop-color="#6D69EF"/></linearGradient><linearGradient id="l" x1="12%" y1="8%" x2="90%" y2="95%"><stop offset="0" stop-color="#5A57D6"/><stop offset=".52" stop-color="#6D69EF"/><stop offset="1" stop-color="#FFB38A"/></linearGradient><linearGradient id="u" x1="90%" y1="5%" x2="10%" y2="95%"><stop offset="0" stop-color="#C8BAFF"/><stop offset=".48" stop-color="#9B92FF"/><stop offset="1" stop-color="#6D69EF"/></linearGradient></defs><rect x="12" y="12" width="488" height="488" rx="122" fill="url(#t)" stroke="#282934" stroke-width="2"/><rect x="112" y="108" width="72" height="296" rx="24" fill="url(#p)"/><path d="M232 235C258 226 288 236 306 256L394 372A20 20 0 0 1 378 404L342 404A28 28 0 0 1 320 393L226 269A22 22 0 0 1 226 243Z" fill="url(#l)"/><path d="M320 119A28 28 0 0 1 342 108L378 108A20 20 0 0 1 394 140L306 256C278 282 244 286 226 269A22 22 0 0 1 226 243Z" fill="url(#u)"/></svg>`)}`;
const kitflowTag = (id) => `<span${id ? ` id="${id}"` : ""} class="sb-kitflow" title="Built with Kitflow ${KITFLOW_VERSION}"><img src="${KITFLOW_MARK}" alt="" width="14" height="14">Kitflow ${KITFLOW_VERSION}</span>`;

// dates(slug) gives { created, changed } as YYYY-MM-DD; build.mjs reads them from git. The brief's created: wins.
// proof is the kit's proof setting; under off, checks keep their plain status and nothing about proof is shown.
export function storyIndex(kitDir, built, { dates = () => ({}), facts } = {}) {
  const kitPage = built.find((p) => p.name === "kit.html");
  const kit = kitPage
    ? { title: text((kitPage.raw.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1]).replace(/\s*·\s*v[\d.]+$/, "") || "Kit", version: meta(kitPage.raw, "version") ?? "" }
    : null;
  const screens = built
    .filter(({ raw }) => meta(raw, "type") === "screen")
    .map(({ name, raw }) => {
      const slug = name.replace(/^screen-|\.html$/g, "");
      const title = text(raw.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1]) || text(raw.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]);
      return { file: name, route: `screen-${slug}`, title: title || slug };
    });

  const level = readProof(kitDir);
  const proofOn = level === "show" || level === "require";
  const proofOpts = { level: proofOn ? level : "off" };
  if (facts) proofOpts.facts = facts;
  const { checks: checkRows, proofs, facts: gitInfo } = readProofs(kitDir, proofOpts);
  const tracker = readTracker(kitDir);
  const issueUrl = tracker?.url ?? null;
  const epics = readEpics(kitDir);
  const stories = built
    .filter((p) => ["flow", "brief"].includes(meta(p.raw, "type")))
    .map(({ name, raw }) => {
      const isBrief = meta(raw, "type") === "brief";
      const f = parseFlow(raw);
      const slug = name.replace(/^flow-/, "").replace(/\.html$/, "");
      const steps = f.steps.map((s) => ({ num: s.num, title: s.title, checks: [...new Set(s.checks.map((c) => c.id))] }));
      const ids = [...new Set(steps.flatMap((s) => s.checks))];
      const brief = readBrief(kitDir, slug) ?? {};
      const git = dates(slug) ?? {};
      const epic = issueList(f.epic)[0] ?? null;
      const story = {
        slug,
        file: name,
        num: storyNumber(kitDir, slug, raw),
        title: f.title.replace(/^Flow\s*·\s*/, ""),
        short: String(brief.short ?? "").trim(),
        status: f.status ?? "",
        version: f.version ?? "",
        preset: f.preset ?? "",
        platform: String(brief.platform ?? "").trim(),
        epic,
        epicTitle: epic && epics.has(epic) ? epics.get(epic).title : null,
        epicUrl: epic && issueUrl && /^\d+$/.test(epic) ? issueUrl(epic) : null,
        issues: issueList(f.issues),
        depends: issueList(brief.depends_on),
        created: DAY.test(String(brief.created ?? "")) ? String(brief.created) : DAY.test(git.created ?? "") ? git.created : null,
        changed: DAY.test(git.changed ?? "") ? git.changed : null,
        widths: [...new Set([...raw.matchAll(/data-width-set="([^"]+)"/g)].map((m) => m[1]))],
        screens: steps.length,
        checkCount: ids.length,
        checksDone: ids.filter((id) => checkRows.get(id)?.status === "done").length,
        open: f.open.filter((q) => !/^approve|^approved\.?$/i.test(q)).length,
        prs: issueList(brief.prs),
        history: readHistory(kitDir, slug).map((h) => ({ version: h.version, status: h.status, why: h.why, file: `history/flow-${slug}.v${h.version}.html` })),
        steps,
        brief: isBrief,
      };
      if (isBrief) {
        story.planned = { screens: Number(meta(raw, "screens")) || 0, checks: Number(meta(raw, "checks")) || 0 };
        story.open = Number(meta(raw, "open")) || 0;
      }
      if (proofOn && !isBrief) Object.assign(story, storyProof({ slug, status: f.status, prs: issueList(brief.prs), ids, checks: checkRows, proofs, facts: gitInfo }));
      return story;
    })
    .sort((a, b) => (a.num ?? Infinity) - (b.num ?? Infinity) || a.file.localeCompare(b.file));

  const byFile = new Map(stories.map((s) => [s.file, s]));
  const checks = [...checkRows].map(([id, row]) => {
    const owner = byFile.get(`${row.flow}.html`) ?? null;
    const cites = (s) => s.steps.find((st) => st.checks.includes(id)) ?? null;
    const story = owner && cites(owner) ? owner : stories.find(cites) ?? owner;
    const step = story ? cites(story) : null;
    const p = proofs.get(id);
    const proof = proofOn ? { state: p.state, why: p.why, note: p.note, evidence: p.evidence.map((e) => ({ label: e.label, kind: e.kind, ok: e.ok, why: e.why ?? "" })), verified: p.verified } : null;
    return { id, check: row.check, status: row.status, state: proofOn ? p.state : row.status, proof, flow: row.flow, file: story?.file ?? null, num: story?.num ?? null, step: step?.num ?? null, stepTitle: step?.title ?? null };
  });

  const decisions = readDecisions(kitDir).map((d) => ({ ...d, ...splitDecision(d.decision), by: supersededBy(d), file: byFile.has(`${d.from}.html`) ? `${d.from}.html` : null }));

  // Chapters follow stories/epics.md; a story whose epic isn't there, or that has none, is "Not yet placed".
  const chapters = [...epics].map(([id, e]) => ({ id, title: e.title, purpose: e.purpose, url: issueUrl && /^\d+$/.test(id) ? issueUrl(id) : null, stories: stories.filter((s) => s.epic === id).map((s) => s.file) }));
  const unplaced = stories.filter((s) => !s.epic || !epics.has(s.epic)).map((s) => s.file);
  for (const s of stories) s.issueLinks = s.issues.map((n) => ({ n, url: issueUrl ? issueUrl(n) : null }));

  return { kit, stories, screens, checks, decisions, chapters, unplaced, problems: registryProblems(kitDir), proof: proofOn ? level : "off" };
}

// A story's proof: its counts and one sentence, and whether it is built but not proven.
function storyProof({ slug, status, prs, ids, checks, proofs, facts }) {
  const counts = proofCounts(ids, proofs);
  const gate = storyGate({ slug, status, prs, ids, checks, proofs, facts });
  return { proof: counts, builtNotProven: gate.notProven, mergedPrs: gate.merged };
}

// A decision leads with its headline, its first sentence (or the part before ";"); the rest is the reasoning.
export function splitDecision(decision) {
  const clean = String(decision).replace(/\s*[,;]?\s*[([]?\s*\bsuperseded by D-\d+\b\s*[)\]]?/gi, "").trim();
  // A sentence ends at ". ", "! " or "? " before a capital, or at "; ". Never at ":", which is often a field name.
  const m = clean.match(/^((?:\S+\s+){2,}?\S*?(?:[.!?](?=\s+[A-Z"“])|;))\s+(\S[\s\S]*)$/);
  if (!m) return { headline: clean.replace(/\.$/, ""), why: "" };
  return { headline: m[1].replace(/[.;]$/, ""), why: m[2] };
}

// "superseded by D-n" anywhere in the row marks a decision as replaced.
const supersededBy = (d) => (`${d.decision} ${d.date} ${d.from}`.match(/\bsuperseded by (D-\d+)\b/i) || [])[1] ?? null;

const TONE = { approved: "ok", "in development": "acc", shipped: "ok", "for approval": "warn", changed: "warn", reopened: "warn", partly: "warn", done: "ok" };
const STRIP = { approved: "ok", shipped: "ok", "in development": "acc", "for approval": "warn", changed: "warn", reopened: "warn" };
const NEEDS_YOU = ["for approval", "changed", "reopened"];
const WHY = { "for approval": "waits for your approval", changed: "changed, waits for your approval", reopened: "reopened, waits for your approval" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const CHECK_ORDER = ["not started", "partly", "done"];
const PROOF_ORDER = ["proven", "unproven", "failed", "partly", "not started"];

const SHELL_CSS = `
html:has(body.sb), body.sb { height: 100%; }
body.sb { overflow: hidden; margin: 0; }
[hidden] { display: none !important; }
.sb a { text-decoration: none; }
.sb-app { display: grid; grid-template-columns: 248px minmax(0, 1fr); height: 100vh; height: 100dvh; }
body.sb-folded .sb-app { grid-template-columns: 56px minmax(0, 1fr); }
/* The sidebar and its rail share one column that slides between 248px and 56px; one fades out as the other fades in. */
.sb-navcol { position: relative; min-width: 0; overflow: hidden; background: var(--sunk); border-right: 1px solid var(--line); }
.sb-side, .sb-rail { position: absolute; inset: 0 auto 0 0; overflow-y: auto; overflow-x: hidden; }
.sb-side { width: 248px; display: flex; flex-direction: column; gap: 1px; padding: 10px 8px; }
.sb-rail { width: 56px; display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 10px 0; opacity: 0; visibility: hidden; }
body.sb-folded .sb-side { opacity: 0; visibility: hidden; }
body.sb-folded .sb-rail { opacity: 1; visibility: visible; }
body.sb-anim .sb-app { transition: grid-template-columns .22s cubic-bezier(.2, .8, .2, 1); }
body.sb-anim .sb-side, body.sb-anim .sb-rail { transition: opacity .16s ease, visibility 0s linear .16s; }
body.sb-anim.sb-folded .sb-rail, body.sb-anim:not(.sb-folded) .sb-side { transition: opacity .16s ease .06s, visibility 0s; }
@media (prefers-reduced-motion: reduce) { body.sb-anim .sb-app, body.sb-anim .sb-side, body.sb-anim .sb-rail { transition: none; } }
.sb-find { display: flex; align-items: center; gap: 8px; flex: none; height: var(--h-control); padding: 0 8px 0 10px; margin-bottom: 8px; border: 1px solid var(--line); border-radius: var(--r); background: var(--panel); color: var(--faint); font: inherit; font-size: var(--fs-sm); text-align: left; cursor: pointer; }
.sb-find .kbd { margin-left: auto; }
.sb-srow { position: relative; display: flex; align-items: center; gap: 8px; flex: none; min-height: 30px; padding: 4px 8px 4px 12px; border-radius: var(--r-sm); color: var(--ink2); font-size: var(--fs-sm); white-space: nowrap; min-width: 0; }
.sb-srow::before { content: ""; position: absolute; left: 2px; top: 7px; bottom: 7px; width: 3px; border-radius: 2px; background: var(--line2); }
.sb-srow.link { padding-left: 8px; }
.sb-srow.link::before { content: none; }
.sb-srow > .t { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.sb-srow > .n { font-family: var(--mono); font-size: var(--fs-xs); color: var(--faint); }
.sb-srow:hover { background: var(--panel); color: var(--ink); }
.sb-srow.on { background: var(--selb); color: var(--sel); font-weight: 500; }
.sb-srow.s-ok::before { background: var(--ok); }
.sb-srow.s-warn::before { background: var(--warn); }
.sb-srow.s-acc::before { background: var(--acc); }
.sb-srow.s-bad::before { background: var(--bad); }
.sb-side-head { display: flex; align-items: center; gap: 6px; flex: none; width: 100%; padding: 12px 8px 4px; border: 0; background: none; font: inherit; font-size: var(--fs-xs); font-weight: 500; color: var(--mute); text-align: left; cursor: pointer; }
.sb-side-head .t { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sb-side-head .n { margin-left: auto; font-family: var(--mono); color: var(--faint); }
.sb-sgroup-body { display: flex; flex-direction: column; gap: 1px; }
.sb-sgroup.shut > .sb-sgroup-body { display: none; }
.sb-side-head .i, .sb-fh .sb-chev, #sb-fold .i { transition: transform .15s ease; }
.shut > .sb-side-head .i, .shut > .sb-fh .sb-chev { transform: rotate(-90deg); }
.sb-side-foot { display: flex; flex-wrap: wrap; gap: 4px 10px; flex: none; margin-top: auto; padding: 10px 8px 2px; border-top: 1px solid var(--line); font-size: var(--fs-xs); color: var(--mute); }
.sb-side-foot span { display: inline-flex; align-items: center; gap: 5px; }
.sb-side-foot .sb-kitflow { display: none; flex-basis: 100%; }
.sb-none { padding: 4px 8px; font-size: var(--fs-xs); color: var(--faint); }
.sb-rail-btn { display: grid; place-items: center; flex: none; width: 40px; height: 32px; border: 0; border-radius: var(--r-sm); background: none; color: var(--mute); cursor: pointer; }
.sb-rail-btn:hover { background: var(--panel); color: var(--ink); }
.sb-rail-btn.on { background: var(--selb); color: var(--sel); }
.sb-rail-dots { display: grid; justify-items: center; gap: 2px; width: 100%; margin-top: 6px; padding-top: 8px; border-top: 1px solid var(--line); }
.sb-rail-dots a { display: grid; place-items: center; width: 40px; height: 20px; border-radius: var(--r-sm); }
.sb-rail-dots a:hover { background: var(--panel); }
.sb-rail-dots a.on { background: var(--selb); }
.sb-rail .dot { width: 8px; height: 8px; background: var(--line2); }
.sb-rail .dot.ok { background: var(--ok); } .sb-rail .dot.warn { background: var(--warn); } .sb-rail .dot.acc { background: var(--acc); }
.sb-strip { display: inline-block; flex: none; width: 3px; height: 12px; border-radius: 2px; background: var(--line2); }
.sb-strip.ok { background: var(--ok); } .sb-strip.warn { background: var(--warn); } .sb-strip.acc { background: var(--acc); } .sb-strip.bad { background: var(--bad); }

.sb-main { display: flex; flex-direction: column; min-width: 0; min-height: 0; overflow: hidden; }
.sb-top { display: flex; align-items: center; gap: 10px; flex: none; min-width: 0; padding: 9px 16px; border-bottom: 1px solid var(--line); background: var(--panel); }
.sb-top h3 { margin: 0; font-size: 14.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.sb-top .seg, .sb-top #sb-pager { flex: none; }
body.sb-folded #sb-fold .i { transform: rotate(180deg); }
.sb-crumb { color: var(--mute); font-size: var(--fs-sm); white-space: nowrap; }
.sb-state { display: inline-flex; align-items: center; gap: 6px; font-size: var(--fs-xs); color: var(--mute); white-space: nowrap; }
#sb-meta { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
#sb-menu { display: none; }
#sb-pager .dis { opacity: .35; pointer-events: none; }
.sb-facts { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 14px; flex: none; padding: 7px 18px; border-bottom: 1px solid var(--line); font-size: var(--fs-xs); color: var(--mute); }
.sb-facts a { color: var(--acc); }
.sb-body { flex: 1; min-height: 0; overflow: auto; padding: 18px 20px 40px; }
.sb-body.framed { padding: 0; overflow: hidden; }
.sb-body > section { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; align-content: start; max-width: 1180px; }
.sb-kitflow { display: inline-flex; align-items: center; gap: 5px; flex: none; font-family: var(--mono); font-size: var(--fs-xs); color: var(--faint); white-space: nowrap; }
.sb-top button.ib { border: 0; background: none; padding: 0; font: inherit; }
.sb-top button.ib:hover { background: var(--sunk); }
.sb-body.framed > [data-view="page"] { display: block; height: 100%; max-width: none; }
#sb-frame { display: block; width: 100%; height: 100%; border: 0; background: var(--bg); }
.sb-scrim { display: none; }

.sb-kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.sb-kpi { display: grid; gap: 2px; min-width: 0; padding: 10px 14px; background: var(--panel); border: 1px solid var(--line); border-radius: var(--r-lg); }
.sb-kpi .k { font-size: var(--fs-xs); color: var(--mute); }
.sb-kpi .v { font-size: 22px; font-weight: 600; letter-spacing: -.02em; font-variant-numeric: tabular-nums; }
.sb-kpi .v small { font-size: var(--fs-sm); font-weight: 400; letter-spacing: 0; color: var(--mute); }
.sb-kpi.warn .v { color: var(--warn); }
.sb-box { background: var(--panel); border: 1px solid var(--line); border-radius: var(--r-lg); overflow: hidden; }
.sb-box-h { display: flex; align-items: center; gap: 8px; padding: 8px 14px; font-size: var(--fs-xs); color: var(--mute); }
.sb-box-h b { color: var(--ink); font-size: var(--fs-sm); }
.sb-need { display: flex; align-items: center; gap: 10px; min-width: 0; padding: 9px 14px; border-top: 1px solid var(--line); color: var(--ink2); }
.sb-need:hover { background: var(--sunk); }
.sb-need .sb-strip { height: 16px; }
.sb-nm { font-weight: 500; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.sb-why { font-size: var(--fs-xs); color: var(--mute); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.sb-need > .sb-nm { flex-shrink: 0; max-width: 60%; }
.sb-need .btn { flex: none; margin-left: auto; height: 26px; }
.sb-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.sb-fchip { display: inline-flex; align-items: center; gap: 5px; height: 26px; padding: 0 9px; border-radius: 99px; border: 1px solid var(--line2); background: none; color: var(--ink2); font: inherit; font-size: var(--fs-xs); font-weight: 500; white-space: nowrap; cursor: pointer; }
.sb-fchip:hover { background: var(--panel); }
.sb-fchip.on { background: var(--selb); border-color: color-mix(in srgb, var(--sel) 35%, transparent); color: var(--sel); }
.sb-fchip .n { font-family: var(--mono); color: var(--faint); }
.sb-bar .lbl { font-size: var(--fs-xs); color: var(--mute); margin-left: auto; }
.sb-bar .seg button { font-size: var(--fs-xs); }
.sb-bar .input { width: 240px; max-width: 100%; height: 28px; margin-left: auto; }
.sb-bar .input input { flex: 1; min-width: 0; border: 0; background: none; outline: none; font: inherit; color: inherit; padding: 0; }
.sb-fold { background: var(--panel); border: 1px solid var(--line); border-radius: var(--r-lg); overflow: hidden; }
.sb-fh { display: flex; align-items: center; gap: 8px; min-width: 0; padding: 9px 14px; background: var(--sunk); font-weight: 600; cursor: pointer; user-select: none; }
.sb-fh > b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.sb-fh .sb-chev { color: var(--mute); flex: none; }
.sb-fh a { color: var(--mute); font-family: var(--mono); font-size: var(--fs-xs); font-weight: 400; }
.sb-fh .sb-meta { margin-left: auto; font-weight: 400; font-size: var(--fs-xs); color: var(--mute); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.sb-fold.shut > .sb-fh { background: var(--panel); }
.sb-fold.shut > :not(.sb-fh) { display: none; }
.sb-fold-body > p { margin: 0; padding: 10px 14px; border-top: 1px solid var(--line); font-size: var(--fs-xs); color: var(--mute); }
.sb-sline { display: grid; grid-template-columns: 3px minmax(0, 1fr) auto; gap: 12px; align-items: center; padding: 9px 14px; border-top: 1px solid var(--line); color: var(--ink2); }
.sb-sline:hover { background: var(--sunk); }
.sb-sline > .sb-strip { height: 100%; min-height: 30px; }
.sb-sl { display: grid; gap: 2px; min-width: 0; }
.sb-fx { display: flex; flex-wrap: wrap; gap: 2px 10px; font-size: var(--fs-xs); color: var(--mute); }
.sb-dt { display: grid; text-align: right; font-size: var(--fs-xs); color: var(--mute); white-space: nowrap; font-variant-numeric: tabular-nums; }
.sb-reg { width: 100%; border-collapse: collapse; font-size: var(--fs-sm); background: var(--panel); }
.sb-reg th { padding: 8px 12px; border-bottom: 1px solid var(--line); text-align: left; font-weight: 500; font-size: var(--fs-xs); color: var(--mute); white-space: nowrap; }
.sb-reg td { padding: 9px 12px; border-bottom: 1px solid var(--line); color: var(--ink2); vertical-align: top; }
.sb-reg tr:last-child td { border-bottom: 0; }
.sb-reg .fit { width: 1%; white-space: nowrap; }
.sb-reg .id { font-family: var(--mono); font-size: var(--fs-xs); color: var(--mute); padding-top: 11px; }
.sb-reg .where a, .sb-reg .where span { display: inline-block; max-width: 260px; overflow: hidden; text-overflow: ellipsis; vertical-align: top; }
.sb-reg .where a { color: var(--acc); }
.sb-warnbox { display: flex; gap: 10px; padding: 10px 14px; border-radius: var(--r-lg); background: var(--warnb); color: var(--ink2); font-size: var(--fs-sm); }
.sb-warnbox .i { color: var(--warn); flex: none; margin-top: 2px; }
.sb-warnbox b { color: var(--ink); }
.sb-warnbox p { margin: 2px 0 0; font-size: var(--fs-xs); }
.sb-dec { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 3px 12px; padding: 10px 14px; border-top: 1px solid var(--line); }
.sb-dec .id { font-family: var(--mono); font-size: var(--fs-xs); color: var(--faint); padding-top: 2px; }
.sb-dec .hl { font-weight: 600; color: var(--ink); }
.sb-dec .why, .sb-dec .by { grid-column: 2; font-size: var(--fs-sm); color: var(--ink2); }
.sb-dec .by { font-size: var(--fs-xs); color: var(--mute); }
.sb-dec .dt { font-size: var(--fs-xs); color: var(--mute); white-space: nowrap; font-variant-numeric: tabular-nums; }
.sb-dec.old .hl { color: var(--mute); text-decoration: line-through; text-decoration-color: var(--line2); }
.sb-flash { outline: 2px solid var(--sel); outline-offset: -2px; }
.sb-proof { display: inline-flex; align-items: center; gap: 4px; height: 22px; padding: 0 8px; border-radius: 6px; border: 1px solid var(--line); background: var(--sunk); color: var(--ink2); font: inherit; font-size: var(--fs-xs); font-weight: 500; white-space: nowrap; cursor: pointer; }
.sb-proof.proven { background: var(--okb); color: var(--ok); border-color: color-mix(in srgb, var(--ok) 28%, transparent); }
.sb-proof.failed { background: var(--badb); color: var(--bad); border-color: color-mix(in srgb, var(--bad) 28%, transparent); }
.sb-proof[aria-expanded="true"] { box-shadow: 0 0 0 2px var(--selb); }
.sb-ev { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; margin-top: 6px; font-size: var(--fs-xs); color: var(--mute); }
.sb-ev[hidden] { display: none; }
.sb-evid { display: inline-flex; align-items: center; gap: 4px; font-family: var(--mono); color: var(--acc); }
.sb-evid.no { color: var(--faint); text-decoration: line-through; }
.sb-evwhy { flex-basis: 100%; color: var(--ink2); }
.sb-pf { display: inline-flex; align-items: center; gap: 8px; }
.sb-vbar { display: inline-flex; width: 72px; height: 6px; border-radius: 99px; overflow: hidden; background: var(--sunk); border: 1px solid var(--line); }
.sb-vbar > i { display: block; height: 100%; background: var(--ok); }
.sb-roll > summary { list-style: none; cursor: pointer; }
.sb-roll > summary::-webkit-details-marker { display: none; }
.sb-rollchev { flex: none; margin-left: auto; color: var(--mute); transition: transform .15s ease; }
.sb-roll[open] > summary .sb-rollchev { transform: rotate(180deg); }
.sb-roll > .sb-need { padding-left: 28px; }

.sb-pal-wrap { position: fixed; inset: 0; z-index: 50; display: flex; justify-content: center; align-items: flex-start; padding: 12vh 16px 16px; background: color-mix(in srgb, var(--ink) 28%, transparent); }
.sb-pal { width: min(560px, 100%); max-height: 100%; display: flex; flex-direction: column; background: var(--panel); border: 1px solid var(--line2); border-radius: var(--r-lg); box-shadow: var(--sh); overflow: hidden; }
.sb-q { display: flex; align-items: center; gap: 10px; flex: none; padding: 12px 14px; border-bottom: 1px solid var(--line); font-size: 15px; color: var(--mute); }
.sb-q input { flex: 1; min-width: 0; border: 0; background: none; outline: none; font: inherit; color: var(--ink); padding: 0; }
.sb-hits { overflow: auto; min-height: 0; }
.sb-grp { padding: 8px 8px 4px; }
.sb-grp > .h { padding: 2px 8px 4px; font-size: var(--fs-xs); color: var(--mute); }
.sb-hit { display: flex; align-items: center; gap: 10px; min-width: 0; padding: 7px 8px; border-radius: var(--r-sm); color: var(--ink2); font-size: var(--fs-sm); cursor: pointer; }
.sb-hit .t { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sb-hit .id { flex: none; font-family: var(--mono); font-size: var(--fs-xs); color: var(--faint); }
.sb-hit .w { flex: none; max-width: 40%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--mute); }
.sb-hit.hi { background: var(--selb); color: var(--ink); }
.sb-hit mark { background: none; color: var(--acc); font-weight: 600; }
.sb-hits .sb-none { padding: 14px 16px; }
.sb-ft { display: flex; gap: 14px; flex: none; padding: 8px 14px; border-top: 1px solid var(--line); background: var(--sunk); font-size: var(--fs-xs); color: var(--mute); }

@media (max-width: 720px) {
  .sb-app, body.sb-folded .sb-app { grid-template-columns: minmax(0, 1fr); }
  .sb-navcol { display: contents; }
  .sb-side, body.sb-folded .sb-side { display: none; position: fixed; inset: 0 auto 0 0; width: min(300px, 86vw); z-index: 40; box-shadow: var(--sh); background: var(--sunk); opacity: 1; visibility: visible; }
  body.sb-nav .sb-side { display: flex; }
  body.sb-nav .sb-scrim { display: block; position: fixed; inset: 0; z-index: 39; background: color-mix(in srgb, var(--ink) 22%, transparent); }
  .sb-rail, body.sb-folded .sb-rail { display: none; }
  #sb-menu { display: inline-grid; }
  #sb-fold, #sb-width, .sb-crumb, #sb-meta, #sb-pos, #sb-kitflow { display: none; }
  .sb-side-foot .sb-kitflow { display: flex; }
  .sb-srow, .sb-side-head { min-height: 44px; }
  .sb-top { flex-wrap: wrap; gap: 6px 8px; padding: 8px 12px; }
  .sb-top h3 { flex: 1; }
  .sb-facts { padding: 7px 14px; }
  .sb-body { padding: 14px 12px 32px; }
  .sb-kpis { grid-template-columns: 1fr 1fr; }
  .sb-need .sb-why, .sb-purpose { display: none; }
  .sb-need > .sb-nm { flex-shrink: 1; max-width: none; }
  .sb-sline { grid-template-columns: 3px minmax(0, 1fr); }
  .sb-sline > .sb-dt { grid-column: 2; display: flex; gap: 10px; text-align: left; }
  .sb-bar .lbl, .sb-bar .input { margin-left: 0; }
  .sb-bar .input { width: 100%; }
  .sb-reg thead { display: none; }
  .sb-reg, .sb-reg tbody { display: block; }
  .sb-reg tr { display: grid; grid-template-columns: auto auto minmax(0, 1fr); align-items: center; gap: 4px 8px; padding: 10px 14px; border-bottom: 1px solid var(--line); }
  .sb-reg tr:last-child { border-bottom: 0; }
  .sb-reg td { display: block; padding: 0; border: 0; }
  .sb-reg .fit { width: auto; }
  .sb-reg td.id { grid-area: 1 / 1; padding: 0; }
  .sb-reg td.st { grid-area: 1 / 2; }
  .sb-reg td.where { grid-area: 1 / 3; text-align: right; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); }
  .sb-reg .where a, .sb-reg .where span { max-width: 100%; }
  .sb-reg td.txt { grid-area: 2 / 1 / 3 / 4; }
  .sb-dec { grid-template-columns: auto minmax(0, 1fr); }
  .sb-dec .dt { grid-column: 2; }
  .sb-pal-wrap { padding: 8px; }
}
`;

const CLIENT = `(()=>{
const D=JSON.parse(document.getElementById('sb-data').textContent);
const $=id=>document.getElementById(id);
const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
const load=(k,d)=>{try{const v=localStorage.getItem(k);return v==null?d:JSON.parse(v)}catch{return d}};
const save=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch{}};
const frame=$('sb-frame'),body=document.querySelector('.sb-body'),menu=$('sb-menu'),pal=$('sb-pal'),q=$('sb-q'),hits=$('sb-hits');
const views=[...document.querySelectorAll('[data-view]')],navs=[...document.querySelectorAll('[data-route]')];
const strip=t=>'<span class="sb-strip '+esc(t||'')+'"></span>';
const nameOf=s=>s.short||s.title;
const SCHEMES=['light dark','light','dark'];
let scheme='light dark',cur='',jump=null,decJump=null,width=null,lastFocus=null;
try{scheme=localStorage.getItem('kit-scheme')||'light dark'}catch{}
const toFrame=m=>{try{frame.contentWindow.postMessage(m,'*')}catch{}};
frame.addEventListener('load',()=>{toFrame({kitScheme:scheme});if(width)toFrame({kitWidth:width})});
document.querySelectorAll('.sb-top [data-scheme]').forEach(b=>b.addEventListener('click',()=>{if(SCHEMES.includes(b.dataset.scheme)){scheme=b.dataset.scheme;toFrame({kitScheme:scheme})}}));

// The sidebar folds to a rail, remembered.
const foldBtn=$('sb-fold');
function fold(on){document.body.classList.toggle('sb-folded',on);save('kit-sb-folded',on);foldBtn.setAttribute('aria-pressed',String(on));foldBtn.title=on?'Unfold the sidebar ( [ )':'Fold the sidebar ( [ )'}
fold(load('kit-sb-folded',false)===true);
requestAnimationFrame(()=>requestAnimationFrame(()=>document.body.classList.add('sb-anim')));
foldBtn.addEventListener('click',()=>fold(!document.body.classList.contains('sb-folded')));

// Groups fold (sidebar epics, home epics, checks and decisions by story), remembered.
const shut=new Set(load('kit-sb-shut',[]));
function applyFold(el){const s=shut.has(el.dataset.fold);el.classList.toggle('shut',s);const h=el.querySelector('[data-fold-head]');if(h)h.setAttribute('aria-expanded',String(!s))}
document.querySelectorAll('[data-fold]').forEach(applyFold);
function toggleGroup(el){const k=el.dataset.fold;if(shut.has(k))shut.delete(k);else shut.add(k);save('kit-sb-shut',[...shut]);applyFold(el)}

// Home: filter chips narrow the list; sort by changed, created or number.
const F=load('kit-sb-filter',{});
const DIMS=['status','epic','preset','platform'];
const numOf=el=>el.dataset.num===''?1e9:Number(el.dataset.num);
const cmp=(a,b,k)=>k==='number'?numOf(a)-numOf(b):String(b.dataset[k]||'').localeCompare(String(a.dataset[k]||''))||numOf(a)-numOf(b);
function filterHome(){
  document.querySelectorAll('[data-f]').forEach(c=>{const on=(F[c.dataset.f]||[]).includes(c.dataset.v);c.classList.toggle('on',on);c.setAttribute('aria-pressed',String(on))});
  const any=DIMS.some(k=>(F[k]||[]).length);
  document.querySelectorAll('.sb-sline').forEach(l=>{l.hidden=!DIMS.every(k=>{const w=F[k]||[];return !w.length||w.includes(l.dataset[k]||'')})});
  const key=F.sort||D.sort;
  document.querySelectorAll('[data-sort]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.sort===key)));
  document.querySelectorAll('.sb-chapter').forEach(g=>{
    const box=g.querySelector('.sb-fold-body'),ls=[...g.querySelectorAll('.sb-sline')],vis=ls.filter(l=>!l.hidden).length;
    ls.sort((a,b)=>cmp(a,b,key)).forEach(x=>box.appendChild(x));
    g.hidden=any&&!vis;
    const c=g.querySelector('.sb-count');if(c)c.textContent=(any&&vis!==ls.length?vis+' of ':'')+ls.length+(ls.length===1?' story':' stories');
  });
}
filterHome();

// Checks: status chips and group by story or status.
const C=load('kit-sb-checks',{status:[],by:'story'});
function filterChecks(){
  document.querySelectorAll('[data-cf]').forEach(c=>{const on=C.status.includes(c.dataset.cf);c.classList.toggle('on',on);c.setAttribute('aria-pressed',String(on))});
  document.querySelectorAll('[data-by]').forEach(b=>{b.hidden=b.dataset.by!==C.by});
  document.querySelectorAll('[data-gb]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.gb===C.by)));
  document.querySelectorAll('[data-view="checks"] tr[data-status]').forEach(r=>{r.hidden=C.status.length>0&&!C.status.includes(r.dataset.status)});
  document.querySelectorAll('[data-view="checks"] .sb-fold').forEach(g=>{g.hidden=!g.querySelector('tr[data-status]:not([hidden])')});
}
filterChecks();

// Decisions: by epic, hide superseded, search.
const R=load('kit-sb-decisions',{epic:'',hide:false});
const dq=$('sb-dq');
function filterDecisions(){
  const t=(dq?dq.value:'').trim().toLowerCase();
  document.querySelectorAll('[data-df]').forEach(c=>{const on=c.dataset.df==='hide'?!!R.hide:(c.dataset.df||'')===(R.epic||'');c.classList.toggle('on',on);c.setAttribute('aria-pressed',String(on))});
  document.querySelectorAll('.sb-dec').forEach(d=>{d.hidden=(R.epic&&d.dataset.epic!==R.epic)||(R.hide&&d.classList.contains('old'))||(t&&!d.dataset.text.includes(t))});
  document.querySelectorAll('[data-view="decisions"] .sb-fold').forEach(g=>{g.hidden=!g.querySelector('.sb-dec:not([hidden])')});
}
filterDecisions();
if(dq)dq.addEventListener('input',filterDecisions);

// The phone drawer.
function closeNav(){document.body.classList.remove('sb-nav');if(menu)menu.setAttribute('aria-expanded','false')}
if(menu)menu.addEventListener('click',()=>{const on=document.body.classList.toggle('sb-nav');menu.setAttribute('aria-expanded',String(on))});

const facts=$('sb-facts');
const link=(href,label,out)=>href?'<a href="'+esc(href)+'"'+(out?' target="_blank" rel="noopener"':'')+'>'+esc(label)+'</a>':esc(label);
function fill(s){
  if(!s){facts.hidden=true;facts.innerHTML='';return}
  const bits=[s.brief?'<span>Brief, no screens yet'+(s.planned&&s.planned.screens?' · '+esc(s.planned.screens)+' '+(s.planned.screens===1?'screen':'screens')+' planned':'')+'</span>':s.proof?'<span class="sb-pf" title="'+esc(s.proof.sentence)+'"><span class="sb-vbar" aria-hidden="true"><i style="width:'+(s.proof.total?Math.round(100*s.proof.proven/s.proof.total):0)+'%"></i></span>'+esc(s.proof.sentence)+'</span>':'<span>'+esc(s.checksDone)+' of '+esc(s.checkCount)+' checks done</span>'];
  if(s.open)bits.push('<span>'+esc(s.open)+' open '+(s.open===1?'question':'questions')+'</span>');
  if(s.epic)bits.push('<span>Epic '+link(s.epicUrl,s.epicTitle||('#'+s.epic),true)+'</span>');
  if(s.issueLinks&&s.issueLinks.length)bits.push('<span>'+(s.issueLinks.length===1?'Issue ':'Issues ')+s.issueLinks.map(i=>link(i.url,'#'+i.n,true)).join(', ')+'</span>');
  const deps=(s.depends||[]).map(d=>D.stories.find(x=>x.slug===d)).filter(Boolean);
  if(deps.length)bits.push('<span>Depends on '+deps.map(d=>link('#flow-'+d.slug,d.title)).join(', ')+'</span>');
  if(s.prs&&s.prs.length)bits.push('<span>Built in '+s.prs.map(n=>'PR #'+esc(n)).join(', ')+'</span>');
  if(s.history&&s.history.length)bits.push('<span>Past versions '+s.history.map(h=>'<a href="'+esc(h.file)+'" target="_blank" title="'+esc(h.status+(h.why?' · '+h.why:''))+'">v'+esc(h.version)+'</a>').join(' ')+'</span>');
  facts.innerHTML=bits.join('');facts.hidden=false;
}
function pager(a,s,dir){if(s){a.href='#flow-'+s.slug;a.title=dir+': '+s.title;a.setAttribute('aria-label',dir+': '+s.title);a.classList.remove('dis');a.removeAttribute('aria-disabled')}else{a.removeAttribute('href');a.title=dir;a.classList.add('dis');a.setAttribute('aria-disabled','true')}}
function widths(s){
  const w=$('sb-width'),list=s&&s.widths?s.widths:[];
  w.hidden=!list.length;
  w.innerHTML=list.map(v=>'<button type="button" data-w="'+esc(v)+'" aria-pressed="'+(v===width)+'">'+esc(v==='full'?'Full':v)+'</button>').join('');
}
function show(){
  closeNav();closePal(true);
  let r=decodeURIComponent(location.hash.slice(1))||'home';
  const i=D.stories.findIndex(x=>'flow-'+x.slug===r),s=D.stories[i];
  const kit=r==='kit'&&D.kit;
  const screen=D.screens.find(x=>x.route===r);
  const page=s||kit||screen;
  if(!page&&!['home','checks','decisions'].includes(r)){r='home';history.replaceState(null,'','#home')}
  navs.forEach(n=>n.classList.toggle('on',n.dataset.route===r));
  views.forEach(v=>{v.hidden=v.dataset.view!==(page?'page':r)});
  body.classList.toggle('framed',!!page);
  $('sb-pager').hidden=!s;
  widths(s);
  if(page){
    const file=page.file||'kit.html';
    if(file!==cur){cur=file;const u=new URL(file,location.href);u.search='?sb&scheme='+encodeURIComponent(scheme);if(jump)u.hash='check-'+encodeURIComponent(jump);frame.contentWindow.location.replace(u.href)}
    else if(jump)toFrame({kitJump:jump});
    jump=null;
    $('sb-own').href=file;
  }
  fill(s);
  if(s){
    $('sb-crumb').textContent=s.epicTitle?s.epicTitle+' ›':'';
    $('sb-title').textContent=s.title;$('sb-title').title=s.title;
    $('sb-state').innerHTML=strip(s.tone)+esc(s.status)+' · v'+esc(s.version)+(s.preset?' · '+esc(s.preset):'');
    $('sb-meta').textContent='';
    $('sb-pos').textContent=(i+1)+' of '+D.stories.length;
    pager($('sb-prev'),D.stories[i-1],'Previous');pager($('sb-next'),D.stories[i+1],'Next');
  }else{
    $('sb-state').innerHTML='';$('sb-title').title=screen?screen.title:'';
    $('sb-crumb').textContent=screen?'Screens ›':kit?'Kit ›':'';
    $('sb-title').textContent=screen?screen.title:kit?D.kit.title:r==='checks'?'Checks':r==='decisions'?'Decisions':D.kitName+' storybook';
    $('sb-meta').textContent=screen?'':kit?'v'+D.kit.version:r==='checks'?D.checks.length+(D.proof!=='off'?' · '+D.checks.filter(c=>c.state==='proven').length+' proven':' · from stories/checks.md'):r==='decisions'?D.decisions.length+' · from stories/decisions.md':D.summary;
  }
  if(r==='decisions'&&decJump){
    const el=document.querySelector('[data-dec-id="'+decJump.replace(/"/g,'')+'"]');decJump=null;
    if(el){const g=el.closest('[data-fold]');if(g)g.classList.remove('shut');el.hidden=false;if(g)g.hidden=false;el.scrollIntoView({block:'center'});el.classList.add('sb-flash');setTimeout(()=>el.classList.remove('sb-flash'),2000)}
  }
}

// One search over stories, checks and decisions.
function openPal(){if(!pal.hidden)return;lastFocus=document.activeElement;pal.hidden=false;q.value='';find();q.focus()}
function closePal(quiet){if(pal.hidden)return;pal.hidden=true;q.blur();if(!quiet&&lastFocus&&lastFocus.focus&&lastFocus.offsetParent)lastFocus.focus()}
function find(){
  const raw=q.value.trim(),ql=raw.toLowerCase();
  const has=t=>String(t==null?'':t).toLowerCase().includes(ql);
  const mk=t=>{const s=String(t==null?'':t);const k=ql?s.toLowerCase().indexOf(ql):-1;return k<0?esc(s):esc(s.slice(0,k))+'<mark>'+esc(s.slice(k,k+ql.length))+'</mark>'+esc(s.slice(k+ql.length))};
  const ss=(ql?D.stories.filter(s=>has(s.title)||has(s.short)||String(s.num)===ql):D.stories).slice(0,8);
  const cs=ql?D.checks.filter(c=>has(c.id)||has(c.check)).sort((a,b)=>Number(has(b.id))-Number(has(a.id))).slice(0,8):[];
  const ds=ql?D.decisions.filter(d=>has(d.id)||has(d.decision)).slice(0,6):[];
  const grp=(h,items)=>items.length?'<div class="sb-grp"><div class="h">'+h+'</div>'+items.join('')+'</div>':'';
  const si=s=>'<a class="sb-hit" href="#flow-'+esc(s.slug)+'">'+strip(s.tone)+'<span class="t">'+mk(s.title)+(s.short&&ql&&has(s.short)&&!has(s.title)?' · '+mk(s.short):'')+'</span><span class="w">'+esc(s.status)+'</span></a>';
  const ci=c=>{const s=D.stories.find(x=>x.file===c.file);const where=s?nameOf(s)+(c.step?' · step '+c.step:''):c.flow+' · not in this kit';const inner='<span class="id">'+mk(c.id)+'</span><span class="t">'+mk(c.check)+'</span><span class="w">'+esc(where)+'</span>';return s?'<a class="sb-hit" href="#flow-'+esc(s.slug)+'" data-jump="'+esc(c.id)+'">'+inner+'</a>':'<div class="sb-hit">'+inner+'</div>'};
  const di=d=>{const s=D.stories.find(x=>x.file===d.file);return '<a class="sb-hit" href="#decisions" data-dec="'+esc(d.id)+'"><span class="id">'+mk(d.id)+'</span><span class="t">'+mk(d.headline)+'</span><span class="w">'+esc(s?nameOf(s):d.from)+'</span></a>'};
  const html=grp('Stories',ss.map(si))+grp('Checks',cs.map(ci))+grp('Decisions',ds.map(di));
  hits.innerHTML=html||'<div class="sb-none">Nothing has "'+esc(raw)+'". Try a story name, a check ID like '+esc(D.checks.length?D.checks[0].id:'K1.1')+', or a decision.</div>';
  const first=hits.querySelector('a.sb-hit');if(first)first.classList.add('hi');
}
function move(d){const items=[...hits.querySelectorAll('a.sb-hit')];if(!items.length)return;let k=items.findIndex(x=>x.classList.contains('hi'));items.forEach(x=>x.classList.remove('hi'));k=(k+d+items.length)%items.length;items[k].classList.add('hi');items[k].scrollIntoView({block:'nearest'})}
q.addEventListener('input',find);
pal.addEventListener('click',e=>{if(e.target===pal)closePal()});

document.addEventListener('keydown',e=>{
  const t=e.target,typing=t&&t.closest?t.closest('input,textarea,select,[contenteditable]'):null;
  if((e.key==='k'||e.key==='K')&&(e.metaKey||e.ctrlKey)){e.preventDefault();if(pal.hidden)openPal();else closePal();return}
  if(!pal.hidden){
    if(e.key==='Escape'){e.preventDefault();closePal()}
    else if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();move(e.key==='ArrowDown'?1:-1)}
    else if(e.key==='Enter'){const hi=hits.querySelector('a.sb-hit.hi');if(hi){e.preventDefault();hi.click()}}
    return;
  }
  if(t&&t.matches&&t.matches('[data-fold-head][role="button"]')&&(e.key==='Enter'||e.key===' ')){e.preventDefault();toggleGroup(t.closest('[data-fold]'));return}
  if(typing||e.metaKey||e.ctrlKey||e.altKey)return;
  if(e.key==='/'){e.preventDefault();openPal()}
  else if(e.key==='['){e.preventDefault();fold(!document.body.classList.contains('sb-folded'))}
  else if(e.key==='Escape')closeNav();
});

document.addEventListener('click',e=>{
  const el=e.target;
  if(el.closest('[data-find]')){openPal();return}
  if(el.closest('.sb-scrim')){closeNav();return}
  const head=el.closest('[data-fold-head]');
  if(head&&!el.closest('a')){toggleGroup(head.closest('[data-fold]'));return}
  const f=el.closest('[data-f]');
  if(f){const k=f.dataset.f,v=f.dataset.v,list=F[k]||[];F[k]=list.includes(v)?list.filter(x=>x!==v):[...list,v];save('kit-sb-filter',F);filterHome();return}
  const so=el.closest('[data-sort]');
  if(so){F.sort=so.dataset.sort;save('kit-sb-filter',F);filterHome();return}
  const ev=el.closest('[data-ev]');
  if(ev){const box=$('ev-'+ev.dataset.ev),on=ev.getAttribute('aria-expanded')!=='true';if(box)box.hidden=!on;ev.setAttribute('aria-expanded',String(on));return}
  const cf=el.closest('[data-cf]');
  if(cf){const v=cf.dataset.cf;C.status=C.status.includes(v)?C.status.filter(x=>x!==v):[...C.status,v];save('kit-sb-checks',C);filterChecks();return}
  const gb=el.closest('[data-gb]');
  if(gb){C.by=gb.dataset.gb;save('kit-sb-checks',C);filterChecks();return}
  const df=el.closest('[data-df]');
  if(df){if(df.dataset.df==='hide')R.hide=!R.hide;else R.epic=df.dataset.df||'';save('kit-sb-decisions',R);filterDecisions();return}
  const w=el.closest('#sb-width [data-w]');
  if(w){width=w.dataset.w;toFrame({kitWidth:width});document.querySelectorAll('#sb-width [data-w]').forEach(b=>b.setAttribute('aria-pressed',String(b===w)));return}
  const a=el.closest('a[href^="#"]');
  if(!a)return;
  if(a.closest('.sb-side'))closeNav();
  if(a.dataset.jump)jump=a.dataset.jump;
  if(a.dataset.dec)decJump=a.dataset.dec;
  if(location.hash===a.getAttribute('href')){e.preventDefault();show()}
});

// Pages inside the frame hand keys and links to the storybook.
addEventListener('message',e=>{
  if(e.source!==frame.contentWindow)return;
  const d=e.data||{};
  if(d.kitSearch)openPal();
  if(d.kitFold)fold(!document.body.classList.contains('sb-folded'));
  if(d.kitOpen){
    const f=String(d.kitOpen),h=String(d.kitHash||''),s=D.stories.find(x=>x.file===f),screen=D.screens.find(x=>x.file===f);
    const next=s?'#flow-'+s.slug:screen?'#'+encodeURIComponent(screen.route):f==='kit.html'?'#kit':'';
    if(!next)return;
    if(h.startsWith('#check-'))jump=decodeURIComponent(h.slice(7));
    if(location.hash===next)show();else location.hash=next;
  }
});
addEventListener('hashchange',show);
show();
})();`;

export function renderStorybook(index, { css, icons, runtime = "", client = CLIENT, builtAt = new Date() }) {
  const { kit, stories, screens = [], checks, decisions, chapters = [], unplaced = stories.map((x) => x.file), problems = [], proof = "off" } = index;
  const proofOn = proof !== "off";
  const proven = (s) => (s.proof ? `${s.proof.proven} of ${s.proof.total} proven` : `${s.checksDone} of ${s.checkCount} checks done`);
  const kitName = kit?.title.replace(/\s+design kit$/i, "") || "Kit";
  const chip = (status) => (status ? `<span class="chip ${TONE[status] ?? ""}">${esc(status)}</span>` : "");
  const icon = (id, cls = "sm") => `<svg class="i ${cls}"><use href="#i-${id}"/></svg>`;
  const strip = (s) => `<span class="sb-strip ${STRIP[s.status] ?? ""}"></span>`;
  const route = (s) => `flow-${s.slug}`;
  const nameOf = (s) => s.short || s.title;
  const day = (iso) => {
    if (!DAY.test(iso ?? "")) return "";
    const [y, m, d] = iso.split("-").map(Number);
    return `${MONTHS[m - 1]} ${d}${y === builtAt.getFullYear() ? "" : `, ${y}`}`;
  };
  const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const hhmm = `${String(builtAt.getHours()).padStart(2, "0")}:${String(builtAt.getMinutes()).padStart(2, "0")}`;
  const summary = [count(stories.length, "story", "stories"), count(checks.length, "check", "checks"), count(decisions.length, "decision", "decisions")].join(" · ");
  const byFile = new Map(stories.map((s) => [s.file, s]));
  const pick = (files) => files.map((f) => byFile.get(f)).filter(Boolean);
  const groups = chapters.length
    ? [...chapters.map((c) => ({ ...c, stories: pick(c.stories) })), { id: null, title: "Not yet placed", purpose: "", url: null, stories: pick(unplaced) }].filter((g) => g.id !== null || g.stories.length)
    : [{ id: null, title: "Stories", purpose: "", url: null, stories }];
  const key = (g) => esc(g.id ?? (g.title === "Stories" ? "all" : "none"));
  const waiting = stories.filter((s) => NEEDS_YOU.includes(s.status));
  const building = stories.filter((s) => s.status === "in development" || s.status === "shipped");
  const dated = stories.some((s) => s.changed || s.created);
  const sort = stories.some((s) => s.changed) ? "changed" : stories.some((s) => s.created) ? "created" : "number";

  // Sidebar, and the rail it folds to.
  const legend = [["ok", "approved"], ["warn", "waits on you"], ["acc", "building"], ["", "draft"]];
  const storyTip = (s) => `${s.title} · ${s.status}${s.brief ? " · brief, no screens yet" : ""}`;
  const navRoute = (path) => `href="#${esc(encodeURIComponent(path))}" data-route="${esc(path)}"`;
  const navRow = (cls, path, label, tip = label) => `<a class="sb-srow ${cls}" ${navRoute(path)} title="${esc(tip)}"><span class="t">${esc(label)}</span></a>`;
  const storyRow = (s) => navRow(`s-${STRIP[s.status] ?? "none"}`, route(s), s.title, storyTip(s));
  const screenRow = (screen) => navRow("link", screen.route, screen.title);
  const sideGroup = (title, id, rows) => `<div class="sb-sgroup" data-fold="${id}"><button class="sb-side-head" type="button" data-fold-head aria-expanded="true">${icon("down")}<span class="t">${esc(title)}</span><span class="n">${rows.length}</span></button><div class="sb-sgroup-body">${rows.join("") || `<div class="sb-none">None yet</div>`}</div></div>`;
  const railDot = (path, label, tip, tone) => `<a ${navRoute(path)} title="${esc(tip)}" aria-label="${esc(label)}"><span class="dot${tone ? ` ${tone}` : ""}"></span></a>`;
  const railDots = (dots) => dots.length ? `<div class="sb-rail-dots">${dots.join("")}</div>` : "";
  const side = [
    `<button class="sb-find" type="button" data-find aria-label="Search stories, checks and decisions">${icon("search")}<span>Search</span><span class="kbd">⌘K</span></button>`,
    `<a class="sb-srow link" href="#home" data-route="home">${icon("home")}<span class="t">Home</span></a>`,
    kit ? `<a class="sb-srow link" href="#kit" data-route="kit">${icon("list")}<span class="t">${esc(kit.title)}</span><span class="n">v${esc(kit.version)}</span></a>` : `<div class="sb-none">No kit page</div>`,
    `<a class="sb-srow link" href="#checks" data-route="checks">${icon("check")}<span class="t">Checks</span><span class="n">${checks.length}</span></a>`,
    `<a class="sb-srow link" href="#decisions" data-route="decisions">${icon("info")}<span class="t">Decisions</span><span class="n">${decisions.length}</span></a>`,
    ...(stories.length
      ? groups.map((g) => sideGroup(g.title, `side-${key(g)}`, g.stories.map(storyRow)))
      : [`<div class="sb-side-head">Stories</div>`, `<div class="sb-none">None yet</div>`]),
    ...(screens.length ? [sideGroup("Screens", "screens", screens.map(screenRow))] : []),
    `<div class="sb-side-foot">${legend.map(([t, l]) => `<span><span class="sb-strip ${t}"></span>${l}</span>`).join("")}${kitflowTag()}</div>`,
  ].join("\n");
  const rail = [
    `<button class="sb-rail-btn" type="button" data-find title="Search (/ or ⌘K)" aria-label="Search">${icon("search", "")}</button>`,
    `<a class="sb-rail-btn" href="#home" data-route="home" title="Home" aria-label="Home">${icon("home", "")}</a>`,
    kit ? `<a class="sb-rail-btn" href="#kit" data-route="kit" title="${esc(kit.title)}" aria-label="${esc(kit.title)}">${icon("list", "")}</a>` : "",
    `<a class="sb-rail-btn" href="#checks" data-route="checks" title="Checks" aria-label="Checks">${icon("check", "")}</a>`,
    `<a class="sb-rail-btn" href="#decisions" data-route="decisions" title="Decisions" aria-label="Decisions">${icon("info", "")}</a>`,
    railDots(stories.map((s) => railDot(route(s), s.title, storyTip(s), STRIP[s.status]))),
    railDots(screens.map((screen) => railDot(screen.route, screen.title, screen.title))),
  ].filter(Boolean).join("\n");

  // Home: numbers, what needs you, what is being built, filters, then the epics.
  const planned = (s) => [s.planned?.screens ? count(s.planned.screens, "screen", "screens") : "", s.planned?.checks ? count(s.planned.checks, "check", "checks") : ""].filter(Boolean).join(", ");
  const facts = (s) =>
    [
      s.status,
      [s.brief ? "brief" : s.preset, s.version && `v${s.version}`].filter(Boolean).join(" · "),
      s.brief ? `no screens yet${planned(s) ? `, ${planned(s)} planned` : ""}` : s.proof ? `${s.proof.proven} of ${s.proof.total} proven` : `${s.checksDone} of ${s.checkCount} checks`,
      s.open ? count(s.open, "open question", "open questions") : "",
      s.issues.length ? s.issues.map((n) => `#${n}`).join(" ") : "",
      s.prs.length ? `PR ${s.prs.map((n) => `#${n}`).join(", ")}` : "",
      s.history.length ? count(s.history.length, "past version", "past versions") : "",
    ].filter(Boolean).map((x) => `<span>${esc(x)}</span>`).join("");
  const dates = (s) => `<span class="sb-dt">${s.changed ? `<span>changed ${day(s.changed)}</span>` : ""}${s.created ? `<span>created ${day(s.created)}</span>` : ""}</span>`;
  const sline = (s) =>
    `<a class="sb-sline" href="#${route(s)}" data-status="${esc(s.status)}" data-epic="${esc(s.epic ?? "")}" data-preset="${esc(s.preset)}" data-platform="${esc(s.platform)}" data-num="${esc(s.num ?? "")}" data-changed="${esc(s.changed ?? "")}" data-created="${esc(s.created ?? "")}">${strip(s)}<span class="sb-sl"><span class="sb-nm">${esc(s.title)}</span><span class="sb-fx">${facts(s)}</span></span>${dates(s)}</a>`;
  const need = (s, why) => `<a class="sb-need" href="#${route(s)}">${strip(s)}<span class="sb-nm">${esc(s.title)}</span><span class="sb-why">${esc(why)}</span>${chip(s.status)}<span class="btn">Open</span></a>`;
  const done = checks.filter((c) => (proofOn ? c.state === "proven" : c.status === "done")).length;
  // Built, not proven: one rolled-up line that opens to the stories, never one line per story or per check.
  const unproven = proofOn ? stories.filter((s) => s.builtNotProven) : [];
  const rollWhy = (s) => [s.mergedPrs?.length ? `PR ${s.mergedPrs.map((n) => `#${n}`).join(", ")}` : "", s.proof.failed ? `${s.proof.failed} failed` : ""].filter(Boolean).join(", ");
  const roll = unproven.length
    ? `<details class="sb-roll"><summary class="sb-need"><span class="sb-strip bad"></span><span class="sb-nm">${count(unproven.length, "story", "stories")} built, not proven</span><span class="sb-why">${esc(unproven.map((s) => `${nameOf(s)}${rollWhy(s) ? ` (${rollWhy(s)})` : ""}`).join(" · "))}</span>${icon("down", "sm sb-rollchev")}</summary>${unproven.map((s) => need(s, [rollWhy(s), s.proof.sentence].filter(Boolean).join(" · "))).join("")}</details>`
    : "";
  const needCount = waiting.length + (roll ? 1 : 0);
  const openQs = stories.reduce((n, s) => n + s.open, 0);
  const kpi = (k, v, small = "", cls = "") => `<div class="sb-kpi${cls ? ` ${cls}` : ""}"><span class="k">${k}</span><span class="v">${v}${small ? ` <small>${small}</small>` : ""}</span></div>`;
  const values = (k, label) => {
    const seen = new Map();
    for (const s of stories) if (s[k]) seen.set(s[k], (seen.get(s[k]) ?? 0) + 1);
    return [...seen].map(([v, n]) => `<button class="sb-fchip" type="button" data-f="${k}" data-v="${esc(v)}" aria-pressed="false">${esc(label(v))} <span class="n">${n}</span></button>`);
  };
  const epicLabel = (id) => groups.find((g) => g.id === id)?.title ?? `#${id}`;
  const dims = [values("status", (v) => v.charAt(0).toUpperCase() + v.slice(1)), values("epic", epicLabel), values("preset", (v) => v), values("platform", (v) => v)].filter((d) => d.length > 1);
  const sorts = [...(dated ? [["changed", "Changed"], ["created", "Created"]] : []), ["number", "Number"]];
  const chapter = (g) => {
    const meta = [count(g.stories.length, "story", "stories"), g.purpose].filter(Boolean).join(" · ");
    return `<div class="sb-fold sb-chapter"${g.id ? ` data-epic="${esc(g.id)}"` : ""} data-fold="epic-${key(g)}"><div class="sb-fh" data-fold-head role="button" tabindex="0" aria-expanded="true">${icon("down", "sm sb-chev")}<b>${esc(g.title)}</b>${g.id && /^\d+$/.test(g.id) ? (g.url ? `<a href="${esc(g.url)}" target="_blank" rel="noopener">#${esc(g.id)}</a>` : `<span class="mono xs faint">#${esc(g.id)}</span>`) : ""}<span class="sb-meta" title="${esc(meta)}"><span class="sb-count">${count(g.stories.length, "story", "stories")}</span>${g.purpose ? `<span class="sb-purpose"> · ${esc(g.purpose)}</span>` : ""}</span></div><div class="sb-fold-body">${g.stories.map(sline).join("") || (g.id ? `<p>No stories yet.</p>` : "")}</div></div>`;
  };
  const home = stories.length
    ? [
        `<div class="sb-kpis">${kpi("Stories", stories.length, chapters.length ? count(chapters.length, "epic", "epics") : "")}${kpi(proofOn ? "Checks proven" : "Checks done", done, `of ${checks.length}`)}${kpi("Open questions", openQs)}${kpi("Waiting on you", needCount, "", needCount ? "warn" : "")}</div>`,
        `<div class="sb-box" id="sb-needs"><div class="sb-box-h"><b>Needs you</b><span class="chip warn">${needCount}</span></div>${waiting.map((s) => need(s, [WHY[s.status], s.brief ? "brief, no screens yet" : "", `v${s.version}`, s.history.length ? count(s.history.length, "past version", "past versions") : ""].filter(Boolean).join(" · "))).join("")}${roll}${needCount ? "" : `<div class="sb-need"><span class="sb-why">Nothing needs you: no story waits for approval, none is changed or reopened${proofOn ? ", and every built story is proven" : ""}.</span></div>`}</div>`,
        building.length ? `<div class="sb-box" id="sb-flight"><div class="sb-box-h"><b>Being built</b><span class="chip acc">${building.length}</span></div>${building.map((s) => need(s, [s.prs.length ? `PR ${s.prs.map((n) => `#${n}`).join(", ")}` : "", proven(s)].filter(Boolean).join(" · "))).join("")}</div>` : "",
        dims.length || sorts.length > 1 ? `<div class="sb-bar" id="sb-filters">${dims.flat().join("")}${sorts.length > 1 ? `<span class="lbl">Sort</span><span class="seg">${sorts.map(([k, l]) => `<button type="button" data-sort="${k}" aria-pressed="${k === sort}">${l}</button>`).join("")}</span>` : ""}</div>` : "",
        ...groups.map(chapter),
      ].join("\n")
    : `<div class="empty">${icon("list")}<b>No stories yet</b><span>The kit is ready. Write the first story with <span class="mono">/story &lt;what a user does&gt;</span>.</span>${kit ? `<a class="btn" href="#kit">Open the kit</a>` : ""}</div>`;

  // Checks: grouped by story (or by status); ID, status and where never wrap.
  const problemBox = problems.length
    ? `<div class="sb-warnbox" role="note">${icon("warn")}<div>${problems.map((p) => `<b>${esc(p.file)} row ${esc(p.id)} has ${p.cells} cells, expected ${p.expected}.</b><p>${esc(problemText(p).replace(/^row \S+ has \d+ cells, expected \d+\. /, ""))}</p>`).join("")}</div></div>`
    : "";
  const stepLabel = (c) => (c.step ? `${c.step}${c.stepTitle ? ` · ${c.stepTitle}` : ""}` : "");
  const where = (c, by) => {
    const s = c.file && byFile.get(c.file);
    if (!s) return `<span class="mute" title="${esc(c.flow)}">${esc(c.flow)} · not in this kit</span>`;
    const label = by === "story" ? stepLabel(c) || nameOf(s) : `${nameOf(s)}${c.step ? ` · step ${c.step}` : ""}`;
    return `<a href="#${route(s)}" data-jump="${esc(c.id)}" title="${esc(`${s.title}${c.step ? `, step ${c.step}${c.stepTitle ? `: ${c.stepTitle}` : ""}` : ""}`)}">${esc(label)}</a>`;
  };
  // Under proof, the Status column is a proof chip: proven, unproven, failed (the only red), else the plain status.
  // A proof chip opens to its evidence, the result, the date, the commit and who ran it.
  const evLine = (c) => {
    const p = c.proof;
    const ev = p.evidence.length
      ? p.evidence.map((e) => `<span class="sb-evid${e.ok ? "" : " no"}" title="${esc(e.ok ? e.kind : e.why)}">${icon(e.kind === "shot" ? "camera" : e.kind === "pr" ? "external" : "check")}${esc(e.label)}</span>`).join("")
      : "";
    const v = p.verified?.result ? `<span>${esc(p.verified.result)} · ${esc(day(p.verified.date) || p.verified.date)} @${esc(p.verified.sha)}${p.note ? ` (${esc(p.note)})` : ""} · by ${esc(p.verified.by)}</span>` : "";
    return `<div class="sb-ev" id="ev-${esc(c.id)}" hidden>${ev}${v}${p.why ? `<span class="sb-evwhy">${esc(p.why)}</span>` : ""}</div>`;
  };
  const stateLabel = (st) => st.charAt(0).toUpperCase() + st.slice(1);
  const stateChip = (c) =>
    c.proof && ["proven", "unproven", "failed"].includes(c.state)
      ? `<button type="button" class="sb-proof ${esc(c.state)}" data-ev="${esc(c.id)}" aria-expanded="false" aria-controls="ev-${esc(c.id)}" title="${esc(c.proof.why || "Show the evidence")}">${c.state === "proven" ? icon("check") : ""}${esc(c.state)}</button>`
      : chip(c.status) || `<span class="chip">${esc(c.status)}</span>`;
  const checkRow = (c, by) => `<tr data-status="${esc(c.state)}"><td class="fit id">${esc(c.id)}</td><td class="txt">${esc(c.check)}${c.proof && ["proven", "unproven", "failed"].includes(c.state) ? evLine(c) : ""}</td><td class="fit st">${stateChip(c)}</td><td class="fit where">${where(c, by)}</td></tr>`;
  const regTable = (rows, by) => `<table class="sb-reg"><thead><tr><th>ID</th><th>Check</th><th>${proofOn ? "Proof" : "Status"}</th><th>${by === "story" ? "Step" : "Story"}</th></tr></thead><tbody>${rows.map((c) => checkRow(c, by)).join("")}</tbody></table>`;
  const fold = (id, title, meta, inner) => `<div class="sb-fold" data-fold="${esc(id)}"><div class="sb-fh" data-fold-head role="button" tabindex="0" aria-expanded="true">${icon("down", "sm sb-chev")}<b>${title}</b><span class="sb-meta">${meta}</span></div>${inner}</div>`;
  const outside = checks.filter((c) => !c.file);
  const byStory = [
    ...stories.map((s) => ({ s, rows: checks.filter((c) => c.file === s.file) })).filter((g) => g.rows.length).map(({ s, rows }) => fold(`checks-${route(s)}`, esc(s.title), s.proof ? esc(s.proof.sentence) : `${rows.filter((c) => c.status === "done").length} of ${rows.length} done`, regTable(rows, "story"))),
    outside.length ? fold("checks-outside", "Not in this kit", `${outside.length} ${outside.length === 1 ? "check" : "checks"}`, regTable(outside, "status")) : "",
  ].join("\n");
  const order = proofOn ? PROOF_ORDER : CHECK_ORDER;
  const statuses = [...order.filter((x) => checks.some((c) => c.state === x)), ...new Set(checks.map((c) => c.state).filter((x) => !order.includes(x)))];
  const byStatus = statuses.map((st) => { const rows = checks.filter((c) => c.state === st); return fold(`checks-status-${st}`, esc(stateLabel(st)), count(rows.length, "check", "checks"), regTable(rows, "status")); }).join("\n");
  const checksView = checks.length
    ? [
        `<div class="sb-bar">${statuses.map((st) => `<button class="sb-fchip" type="button" data-cf="${esc(st)}" aria-pressed="false">${esc(stateLabel(st))} <span class="n">${checks.filter((c) => c.state === st).length}</span></button>`).join("")}<span class="lbl">Group by</span><span class="seg"><button type="button" data-gb="story" aria-pressed="true">Story</button><button type="button" data-gb="status" aria-pressed="false">Status</button></span></div>`,
        problemBox,
        `<div class="sb-groups" data-by="story">${byStory}</div>`,
        `<div class="sb-groups" data-by="status" hidden>${byStatus}</div>`,
      ].join("\n")
    : `${problemBox}<p class="xs mute">No checks yet. Stories add them to stories/checks.md.</p>`;

  // Decisions: grouped by the story they were made in, newest first; a headline, the reasoning, the date.
  const idNum = (id) => Number((String(id).match(/\d+/) || [0])[0]);
  const newest = (a, b) => String(b.date).localeCompare(String(a.date)) || idNum(b.id) - idNum(a.id);
  const decGroups = [...new Set(decisions.map((d) => d.from))].map((from) => {
    const items = decisions.filter((d) => d.from === from).sort(newest);
    return { from, s: byFile.get(`${from}.html`) ?? null, items, latest: items[0]?.date ?? "" };
  }).sort((a, b) => String(b.latest).localeCompare(String(a.latest)) || (a.s?.num ?? Infinity) - (b.s?.num ?? Infinity));
  const decRow = (d, s) =>
    `<div class="sb-dec${d.by ? " old" : ""}" data-dec-id="${esc(d.id)}" data-epic="${esc(s?.epic ?? "")}" data-text="${esc(`${d.id} ${d.decision}`.toLowerCase())}"><span class="id">${esc(d.id)}</span><span class="hl">${esc(d.headline)}</span><span class="dt">${esc(day(d.date) || d.date)}</span>${d.why ? `<span class="why">${esc(d.why)}</span>` : ""}${d.by ? `<span class="by">superseded by ${esc(d.by)}</span>` : ""}</div>`;
  const decEpics = groups.filter((g) => g.id && decGroups.some((x) => x.s?.epic === g.id));
  const decisionsView = decisions.length
    ? [
        `<div class="sb-bar"><button class="sb-fchip" type="button" data-df="" aria-pressed="true">All stories</button>${decEpics.length > 1 ? decEpics.map((g) => `<button class="sb-fchip" type="button" data-df="${esc(g.id)}" aria-pressed="false">${esc(g.title)}</button>`).join("") : ""}${decisions.some((d) => d.by) ? `<button class="sb-fchip" type="button" data-df="hide" aria-pressed="false">Hide superseded</button>` : ""}<label class="input sm">${icon("search")}<input id="sb-dq" type="search" placeholder="Search decisions" autocomplete="off" aria-label="Search decisions"></label></div>`,
        ...decGroups.map((g) => fold(`decisions-${g.from}`, g.s ? esc(g.s.title) : `${esc(g.from)} <span class="xs mute">· not in this kit</span>`, `${count(g.items.length, "decision", "decisions")}${g.latest ? ` · ${esc(day(g.latest) || g.latest)}` : ""}`, g.items.map((d) => decRow(d, g.s)).join(""))),
      ].join("\n")
    : `<p class="xs mute">No decisions yet. Answered open questions land in stories/decisions.md.</p>`;

  const data = JSON.stringify({
    kitName,
    summary,
    proof,
    sort,
    kit,
    screens,
    stories: stories.map(({ steps: _steps, ...s }) => ({ ...s, tone: STRIP[s.status] ?? "" })),
    checks: checks.map(({ proof: _proof, ...c }) => c),
    decisions: decisions.map(({ id, decision, headline, from, file }) => ({ id, decision, headline, from, file })),
  }).replace(/</g, "\\u003c");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${esc(kitName)} · storybook</title>
<link rel="icon" type="image/svg+xml" href="${KITFLOW_MARK}">
<style>${css}${SHELL_CSS}</style>
</head>
<body class="sb">
${icons}
<div class="sb-app">
<div class="sb-navcol">
<nav class="sb-side" aria-label="Storybook">
${side}
</nav>
<nav class="sb-rail" aria-label="Storybook, folded">
${rail}
</nav>
</div>
<div class="sb-main">
<div class="sb-top"><button id="sb-menu" class="ib" type="button" aria-label="Stories" aria-expanded="false">${icon("menu", "")}</button><button id="sb-fold" class="ib" type="button" aria-label="Fold the sidebar" aria-pressed="false" title="Fold the sidebar ( [ )">${icon("left", "")}</button><span id="sb-crumb" class="sb-crumb"></span><h3 id="sb-title">${esc(kitName)} storybook</h3><span id="sb-state" class="sb-state"></span><span id="sb-meta" class="xs mute">${esc(summary)}</span><span class="grow"></span><span id="sb-width" class="seg" hidden></span><span id="sb-pager" class="row" hidden><a id="sb-prev" class="ib" title="Previous">${icon("arrow-left", "")}</a><span id="sb-pos" class="xs mute"></span><a id="sb-next" class="ib" title="Next">${icon("arrow-right", "")}</a><a id="sb-own" class="ib" title="Open on its own" target="_blank">${icon("external", "")}</a></span><span class="seg"><button data-scheme="light dark">System</button><button data-scheme="light">Light</button><button data-scheme="dark">Dark</button></span>${kitflowTag("sb-kitflow")}</div>
<div id="sb-facts" class="sb-facts" hidden></div>
<div class="sb-body">
<section data-view="home">
${home}
<p class="xs faint">Built by kit/build.mjs at ${hhmm}. The next build replaces this page; edit the stories, not this file.</p>
</section>
<section data-view="checks" hidden>
${checksView}
</section>
<section data-view="decisions" hidden>
${decisionsView}
</section>
<section data-view="page" hidden><iframe id="sb-frame" title="Story"></iframe></section>
</div>
</div>
</div>
<div class="sb-scrim"></div>
<div id="sb-pal" class="sb-pal-wrap" hidden><div class="sb-pal" role="dialog" aria-modal="true" aria-label="Search"><label class="sb-q">${icon("search", "")}<input id="sb-q" type="text" placeholder="Search stories, checks and decisions" autocomplete="off" aria-label="Search stories, checks and decisions"><span class="kbd">esc</span></label><div id="sb-hits" class="sb-hits"></div><div class="sb-ft"><span><span class="kbd">↑</span> <span class="kbd">↓</span> move</span><span><span class="kbd">↵</span> open</span><span><span class="kbd">esc</span> close</span></div></div></div>
<script type="application/json" id="sb-data">${data}</script>
${runtime}
${client ? `<script>${client}</script>` : ""}
</body>
</html>
`;
}

function esc(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// Stories that are only a brief so far: stories/<slug>.brief.md with no src/flow-<slug>.html yet.
export function briefOnly(kitDir) {
  const dir = join(kitDir, "stories");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((n) => n.endsWith(".brief.md"))
    .map((n) => n.slice(0, -".brief.md".length))
    .filter((slug) => !existsSync(join(kitDir, "src", `flow-${slug}.html`)))
    .sort();
}

// A brief-only story's page, written like a src page (kit:type brief), so build.mjs builds it as it builds the
// others and the storybook opens it where the flow page will be. It shows the brief itself, rendered.
export function briefSource(kitDir, slug, { kitTitle = "Kit" } = {}) {
  const raw = readFileSync(join(kitDir, "stories", `${slug}.brief.md`), "utf8");
  const f = frontmatter(join(kitDir, "stories", `${slug}.brief.md`)) ?? {};
  const body = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
  const title = String(f.title ?? slug).trim();
  const status = String(f.status ?? "draft").trim();
  const version = String(f.version ?? "1").trim();
  const screens = (body.split(/^## Screens[^\n]*$/m)[1]?.split(/^## /m)[0] ?? "").split("\n").filter((l) => /^\d+\.\s/.test(l)).length;
  const checks = new Set(body.match(/\b[A-Z]{1,3}\d+\.\d+\b/g) ?? []).size;
  const open = (body.split(/^## Open[^\n]*$/m)[1]?.split(/^## /m)[0] ?? "").split("\n").filter((l) => /^\s*(?:[-*]|\d+\.)\s+/.test(l) && !/^\s*(?:[-*]|\d+\.)\s+approved?\b/i.test(l)).length;
  const metaTag = (name, value) => (value === "" ? "" : `<meta name="kit:${name}" content="${esc(value)}">\n`);
  const facts = [f.preset && `Preset ${f.preset}`, f.platform && `platform ${f.platform}`, Array.isArray(f.roles) && f.roles.length && `for ${f.roles.join(", ")}`, f.stores_data && `stores data: ${f.stores_data}`].filter(Boolean).join(" · ");
  const label = [`brief · v${version}`, f.number ? `story ${f.number}` : ""].filter(Boolean).join(" · ");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="kit:type" content="brief">
${metaTag("preset", String(f.preset ?? ""))}${metaTag("status", status)}${metaTag("version", version)}${metaTag("epic", issueList(f.epic).join(", "))}${metaTag("issues", issueList(f.issues).join(", "))}${metaTag("screens", String(screens))}${metaTag("checks", String(checks))}${metaTag("open", String(open))}<title>Brief · ${esc(title)}</title>
<style>/*KIT_CSS*/</style>
</head>
<body>
<!--KIT_ICONS-->
<div class="kit-bar">
  <a href="kit.html"><b>${esc(kitTitle)}</b></a><span class="chip line">${esc(label)}</span>
  <span class="grow"></span>
  <span class="seg"><button data-scheme="light dark">System</button><button data-scheme="light">Light</button><button data-scheme="dark">Dark</button></span>
</div>
<div class="page">
  <div class="flow-head"><h1>${esc(title)}</h1><span class="grow"></span><span class="chip line">brief, no screens yet</span><span class="chip ${TONE[status] ?? ""}">${esc(status)} · v${esc(version)}</span></div>
  <p class="lede xs mute">This story is a brief so far: no screens are drawn yet. ${status === "for approval" ? "Approve it, or say what to change, and the screens are drawn next." : "The screens are drawn once it is approved."}${facts ? ` ${esc(facts)}.` : ""}</p>
${markdown(body).replace(/(<h2 class="sec-hd">Story<\/h2>\n)<p>/, '$1<p class="story">')}
</div>
</body>
</html>
`;
}

// The little markdown a brief uses: ## headings, paragraphs, - and 1. lists, | tables |, **bold**, \`code\`.
// Links keep their words only, and a URL is shown as text, so the page stays self-contained.
export function markdown(md) {
  const inline = (t) =>
    esc(t)
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/`([^`]+)`/g, '<span class="mono">$1</span>')
      .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
      .replace(/:\/\//g, "&#58;//");
  const out = [];
  const lines = String(md).replace(/\r/g, "").split("\n");
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      out.push(h[1].length <= 2 ? `<h2 class="sec-hd">${inline(h[2])}</h2>` : `<h3>${inline(h[2])}</h3>`);
      i++;
      continue;
    }
    if (/^\s*\|/.test(line)) {
      const rows = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(lines[i++]);
      const cellsOf = (r) => r.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
      const body = rows.filter((r) => !/^\s*\|[\s:|-]+\|?\s*$/.test(r)).map(cellsOf);
      const [head, ...rest] = body;
      out.push(`<table class="tbl"><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${rest.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`);
      continue;
    }
    const list = line.match(/^(\s*)([-*]|\d+\.)\s+/);
    if (list) {
      const ordered = /\d/.test(list[2]);
      const itemsOut = [];
      while (i < lines.length && lines[i].trim()) {
        const m = lines[i].match(/^(\s*)([-*]|\d+\.)\s+(.*)$/);
        if (m && m[1].length <= list[1].length) itemsOut.push(m[3]);
        else if (itemsOut.length) itemsOut[itemsOut.length - 1] += `\n${lines[i].trim()}`;
        else break;
        i++;
      }
      const item = (t) => {
        const [first, ...sub] = t.split("\n");
        const subs = sub.map((x) => x.replace(/^([-*]|\d+\.)\s+/, "")).filter(Boolean);
        return `<li>${inline(first)}${subs.length ? `<ul>${subs.map((x) => `<li>${inline(x)}</li>`).join("")}</ul>` : ""}</li>`;
      };
      out.push(`<${ordered ? "ol" : "ul"}>${itemsOut.map(item).join("")}</${ordered ? "ol" : "ul"}>`);
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|\s*\||\s*(?:[-*]|\d+\.)\s)/.test(lines[i])) para.push(lines[i++].trim());
    if (!para.length) { out.push(`<p>${inline(lines[i++])}</p>`); continue; }
    out.push(`<p>${inline(para.join(" "))}</p>`);
  }
  return out.join("\n");
}

// The story's number: "flow N" in its header, else the brief's number:. Used for order, never shown as a name.
export function storyNumber(kitDir, slug, raw) {
  const head = (raw.match(/class="[^"]*\bflow-head\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i) || [])[1] ?? "";
  const fromHead = text(head).match(/\bflow (\d+)\b/i);
  if (fromHead) return Number(fromHead[1]);
  const brief = join(kitDir, "stories", `${slug}.brief.md`);
  const fromBrief = existsSync(brief) && readFileSync(brief, "utf8").match(/^number:\s*(\d+)/m);
  return fromBrief ? Number(fromBrief[1]) : null;
}
