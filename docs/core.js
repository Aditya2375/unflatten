// unflatten core: rule-based layout recovery over positioned text lines.
// Input: boxes {id,x,y,w,h,size,bold,text} (y grows downward, like a PDF viewer).
// Output: blocks in reading order, plus per-box labels used by the metrics.
// No network, no models, no PDF parsing. See README for the limits.

export const CFG = {
  gutterMin: 14,       // smallest empty vertical strip that counts as a column gutter (pt)
  cellMaxW: 110,       // a table cell is a short box
  tableMinRows: 3,
  marginBand: 0.06,    // header/footer bands, fraction of page height
  furnitureSize: 0.9,  // furniture is smaller than body text by this factor
  headingScale: 1.2,   // font size relative to body that marks a heading
  paraGap: 1.45,       // baseline gap (in line pitches) that ends a paragraph
};

const median = (a) => { const s = [...a].sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; };
// group items into text rows: same row when vertical centers differ by at most half a line height.
// returns rows top to bottom, items left to right inside a row.
export function toRows(items) {
  const s = items.slice().sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2) || a.x - b.x);
  const rows = [];
  for (const b of s) {
    const c = b.y + b.h / 2, last = rows[rows.length - 1];
    if (last && Math.abs(last.c - c) <= 0.5 * Math.min(b.h, last.minH)) { last.items.push(b); last.c = (last.c * (last.items.length - 1) + c) / last.items.length; last.minH = Math.min(last.minH, b.h); }
    else rows.push({ c, minH: b.h, items: [b] });
  }
  for (const r of rows) r.items.sort((a, b) => a.x - b.x);
  return rows;
}
const right = (b) => b.x + b.w;
const bottom = (b) => b.y + b.h;

export function bodySize(boxes) {
  // the most common font size, weighted by characters: body text dominates by volume
  const m = new Map();
  for (const b of boxes) m.set(b.size, (m.get(b.size) || 0) + b.text.length);
  let best = 0, bs = 0;
  for (const [s, n] of m) if (n > best) { best = n; bs = s; }
  return bs;
}

// ---- furniture: small text in the top or bottom band ----
export function findFurniture(boxes, pageH, body) {
  const band = pageH * CFG.marginBand;
  return new Set(boxes.filter((b) => (b.y < band || bottom(b) > pageH - band) && b.size < body * CFG.furnitureSize).map((b) => b.id));
}

// ---- tables: runs of >=3 rows, each row >=2 short boxes, aligned to shared column anchors ----
export function findTables(boxes) {
  const shorts = boxes.filter((b) => b.w <= CFG.cellMaxW);
  const rows = toRows(shorts).map((r) => ({ y: r.c, boxes: r.items }));
  const cand = rows.filter((r) => r.boxes.length >= 2);
  // group consecutive candidate rows with a small vertical pitch
  const runs = []; let cur = [];
  for (const r of cand) {
    const prev = cur[cur.length - 1];
    if (prev && r.y - prev.y <= 26) cur.push(r); else { if (cur.length) runs.push(cur); cur = [r]; }
  }
  if (cur.length) runs.push(cur);
  const tables = [];
  const taken = new Set();
  for (const run of runs) {
    if (run.length < CFG.tableMinRows) continue;
    const bs = run.flatMap((r) => r.boxes);
    // column anchors: cluster the left edges
    const xs = bs.map((b) => b.x).sort((a, b) => a - b);
    const anchors = [];
    for (const x of xs) { const a = anchors[anchors.length - 1]; if (a && x - a.sum / a.n <= 6) { a.sum += x; a.n++; } else anchors.push({ sum: x, n: 1 }); }
    const ax = anchors.map((a) => a.sum / a.n);
    // every row's boxes must sit on an anchor, and anchors must be reused by >=2 rows
    const used = ax.map(() => 0);
    let aligned = true;
    for (const b of bs) {
      let k = 0; for (let i = 1; i < ax.length; i++) if (Math.abs(ax[i] - b.x) < Math.abs(ax[k] - b.x)) k = i;
      if (Math.abs(ax[k] - b.x) > 6) aligned = false; used[k]++;
    }
    if (!aligned || ax.length > 8 || used.some((n) => n < 2)) continue;
    const x0 = Math.min(...bs.map((b) => b.x)), x1 = Math.max(...bs.map(right));
    const y0 = Math.min(...bs.map((b) => b.y)) - 2, y1 = Math.max(...bs.map(bottom)) + 2;
    // no other text may sit inside the table's rectangle
    const ids = new Set(bs.map((b) => b.id));
    if (boxes.some((o) => !ids.has(o.id) && o.x < x1 && right(o) > x0 && o.y < y1 && bottom(o) > y0)) continue;
    const cells = [];
    for (let ri = 0; ri < run.length; ri++) for (const b of run[ri].boxes) {
      let k = 0; for (let i = 1; i < ax.length; i++) if (Math.abs(ax[i] - b.x) < Math.abs(ax[k] - b.x)) k = i;
      cells.push({ id: b.id, r: ri, c: k });
    }
    cells.sort((a, b) => a.r - b.r || a.c - b.c);
    for (const c of cells) taken.add(c.id);
    tables.push({ cells, x: x0, y: y0, w: x1 - x0, h: y1 - y0, anchors: ax });
  }
  return { tables, taken };
}

