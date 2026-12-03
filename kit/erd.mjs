// Kitflow data model diagrams. A flow writes its data model as a short list of things and links in
// <pre class="model">, and the build draws it as an SVG diagram (kit class .erd). Never ship it as text.
//
//   *Goal | start → end · one active | 1,0      a thing: name | one line about it | column,row  (* = the flow's key thing)
//   Household -> Goal : has                     a link: from -> to : how they relate
//
// Column and row are optional; without them a thing goes one column right of whatever links to it.

const BOX = { h: 56, minW: 150, rowGap: 84, minGap: 80, pad: 20 };
const textW = (str, px, bold = false) => Math.ceil(str.length * px * (bold ? 0.6 : 0.52));
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const unesc = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

export function parseModel(src) {
  const things = [];
  const links = [];
  const errors = [];
  for (const raw of unesc(src).split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const link = line.match(/^(.+?)\s*->\s*(.+?)\s*(?::\s*(.+))?$/);
    if (link && !line.includes("|")) { links.push({ from: link[1], to: link[2], label: link[3] || "" }); continue; }
    const [name, note = "", at = ""] = line.split("|").map((c) => c.trim());
    const pos = at.match(/^(\d+)\s*,\s*(\d+)$/);
    if (at && !pos) errors.push(`"${line}": position must be column,row`);
    const key = name.startsWith("*");
    things.push({ name: key ? name.slice(1).trim() : name, note, key, col: pos ? +pos[1] : undefined, row: pos ? +pos[2] : undefined });
  }
  const names = new Set(things.map((t) => t.name));
  for (const l of links) for (const end of [l.from, l.to]) if (!names.has(end)) errors.push(`link "${l.from} -> ${l.to}" names "${end}", which is not a thing in the model`);
  if (things.length < 2) errors.push("a data model needs at least two things");
  if (!links.length) errors.push("a data model needs at least one link saying how things relate");
  return { things, links, errors };
}

function place({ things, links }) {
  const depth = new Map(things.map((t) => [t.name, 0]));
  for (let i = 0; i < things.length; i++) for (const l of links) if (depth.has(l.from) && depth.has(l.to)) depth.set(l.to, Math.max(depth.get(l.to), depth.get(l.from) + 1));
  const used = new Set(things.filter((t) => t.col !== undefined).map((t) => `${t.col},${t.row}`));
  const placed = things.map((t) => ({ ...t }));
  for (const t of placed) {
    if (t.col !== undefined) continue;
    t.col = Math.min(depth.get(t.name), things.length);
    t.row = 0;
    while (used.has(`${t.col},${t.row}`)) t.row++;
    used.add(`${t.col},${t.row}`);
  }
  // Sizes come from the words, so text never spills out of a box or over a label; the diagram is drawn at 1:1 and never scaled.
  const cols = Math.max(...placed.map((t) => t.col)) + 1;
  const colW = Array.from({ length: cols }, (_, c) => Math.max(BOX.minW, ...placed.filter((t) => t.col === c).map((t) => Math.max(textW(t.name, 13, true), textW(t.note, 11)) + 24)));
  const colOf = new Map(placed.map((t) => [t.name, t.col]));
  const gapW = Array.from({ length: cols }, (_, c) => Math.max(BOX.minGap, ...links.filter((l) => Math.min(colOf.get(l.from), colOf.get(l.to)) === c && colOf.get(l.from) !== colOf.get(l.to)).map((l) => textW(l.label, 11) + 28)));
  const colX = colW.map((_, c) => BOX.pad + colW.slice(0, c).reduce((a, w, i) => a + w + gapW[i], 0));
  const at = new Map(placed.map((t) => [t.name, { ...t, w: colW[t.col], x: colX[t.col], y: BOX.pad + 10 + t.row * (BOX.h + BOX.rowGap) }]));
  return { at };
}

