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

// Flow 3: the Tell row, and merged PRs in the panel.
const D3 = details as unknown as Record<string, Detail>;
const panelOf3 = (html: string) => html.slice(html.indexOf('<div class="ps-panel">'));
describe("telling one agent", () => {
  const owner = (n: number, reach: string[], extra: object = {}) =>
    panelOf3(renderStatus(status, NOW, { number: n, detail: D3[n], owner: true, token: true, reach, ...extra }));

  it("ends the owner's panel with a Tell row: one mark that opens a menu, a line and a send icon (H3.1)", () => {
    const p = owner(188, ["claude", "sunny", "grok"]);
    expect(p).toContain('<form class="tell" method="post" action="/itaibenamram/Personal-finance/188/tell">');
    expect(p).toMatch(/<details class="to"><summary aria-label="Who it is for"/);
    expect(p).toContain('name="text" maxlength="2000" required');
    expect(p).toMatch(/<button class="act" type="submit" aria-label="Send"/);
    expect(p.indexOf('class="tell"')).toBeGreaterThan(p.indexOf("Links"));
  });

  it("lists everyone the item reaches as a one-of choice, whoever has it picked and first, with no script (H3.2)", () => {
    const p = owner(176, ["sunny", "claude", "grok"]);
    const rows = [...p.matchAll(/<label class="mi"><input type="radio" name="to" value="(\w+)"( checked)?>/g)].map((m) => `${m[1]}${m[2] ?? ""}`);
    expect(rows).toEqual(["sunny checked", "claude", "grok"]);
    expect(text(p)).toContain("Sunny has it Claude Grok");
    expect(p).not.toContain("<script");
    const one = owner(123, ["grok"]);
    expect(one).not.toContain("<details");
    expect(one).toContain('<input type="hidden" name="to" value="grok">');
    expect(one).toContain('placeholder="Tell Grok…"');
  });

  it("has no Tell row for an item that reaches no one, a viewer who isn't the owner, or a page with no token (H3.7)", () => {
    expect(owner(188, [])).not.toContain('class="tell"');
    expect(panelOf3(renderStatus(status, NOW, { number: 188, detail: D3[188], owner: false, token: true, reach: ["claude"] }))).not.toContain('class="tell"');
    expect(panelOf3(renderStatus(status, NOW, { number: 188, detail: D3[188], owner: true, token: false, reach: ["claude"] }))).not.toContain('class="tell"');
  });

  it("shows who a sent line was for with an arrow and that agent's mark (H3.7)", () => {
    const d = { ...D3[176], comments: [{ who: "you", at: "2026-12-03T14:20:00Z", body: "Use the bank's date.", to: "sunny" }] };
    const p = panelOf3(renderStatus(status, NOW, { number: 176, detail: d }));
    expect(p).toMatch(/<b>You<\/b><span class="to"><svg[^>]*><use href="#i-arrow-right"\/><\/svg><span class="who" aria-label="Sunny"/);
  });
});

describe("a merged PR", () => {
  it("opens in the panel from Merged lately, with its checks, size and conversation, and no Tell row", () => {
    const home = renderStatus(status, NOW);
    expect(home).toContain('<a href="/itaibenamram/Personal-finance/183" class="t">Spending categories compare months</a>');
    const p = panelOf3(renderStatus(status, NOW, { number: 183, detail: D3[183], owner: true, token: true, reach: ["claude"] }));
    expect(text(p)).toContain("PR 183 · Merged 4 min ago");
    expect(text(p)).toContain("Checks all 2 green");
    expect(text(p)).toContain("9 files +310 added −44 removed");
    expect(text(p)).toContain("Rebased on main; the chart test is green again.");
    expect(p).not.toContain('class="tell"');
  });
});

// Flow 2: the ask on top of the panel.
import type { Ask } from "../src/deliver";