// ---- reading order: XY-cut that tries the vertical (column) cut first ----
// units are {x,y,w,h,ref}; a table is one unit so its columns never become page columns.
export function xyCut(units, out = []) {
  if (units.length <= 1) { out.push(units.slice()); return out; }
  const v = cuts(units, "x", "w", CFG.gutterMin, false);
  if (v) { for (const g of v) xyCut(g, out); return out; }
  // horizontal: cut only at the single widest gap. cutting at every gap would slice
  // side-by-side columns into rows that share a baseline and interleave them.
  const h = cuts(units, "y", "h", 0.5, true);
  if (h) { for (const g of h) xyCut(g, out); return out; }
  out.push(toRows(units).flatMap((r) => r.items));
  return out;
}
function cuts(units, pos, len, minGap, widestOnly) {
  const s = units.slice().sort((a, b) => a[pos] - b[pos]);
  let groups = [[s[0]]]; let reach = s[0][pos] + s[0][len];
  const gaps = [];
  for (let i = 1; i < s.length; i++) {
    const gap = s[i][pos] - reach;
    if (gap >= minGap) { groups.push([s[i]]); gaps.push(gap); } else groups[groups.length - 1].push(s[i]);
    reach = Math.max(reach, s[i][pos] + s[i][len]);
  }
  if (groups.length < 2) return null;
  if (widestOnly) {
    const k = gaps.indexOf(Math.max(...gaps));
    groups = [groups.slice(0, k + 1).flat(), groups.slice(k + 1).flat()];
  }
  return groups;
}

// ---- headings, lists ----
const LIST_RE = /^(?:[\u2022\-*]|\d{1,2}[.)])\s+/;
export function classify(boxes, ctx) {
  const body = ctx.body;
  const sizes = [...new Set(boxes.filter((b) => b.size >= body * CFG.headingScale).map((b) => Math.round(b.size)))].sort((a, b) => b - a);
  const heads = new Map();
  for (const b of boxes) {
    if (ctx.furniture.has(b.id) || ctx.tableIds.has(b.id)) continue;
    if (b.size >= body * CFG.headingScale && b.text.length < 70) heads.set(b.id, 1 + sizes.indexOf(Math.round(b.size)));
    else if (b.bold && b.size >= body && b.text.length < 60 && !/[.:;,]$/.test(b.text) && !LIST_RE.test(b.text)) heads.set(b.id, sizes.length + 1);
  }
  const items = new Set(boxes.filter((b) => !ctx.furniture.has(b.id) && !ctx.tableIds.has(b.id) && !heads.has(b.id) && LIST_RE.test(b.text)).map((b) => b.id));
  return { heads, items };
}

