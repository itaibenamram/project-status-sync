// H1.1 to H1.7 on the page: the Worker renders the engine's own Status (tests/data/status.json).
import { describe, expect, it } from "vitest";
import fixture from "../../tests/data/status.json";
import { age, isBehind, renderEmpty, renderStatus, type Status } from "../src/render";

const status = fixture as unknown as Status;
const at = (iso: string) => new Date(iso);
const NOW = at("2026-12-03T14:24:00Z"); // two minutes after the refresh
const text = (html: string) => html.replace(/<style>[\s\S]*?<\/style>/, "").replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("the page", () => {
  const html = renderStatus(status, NOW);

  it("opens on how many things need you, oldest first, each with its one cobalt action (H1.1)", () => {
    expect(text(html)).toContain("3 things need you");
    const needs = [...html.matchAll(/class="act need" aria-label="([^"]+)"/g)].map((m) => m[1]);
    expect(needs).toEqual(["Decide on #131", "Merge PR 189", "Approve PR 174"]);
    expect(html.match(/class="need-bar"/g)).toHaveLength(3);
  });

  it("says Nothing needs you, calmly, when nothing does (H1.1)", () => {
    const calm = renderStatus({ ...status, needs_you: [] }, NOW);
    expect(text(calm)).toContain("Nothing needs you");
    expect(calm).toContain('class="mark calm"');
    expect(calm).not.toContain("act need");
  });

  it("marks who has each piece of work next (H1.2)", () => {
    const who = [...html.matchAll(/class="who[^"]*" aria-label="([^"]+)"/g)].map((m) => m[1]);
    expect(who).toEqual(["Claude", "Claude", "Sunny", "Claude", "Claude", "Claude", "Claude", "Sunny", "Grok"]);
    expect(html).toContain('<use href="#i-sparkles"/>');
    expect(text(html)).toContain("Sunny replied 27 min ago");
  });

  it("opens the work with counts, red checks as Fixing and quiet work after, before the rest (H1.3, H1.4)", () => {
    expect(text(html)).toContain("The work 3 stuck 6 moving");
    const states = [...html.matchAll(/class="state (\w+)"/g)].map((m) => m[1]);
    expect(states).toEqual(["fixing", "quiet", "quiet", "ready"]);
    expect(text(html)).toContain("PR 188 · a check is red");
    expect(text(html)).toContain("#39 · nothing for 2 days");
  });

  it("lists the latest merges, all of the week one tap away, and the app version (H1.5)", () => {
    expect(text(html)).toMatch(/Merged lately .*PR 183 · 4 min ago .*PR 181 · 3 h ago/);
    expect(html).toContain("All 4 this week");
    expect(html).toContain("https://github.com/itaibenamram/Personal-finance/pulls?q=is%3Apr%20is%3Amerged%20merged%3A%3E%3D2026-11-26");
    expect(text(html)).toContain("App 1.14.2");
  });

  it("shows each epic's done and in progress as numbers and a light bar (H1.6)", () => {
    expect(text(html)).toContain("#58 · 3 of 8 done · 2 in progress");
    expect(html).toContain('aria-label="3 of 8 done, 2 in progress, 3 to do"');
  });

  it("says when it changed and why, and warns when over an hour old with work open (H1.7)", () => {
    expect(html).toContain(`Updated 2 min ago<span class="ps-wide">, after PR 183 merged</span>`);
    expect(isBehind(status, NOW)).toBe(false);
    const late = at("2026-12-03T16:30:00Z");
    expect(text(renderStatus(status, late))).toContain("Last updated 2 h ago. The page may be behind.");
    expect(isBehind({ ...status, open_work: false }, late)).toBe(false);
  });

  it("escapes what people wrote", () => {
    const evil = { ...status, needs_you: [{ ...status.needs_you[0], title: '<img src=x onerror="alert(1)">' }] };
    const out = renderStatus(evil, NOW);
    expect(out).not.toContain("<img src=x");
    expect(out).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  });

  it("explains itself before the first refresh", () => {
    expect(text(renderEmpty("o/r"))).toContain("Nothing has been published for o/r");
  });

  it("speaks ages short", () => {
    expect(age("2026-12-03T14:24:00Z", NOW)).toBe("just now");
    expect(age("2026-12-03T13:44:00Z", NOW)).toBe("40 min");
    expect(age("2026-12-02T14:00:00Z", NOW)).toBe("1 day");
  });
});

// Flow 2: the detail panel, from the engine's own Details (tests/data/details.json).
import details from "../../tests/data/details.json";
import type { Detail } from "../src/render";

describe("the detail panel", () => {
  const D = details as unknown as Record<string, Detail>;
  const open = (n: number) => renderStatus(status, NOW, { number: n, detail: D[n] ?? null });
  const panelOf = (html: string) => html.slice(html.indexOf('<div class="ps-panel">'));

  it("opens beside the list with the open row marked in ink, a way back for the phone, and no script (H2.1)", () => {
    const html = open(188);
    expect(html).toContain('<div class="ps-wrap split">');
    expect(html).toContain('<div class="ps-split"><div class="ps-list">');
    expect(html.match(/class="item open"/g)).toHaveLength(1);
    expect(html).toMatch(/class="item open">.*?PR 188/s);
    expect(panelOf(html)).toContain('<a class="pn-back" href="/itaibenamram/Personal-finance">');
    expect(panelOf(html)).toContain('class="act ghost" href="/itaibenamram/Personal-finance" aria-label="Close"');
    expect(html).not.toContain("<script");
    expect(text(html)).toContain("3 things need you"); // the list is still there
  });

  it("makes every row and epic open its detail instead of GitHub", () => {
    const html = renderStatus(status, NOW);
    expect(html).toContain('<a href="/itaibenamram/Personal-finance/188" class="t">');
    expect(html).toContain('<a href="/itaibenamram/Personal-finance/58" class="t">');
    expect(html).toContain('href="https://github.com/itaibenamram/Personal-finance/pull/189" class="act need"'); // the action still acts on GitHub
  });

  it("heads a PR with its title, number, who has it, its state, and icons for GitHub and its Claude thread (H2.2)", () => {
    const p = panelOf(open(188));
    expect(text(p)).toContain("See what you spent at the same place before");
    expect(text(p)).toMatch(/PR 188 · Claude has it · 20 min\s+Fixing/);
    expect(p).toContain('href="https://github.com/itaibenamram/Personal-finance/pull/188" aria-label="Open PR 188 on GitHub"');
    expect(p).toContain('href="https://claude.ai/code/project/chan_01?thread=cmsg_02" aria-label="Open the Claude thread"');
    const mine = panelOf(open(174));
    expect(mine).toContain('class="act need" href="https://github.com/itaibenamram/Personal-finance/pull/174" aria-label="Approve PR 174"');
    expect(text(mine)).toContain("Needs you");
    expect(mine).not.toContain("Open the Claude thread");
  });

  it("lists each check with its icon and name, and the size (H2.3)", () => {
    const p = panelOf(open(188));
    expect(text(p)).toContain("Checks 1 of 4 red");
    expect([...p.matchAll(/class="ck (\w+)">.*?<\/svg>([^<]+)<span class="d">([^<]+)/g)].map((m) => m.slice(1))).toEqual([
      ["fail", "test · android", "4 min ago"],
      ["pass", "lint", "6 min ago"],
      ["pass", "kit", "6 min ago"],
      ["run", "deploy preview", "running"],
    ]);
    expect(text(p)).toContain("6 files +214 added −38 removed");
  });

  it("shows the latest comments with each speaker's mark and age, then the links (H2.4)", () => {
    const p = panelOf(open(188));
    expect(text(p)).toContain("Latest 4 of 4");
    expect([...p.matchAll(/class="hd"><b>([^<]+)<\/b>· ([^<]+)/g)].map((m) => `${m[1]} ${m[2]}`)).toEqual([
      "Claude 20 min ago", "Sunny 1 h ago", "You 3 h ago", "Claude 4 h ago"]);
    expect(p).not.toContain("Generated by");
    expect(p).not.toContain("replied on #176"); // the relay is left out
    expect(text(p)).toContain("Links Closes: Payee history for one place #169 Epic: The everyday Sunup app #58");
    expect(p).toContain('<a href="/itaibenamram/Personal-finance/58">');
    expect(text(panelOf(open(176)))).toContain("Mentioned by: See what you spent at the same place before PR 188");
  });

  it("lists an epic's sub-issues by state (H2.5)", () => {
    const p = panelOf(open(58));
    expect(text(p)).toContain("#58 · 3 of 8 done · 2 in progress");
    expect(text(p)).toMatch(/In progress 2 Payee history for one place #169 Sort movements, part 1b #171 To do 3 .*Done 3 /);
    expect(p).toContain('aria-label="3 of 8 done, 2 in progress, 3 to do"');
  });

  it("shows the row's own facts and GitHub when no detail is stored yet", () => {
    const p = panelOf(renderStatus(status, NOW, { number: 188, detail: null }));
    expect(text(p)).toContain("See what you spent at the same place before");
    expect(p).toContain('aria-label="Open PR 188 on GitHub"');
    expect(text(p)).toContain("No detail is stored for this one yet");
    const gone = panelOf(renderStatus(status, NOW, { number: 7, detail: null }));
    expect(gone).toContain('href="https://github.com/itaibenamram/Personal-finance/issues/7"');
  });

  it("escapes what people wrote", () => {
    const d = { ...D[188], comments: [{ who: "you", at: "2026-12-03T14:00:00Z", body: "<script>alert(1)</script>" }] };
    expect(panelOf(renderStatus(status, NOW, { number: 188, detail: d }))).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });
});