describe("an ask", () => {
  const D = details as unknown as Record<string, Detail>;
  const ask: Ask = {
    question: "Should the export include closed accounts?",
    options: [
      { label: "Only ones closed this year", meaning: "Adds the 4 accounts closed in 2025.", recommended: true },
      { label: "Yes, all of them", meaning: null, recommended: false },
    ],
    who: "claude", at: "2026-12-03T14:12:00Z", webhook: false,
  };
  const d: Detail = { ...D[184], waiting_on: "you", action: "answer", ask };
  const asked: Status = {
    ...status,
    needs_you: [{ ...status.work.items.find((r) => r.number === 184)!, title: ask.question, waiting_on: "you", action: "answer", note: "Claude asks", since: ask.at }],
  };
  const box = (o: object) => {
    const html = renderStatus(asked, NOW, { number: 184, detail: d, owner: true, token: true, ...o });
    return html.slice(html.indexOf('<div class="ask'), html.indexOf("</div>", html.indexOf('<div class="ask')));
  };

  it("is a needs-you row with the answer icon and the question as its title, opening its panel (H2.7)", () => {
    const html = renderStatus(asked, NOW);
    expect(html).toContain('<a href="/itaibenamram/Personal-finance/184" class="act need" aria-label="Answer PR 184"');
    expect(html).toContain('<use href="#i-ask"/>');
    expect(text(html)).toContain("Should the export include closed accounts? PR 184 · Claude asks · 12 min");
  });

  it("shows the question with a numbered row per option, the recommended one marked, and Something else (H2.7)", () => {
    const b = box({});
    expect(text(b)).toContain("Claude asks · 12 min ago Should the export include closed accounts?");
    expect(b).toContain('<form class="choices" method="post" action="/itaibenamram/Personal-finance/184/answer">');
    expect([...b.matchAll(/<button class="choice" type="submit" name="choice" value="(\d)"><span class="k">(\d)<\/span><span class="l">([^<]+)/g)].map((m) => m.slice(1))).toEqual([
      ["1", "1", "Only ones closed this year"], ["2", "2", "Yes, all of them"]]);
    expect(b).toContain('<span class="rec">Recommended</span>');
    expect(b).toContain('<span class="c">Adds the 4 accounts closed in 2025.</span>');
    expect(b).toContain('<input class="l" name="text" maxlength="2000" required placeholder="Something else…"');
    expect(b).not.toContain("<script");
  });

  it("marks the sent answer in ink and greys the rest, until the next refresh (H2.9)", () => {
    const b = box({ answered: { ask_at: ask.at, choice: 2, text: "Yes, all of them", at: "2026-12-03T14:23:00Z", delivered: null } });
    expect(b).toContain('class="ask done"');
    expect(b).toContain('<span class="choice off"><span class="k">1</span>');
    expect(b).toMatch(/<span class="choice sent"><span class="k"><svg[^>]*><use href="#i-check"\/><\/svg><\/span><span class="l">Yes, all of them/);
    expect(text(b)).toContain("Sent to PR 184 as you, 1 min ago");
    expect(b).not.toContain("<form");
    const typed = box({ answered: { ask_at: ask.at, choice: 0, text: "Ask me next week", at: "2026-12-03T14:23:00Z", delivered: true } });
    expect(text(typed)).toContain("Ask me next week");
    expect(text(typed)).toContain("Sent to PR 184 as you and to Claude");
    expect(text(box({ answered: { ask_at: ask.at, choice: 1, text: "x", at: "2026-12-03T14:23:00Z", delivered: false } }))).toContain("webhook wasn't reached");
    expect(box({ answered: { ask_at: "2026-12-01T00:00:00Z", choice: 1, text: "old", at: "2026-12-01T00:01:00Z", delivered: null } })).toContain("<form"); // an older ask's answer
  });

  it("has no answer box without a reply token or for someone who isn't the owner (H2.10)", () => {
    const noToken = box({ token: false });
    expect(text(noToken)).toContain("To answer here, give MERGE_TOKEN issues write");
    expect(noToken).not.toContain("<form");
    const other = box({ owner: false });
    expect(other).toContain('class="ask done"');
    expect(text(other)).toContain("Only the owner answers here");
    expect(other).not.toContain("<form");
  });

  it("says when GitHub refused, and keeps what was typed", () => {
    const b = box({ notSent: { status: 403, text: "Ask me next week" } });
    expect(text(b)).toContain("Not sent: GitHub said 403. Nothing was posted.");
    expect(b).toContain('value="Ask me next week"');
  });
});