// ---- the whole pipeline ----
export function recover(page) {
  const boxes = page.boxes, H = page.size[1];
  const body = bodySize(boxes);
  const furniture = findFurniture(boxes, H, body);
  const live = boxes.filter((b) => !furniture.has(b.id));
  const { tables, taken } = findTables(live);
  const tableIds = taken;
  const { heads, items } = classify(live, { body, furniture, tableIds });
  const units = [];
  for (const b of live) if (!tableIds.has(b.id)) units.push({ x: b.x, y: b.y, w: b.w, h: b.h, ref: b });
  tables.forEach((t, i) => units.push({ x: t.x, y: t.y, w: t.w, h: t.h, ref: { table: i } }));
  const leaves = xyCut(units);
  const order = [], blocks = [];
  // paragraphs are merged over the whole ordered stream (not per cut), so a block that
  // the cutter split between two lines still reads as one paragraph.
  let para = null, prev = null;
  const reset = () => { para = null; prev = null; };
  for (const u of leaves.flat()) {
    if (u.ref.table !== undefined) {
      const t = tables[u.ref.table];
      blocks.push({ type: "table", rows: tableGrid(t, live) });
      for (const c of t.cells) order.push(c.id);
      reset(); continue;
    }
    const b = u.ref; order.push(b.id);
    if (heads.has(b.id)) { blocks.push({ type: "heading", level: heads.get(b.id), text: b.text, id: b.id }); reset(); continue; }
    const dy = prev ? b.y - prev.y : 0;
    const sameRow = prev && Math.abs(dy) < 0.5 * b.size && b.x > prev.x;
    const nextLine = prev && dy > 0 && dy < b.size * 1.3 * CFG.paraGap;
    if (items.has(b.id)) {
      const tail = blocks[blocks.length - 1];
      const text = b.text.replace(LIST_RE, "");
      if (tail && tail.type === "list" && prev && nextLine) { tail.items.push(text); tail.x = b.x; }
      else if (tail && tail.type === "list" && prev && sameRow) tail.items[tail.items.length - 1] += " " + b.text;
      else blocks.push({ type: "list", ordered: /^\d/.test(b.text), items: [text], x: b.x });
      para = null; prev = b; continue;
    }
    const tail = blocks[blocks.length - 1];
    if (tail && tail.type === "list" && prev && (sameRow || (nextLine && b.x > tail.x + 6))) { tail.items[tail.items.length - 1] += " " + b.text; prev = b; continue; }
    if (para && prev && (sameRow || (nextLine && Math.abs(b.x - para.x) < 6 && b.size === prev.size))) para.text += " " + b.text;
    else { para = { type: "paragraph", text: b.text, x: b.x }; blocks.push(para); }
    prev = b;
  }
  return { order, furniture: [...furniture], headings: [...heads].map(([id, level]) => ({ id, level })), listItems: [...items], tables: tables.map((t) => ({ cells: t.cells })), blocks };
}

function tableGrid(t, boxes) {
  const byId = new Map(boxes.map((b) => [b.id, b]));
  const nr = Math.max(...t.cells.map((c) => c.r)) + 1, nc = t.anchors.length;
  const g = Array.from({ length: nr }, () => Array(nc).fill(""));
  for (const c of t.cells) g[c.r][c.c] = byId.get(c.id).text;
  return g;
}