const mid = (b) => ({ x: b.x + b.w / 2, y: b.y + BOX.h / 2 });
const side = (b, s) => ({ top: { x: mid(b).x, y: b.y }, bottom: { x: mid(b).x, y: b.y + BOX.h }, left: { x: b.x, y: mid(b).y }, right: { x: b.x + b.w, y: mid(b).y } })[s];

const between = (a, b, c) => {
  if (a.row === b.row && c.row === a.row) return c.col > Math.min(a.col, b.col) && c.col < Math.max(a.col, b.col);
  if (a.col === b.col && c.col === a.col) return c.row > Math.min(a.row, b.row) && c.row < Math.max(a.row, b.row);
  return false;
};

// A link that would run through another box is an error the author fixes by moving a thing.
// An L-shaped link may bend either way; it only fails when both bends run through a box.
const hits = (c, p, q) => {
  const [x1, x2] = [Math.min(p.x, q.x), Math.max(p.x, q.x)], [y1, y2] = [Math.min(p.y, q.y), Math.max(p.y, q.y)];
  return x1 < c.x + c.w && x2 > c.x && y1 < c.y + BOX.h && y2 > c.y;
};
const bends = (a, b) => {
  const v = b.y > a.y ? "bottom" : "top", vIn = b.y > a.y ? "top" : "bottom";
  const h = b.x > a.x ? "right" : "left", hIn = b.x > a.x ? "left" : "right";
  const p1 = side(a, v), q1 = side(b, hIn), p2 = side(a, h), q2 = side(b, vIn);
  return [
    { vert: true, out: v, in: hIn, segs: [[p1, { x: p1.x, y: q1.y }], [{ x: p1.x, y: q1.y }, q1]] },
    { vert: false, out: h, in: vIn, segs: [[p2, { x: q2.x, y: p2.y }], [{ x: q2.x, y: p2.y }, q2]] },
  ];
};
const blocked = (at, a, b, bend) => [...at.values()].find((c) => c !== a && c !== b && bend.segs.some(([p, q]) => hits(c, p, q)));

function crossings(at, links) {
  const out = [];
  for (const l of links) {
    const a = at.get(l.from), b = at.get(l.to);
    if (!a || !b) continue;
    if (a.col === b.col && a.row === b.row) { out.push(`"${a.name}" and "${b.name}" sit in the same place`); continue; }
    if (a.row === b.row || a.col === b.col) {
      for (const c of at.values()) if (c !== a && c !== b && between(a, b, c)) out.push(`link "${l.from} -> ${l.to}" runs through "${c.name}"; move one of them to another column or row`);
      continue;
    }
    const stuck = bends(a, b).map((bend) => blocked(at, a, b, bend));
    if (stuck.every(Boolean)) out.push(`link "${l.from} -> ${l.to}" runs through "${stuck[0].name}"; move one of them to another column or row`);
  }
  return out;
}

export function checkModel(src) {
  const model = parseModel(src);
  if (model.errors.length) return model.errors;
  return crossings(place(model).at, model.links);
}


// Straight links first; each L-shaped link then takes the bend whose exit and entry sides are least used, so arrows don't share a side.
function edges(at, links) {
  const use = new Map();
  const take = (b, s) => use.set(`${b.name}:${s}`, (use.get(`${b.name}:${s}`) || 0) + 1);
  const used = (b, s) => use.get(`${b.name}:${s}`) || 0;
  const out = new Map();
  for (const l of links) {
    const a = at.get(l.from), b = at.get(l.to);
    if (a.row === b.row) {
      const [sa, sb] = b.x > a.x ? ["right", "left"] : ["left", "right"];
      const p = side(a, sa), q = side(b, sb);
      take(a, sa); take(b, sb);
      out.set(l, { d: `M${p.x} ${p.y} L${q.x} ${q.y}`, lx: (p.x + q.x) / 2, ly: p.y - 7, anchor: "middle" });
    } else if (a.col === b.col) {
      const [sa, sb] = b.y > a.y ? ["bottom", "top"] : ["top", "bottom"];
      const p = side(a, sa), q = side(b, sb);
      take(a, sa); take(b, sb);
      out.set(l, { d: `M${p.x} ${p.y} L${q.x} ${q.y}`, lx: p.x + 8, ly: (p.y + q.y) / 2 + 4, anchor: "start" });
    }
  }
  for (const l of links) {
    if (out.has(l)) continue;
    const a = at.get(l.from), b = at.get(l.to);
    const options = bends(a, b).filter((bend) => !blocked(at, a, b, bend));
    const cost = (bend) => used(a, bend.out) + used(b, bend.in);
    const bend = options.reduce((best, o) => (cost(o) < cost(best) ? o : best));
    const [[p, corner], [, q]] = bend.segs;
    take(a, bend.out); take(b, bend.in);
    out.set(l, { d: `M${p.x} ${p.y} L${corner.x} ${corner.y} L${q.x} ${q.y}`, lx: (bend.vert ? p.x : q.x) + 8, ly: (p.y + q.y) / 2 + 4, anchor: "start" });
  }
  return out;
}

