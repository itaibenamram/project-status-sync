// A comment's markdown, shown safely: the text is escaped first, and only a fixed set of tags is added after.
// No raw HTML ever passes through, and links open only http(s) addresses. Everything stays inline, so the
// panel's six-line fold still works.

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const a = (href: string, text: string) => `<a href="${href}" rel="noopener noreferrer" target="_blank">${text}</a>`;

/** One line's inline marks, on text that is already escaped. Code spans are set aside so nothing inside them is touched. */
function inline(line: string): string {
  const kept: string[] = [];
  const keep = (html: string) => `\u0000${kept.push(html) - 1}\u0000`;
  let s = line.replace(/`([^`\n]+)`/g, (_, c) => keep(`<code>${c}</code>`));
  s = s.replace(/!?\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, t, u) => keep(a(u, t)));
  s = s.replace(/(^|[\s(])(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, (_, p, u) => p + keep(a(u, u)));
  s = s
    .replace(/\*\*([^\n]+?)\*\*/g, "<b>$1</b>")
    .replace(/(^|[^\w])__([^\n]+?)__(?!\w)/g, "$1<b>$2</b>")
    .replace(/(^|[^\w*])\*([^\s*][^*\n]*?)\*(?![\w*])/g, "$1<i>$2</i>")
    .replace(/(^|[^\w])_([^\s_][^_\n]*?)_(?!\w)/g, "$1<i>$2</i>")
    .replace(/~~([^\n]+?)~~/g, "<s>$1</s>");
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => kept[Number(i)]);
}

/** Markdown as safe inline HTML: bold, italic, strike, code, links, lists, headings, quotes and task boxes. */
export function md(text: string): string {
  const out: string[] = [];
  let fence = false;
  for (const raw of text.replace(/\u0000/g, "").split("\n")) {
    const line = esc(raw);
    if (/^\s*(```|~~~)/.test(raw)) {
      fence = !fence;
      continue;
    }
    if (fence) {
      out.push(`<code>${line}</code>`);
      continue;
    }
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^\s{0,3}#{1,6}\s+(.*?)\s*#*$/))) out.push(`<b>${inline(m[1])}</b>`);
    else if ((m = line.match(/^(\s*)[-*+]\s+\[( |x|X)\]\s+(.*)$/))) out.push(`${m[1]}${m[2] === " " ? "☐" : "☑"} ${inline(m[3])}`);
    else if ((m = line.match(/^(\s*)[-*+]\s+(.*)$/))) out.push(`${m[1]}• ${inline(m[2])}`);
    else if ((m = line.match(/^\s*&gt;\s?(.*)$/))) out.push(`<q>${inline(m[1])}</q>`);
    else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(raw)) out.push("");
    else out.push(inline(line));
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