// ---- naive baseline: what a plain text dump gives you ----
// lines sorted top to bottom, then left to right inside a row. no columns, no tables, no furniture.
// headings use the same size rule as the real pipeline (without its bold branch) so the comparison is about layout, not typography.
export function baseline(page) {
  const order = toRows(page.boxes).flatMap((r) => r.items.map((b) => b.id));
  const body = bodySize(page.boxes);
  const live = page.boxes;
  const sizes = [...new Set(live.filter((b) => b.size >= body * CFG.headingScale).map((b) => Math.round(b.size)))].sort((a, b) => b - a);
  const headings = live.filter((b) => b.size >= body * CFG.headingScale && b.text.length < 70).map((b) => ({ id: b.id, level: 1 + sizes.indexOf(Math.round(b.size)) }));
  const listItems = live.filter((b) => LIST_RE.test(b.text)).map((b) => b.id);
  return { order, furniture: [], headings, listItems, tables: [] };
}

// ---- metrics ----
function f1(pred, gold) {
  const P = new Set(pred), G = new Set(gold);
  let tp = 0; for (const x of P) if (G.has(x)) tp++;
  if (P.size === 0 && G.size === 0) return 1;
  const p = P.size ? tp / P.size : 0, r = G.size ? tp / G.size : 0;
  return p + r ? (2 * p * r) / (p + r) : 0;
}
// fraction of gold box pairs that the output keeps in the same relative order (missing boxes count against it)
export function orderScore(predOrder, goldOrder) {
  const pos = new Map(predOrder.map((id, i) => [id, i]));
  let ok = 0, total = 0;
  for (let i = 0; i < goldOrder.length; i++) for (let j = i + 1; j < goldOrder.length; j++) {
    total++;
    const a = pos.get(goldOrder[i]), b = pos.get(goldOrder[j]);
    if (a !== undefined && b !== undefined && a < b) ok++;
  }
  return total ? ok / total : 1;
}
export function tableScore(predTables, goldTables) {
  const key = (t, i) => t.cells.map((c) => `${i}:${c.r}:${c.c}:${c.id}`);
  const pred = [], gold = [];
  const used = new Set();
  goldTables.forEach((g, gi) => {
    const gset = new Set(g.cells.map((c) => c.id));
    let best = -1, bo = 0;
    predTables.forEach((p, pi) => { if (used.has(pi)) return; const o = p.cells.filter((c) => gset.has(c.id)).length; if (o > bo) { bo = o; best = pi; } });
    gold.push(...key(g, gi));
    if (best >= 0) { used.add(best); pred.push(...key(predTables[best], gi)); }
  });
  predTables.forEach((p, pi) => { if (!used.has(pi)) pred.push(...key(p, "x" + pi)); });
  return f1(pred, gold);
}
export function score(page, res) {
  const g = page.gold;
  return {
    order: orderScore(res.order, g.order),
    furniture: f1(res.furniture, g.furniture),
    heading: f1(res.headings.map((h) => `${h.id}:${h.level}`), g.headings.map((h) => `${h.id}:${h.level}`)),
    list: f1(res.listItems, g.listItems),
    table: tableScore(res.tables, g.tables),
  };
}
export const METRICS = ["order", "furniture", "heading", "list", "table"];
export function aggregate(scores) {
  const out = {};
  for (const m of METRICS) out[m] = scores.reduce((s, x) => s + x[m], 0) / scores.length;
  out.overall = METRICS.reduce((s, m) => s + out[m], 0) / METRICS.length;
  return out;
}

// ---- markdown ----
export function toMarkdown(blocks) {
  const out = [];
  for (const b of blocks) {
    if (b.type === "heading") out.push("#".repeat(Math.min(b.level, 6)) + " " + b.text);
    else if (b.type === "paragraph") out.push(b.text);
    else if (b.type === "list") out.push(b.items.map((t, i) => (b.ordered ? `${i + 1}. ` : "- ") + t).join("\n"));
    else if (b.type === "table") {
      const esc = (s) => s.replace(/\|/g, "\\|");
      const row = (r) => "| " + r.map(esc).join(" | ") + " |";
      out.push([row(b.rows[0]), "|" + b.rows[0].map(() => " --- ").join("|") + "|", ...b.rows.slice(1).map(row)].join("\n"));
    }
  }
  return out.join("\n\n") + "\n";
}
