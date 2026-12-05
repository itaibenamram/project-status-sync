import { describe, expect, it } from "vitest";
import { md } from "../src/md";

describe("a comment's markdown (H2.4)", () => {
  it("shows bold, italic, strike and code", () => {
    expect(md("**Verdict:** Approve `kit/a_b.md`, *really* ~~no~~")).toBe(
      "<b>Verdict:</b> Approve <code>kit/a_b.md</code>, <i>really</i> <s>no</s>");
  });

  it("turns links and bare addresses into links, http and https only", () => {
    expect(md("on [PR 211](https://github.com/o/r/pull/211) (see https://a.example/x_y).")).toBe(
      'on <a href="https://github.com/o/r/pull/211" rel="noopener noreferrer" target="_blank">PR 211</a> ' +
      '(see <a href="https://a.example/x_y" rel="noopener noreferrer" target="_blank">https://a.example/x_y</a>).');
    expect(md("[x](javascript:alert(1))")).not.toContain("<a");
  });

  it("shows lists, task boxes, headings, quotes and code blocks inline", () => {
    expect(md("## Why\n- one\n- [ ] two\n- [x] three\n> said\n```ts\nconst a = **1**;\n```")).toBe(
      "<b>Why</b>\n• one\n☐ two\n☑ three\n<q>said</q>\n<code>const a = **1**;</code>");
  });

  it("never lets HTML through", () => {
    const out = md('<img src=x onerror=alert(1)> **<script>x</script>** [a"b](https://x.example/"onmouseover="y)');
    expect(out).not.toMatch(/<(img|script)/);
    expect(out).not.toMatch(/"onmouseover=/);
    expect(out).toContain("&lt;script&gt;");
  });

  it("leaves snake_case and lone stars alone", () => {
    expect(md("status_sync_file and 2 * 3 * 4")).toBe("status_sync_file and 2 * 3 * 4");
  });
});
