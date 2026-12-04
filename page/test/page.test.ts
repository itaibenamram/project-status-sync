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