export function sentence({ links }) {
  const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);
  const parts = links.map((l) => `${lower(l.from)} ${l.label || "links to"} ${lower(l.to)}`);
  return `Data model: ${parts.join("; ")}.`;
}

export function renderModel(src, id = "erd") {
  const errors = checkModel(src);
  if (errors.length) return { svg: "", errors };
  const model = parseModel(src);
  const { at } = place(model);
  const boxes = [...at.values()];
  const lines = edges(at, model.links);
  const labelEnd = model.links.filter((l) => l.label && lines.get(l).anchor === "start").map((l) => lines.get(l).lx + textW(l.label, 11));
  const w = Math.max(...boxes.map((b) => b.x + b.w), ...labelEnd) + BOX.pad;
  const h = Math.max(...boxes.map((b) => b.y)) + BOX.h + BOX.pad;
  const arrows = model.links.map((l) => {
    const e = lines.get(l);
    const label = l.label ? `<text class="e" x="${e.lx}" y="${e.ly}" text-anchor="${e.anchor}">${esc(l.label)}</text>` : "";
    return `<path d="${e.d}" marker-end="url(#${id}-arrow)"/>${label}`;
  });
  const thingBoxes = boxes.map((b) => `<g${b.key ? ' class="key"' : ""}><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${BOX.h}" rx="8"/><text class="t" x="${b.x + 12}" y="${b.y + 23}">${esc(b.name)}</text>${b.note ? `<text class="s" x="${b.x + 12}" y="${b.y + 42}">${esc(b.note)}</text>` : ""}</g>`);
  const svg = `<div class="erd-wrap"><svg class="erd" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(sentence(model))}">` +
    `<defs><marker id="${id}-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L8 4 L0 8 z"/></marker></defs>` +
    arrows.join("") + thingBoxes.join("") + `</svg></div>`;
  return { svg, errors: [] };
}

// Replaces every <pre class="model"> in a page with its diagram.
export function drawModels(html) {
  const errors = [];
  let n = 0;
  const page = html.replace(/<pre[^>]*class="[^"]*\bmodel\b[^"]*"[^>]*>([\s\S]*?)<\/pre>/gi, (_, src) => {
    const { svg, errors: e } = renderModel(src, `erd${n++ ? n : ""}`);
    errors.push(...e);
    return svg;
  });
  return { page, errors };
}

// A Mermaid flowchart for the markdown twin, so the model is a diagram on GitHub too.
export function mermaid(src) {
  const { things, links } = parseModel(src);
  const ids = new Map(things.map((t, i) => [t.name, `T${i}`]));
  const node = (t) => `  ${ids.get(t.name)}["${t.name}${t.note ? `<br/><small>${t.note}</small>` : ""}"]`;
  const edgeLine = (l) => `  ${ids.get(l.from)} -->${l.label ? `|${l.label}|` : ""} ${ids.get(l.to)}`;
  return ["```mermaid", "flowchart LR", ...things.map(node), ...links.filter((l) => ids.has(l.from) && ids.has(l.to)).map(edgeLine), "```"].join("\n");
}
