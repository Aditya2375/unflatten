// builds data/pages.json: synthetic "flattened" pages (positioned text lines,
// the way a PDF text extractor reports them) together with hand-specified gold
// structure. Everything is deterministic (seeded) so the file is reproducible.
// The pages are made up. There is no PDF parsing and no OCR anywhere in this repo.
import { writeFileSync } from "node:fs";

let seed = 20261129;
function rnd() { // mulberry32
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = (a) => a[Math.floor(rnd() * a.length)];

const NOUNS = ["tide table", "harbor gate", "ferry berth", "lock keeper", "cargo manifest", "signal lamp", "pilot boat", "dredging crew", "quay wall", "customs shed", "mooring line", "fuel barge"];
const VERBS = ["records", "inspects", "schedules", "clears", "reports", "signals", "audits", "repairs", "assigns", "closes"];
const TAILS = ["before the morning shift begins", "once the water level is confirmed", "during the second spring tide", "after the weekly safety review", "whenever the pilot requests a berth", "as long as the channel stays open", "so that late arrivals can be logged"];
function sentence() {
  return `The ${pick(NOUNS)} ${pick(VERBS)} each ${pick(NOUNS)} ${pick(TAILS)}.`;
}
const text = (n) => Array.from({ length: n }, sentence).join(" ");
const words = (n) => text(n).split(" ");

const PW = 612, PH = 792, M = 54;
const CW = (s) => s * 0.5;

class Page {
  constructor(id, kind, note) {
    this.id = id; this.kind = kind; this.note = note;
    this.boxes = []; this.order = []; this.furniture = []; this.headings = [];
    this.listItems = []; this.tables = [];
    this.docFail = false;
  }
  _box(t, x, y, size, bold) {
    const id = "b" + this.boxes.length;
    const jx = (rnd() - 0.5) * 1.0, jy = (rnd() - 0.5) * 1.6;
    const b = { id, x: +(x + jx).toFixed(1), y: +(y + jy).toFixed(1), w: +(t.length * CW(size)).toFixed(1), h: size, size, bold: !!bold, text: t };
    this.boxes.push(b);
    return b;
  }
  wrap(str, width, size) {
    const max = Math.floor(width / CW(size));
    const out = []; let line = "";
    for (const w of str.split(" ")) {
      if ((line + " " + w).trim().length > max) { out.push(line); line = w; } else line = (line + " " + w).trim();
    }
    if (line) out.push(line);
    return out;
  }
  heading(t, x, y, size, level, bold = true) {
    const b = this._box(t, x, y, size, bold);
    this.order.push(b.id); this.headings.push({ id: b.id, level });
    return y + size * 1.3 + 8;
  }
  para(str, x, y, width, size = 11) {
    for (const l of this.wrap(str, width, size)) { const b = this._box(l, x, y, size, false); this.order.push(b.id); y += size * 1.3; }
    return y + 8;
  }
  list(items, x, y, width, ordered = false, size = 11) {
    items.forEach((it, i) => {
      const mark = ordered ? `${i + 1}.` : "\u2022";
      const lines = this.wrap(it, width - 14, size);
      lines.forEach((l, j) => {
        const b = this._box(j === 0 ? `${mark} ${l}` : l, j === 0 ? x : x + 14, y, size, false);
        this.order.push(b.id); if (j === 0) this.listItems.push(b.id);
        y += size * 1.3;
      });
      y += 2;
    });
    return y + 6;
  }
  table(rows, anchors, y, size = 10, rowPitch = 17) {
    const cells = [];
    rows.forEach((row, r) => {
      row.forEach((c, ci) => {
        if (c === "" || c == null) return;
        const b = this._box(c, anchors[ci], y, size, r === 0);
        this.order.push(b.id); cells.push({ id: b.id, r, c: ci });
      });
      y += rowPitch;
    });
    this.tables.push({ cells });
    return y + 8;
  }
  furn(t, x, y, size = 8) {
    const b = this._box(t, x, y, size, false); this.furniture.push(b.id);
  }
  frame(label) {
    this.furn(`Harbor Authority Bulletin  |  ${label}`, M, 24, 8);
    this.furn(`Page ${1 + Math.floor(rnd() * 40)}`, PW / 2 - 20, PH - 36, 8);
  }
  done() {
    // heading level = rank of the heading style on this page (largest size = 1, bold-only at body size last)
    const sz = [...new Set(this.headings.map((h) => this.boxes.find((b) => b.id === h.id)).filter((b) => b.size > 12).map((b) => b.size))].sort((a, b) => b - a);
    for (const h of this.headings) { const b = this.boxes.find((x) => x.id === h.id); h.level = b.size > 12 ? 1 + sz.indexOf(b.size) : sz.length + 1; }
    const { id, kind, note } = this;
    return { id, kind, note, size: [PW, PH], boxes: this.boxes, gold: { order: this.order, furniture: this.furniture, headings: this.headings, listItems: this.listItems, tables: this.tables } };
  }
}

const cols = (n, gutter = 24) => { const w = (PW - 2 * M - gutter * (n - 1)) / n; return { w, xs: Array.from({ length: n }, (_, i) => M + i * (w + gutter)) }; };
const pages = [];
const P = (id, kind, note) => new Page(id, kind, note);

// --- single column ---
{ const p = P("s1", "single column", "one column, three heading levels"); p.frame("Notice");
  let y = 70; y = p.heading("Quay Operations Handbook", M, y, 22, 1);
  y = p.para(text(3), M, y, 504); y = p.heading("Berth rules", M, y, 15, 2); y = p.para(text(4), M, y, 504); y = p.para(text(2), M, y, 504);
  y = p.heading("Night shifts", M, y, 15, 2); p.para(text(3), M, y, 504); pages.push(p.done()); }
{ const p = P("s2", "single column", "long prose, no frame"); let y = 60;
  y = p.heading("Dredging Schedule", M, y, 20, 1); y = p.para(text(5), M, y, 504); y = p.para(text(5), M, y, 504); p.para(text(3), M, y, 504); pages.push(p.done()); }
{ const p = P("s3", "single column", "bulleted and numbered lists"); p.frame("Checklists"); let y = 70;
  y = p.heading("Gate Checklist", M, y, 20, 1); y = p.para(text(2), M, y, 504);
  y = p.list([text(1), text(1), "Confirm the channel marker is lit."], M, y, 504);
  y = p.heading("Steps", M, y, 15, 2);
  p.list([text(1), text(1), text(1)], M, y, 504, true); pages.push(p.done()); }

// --- two columns ---
{ const { w, xs } = cols(2); const p = P("t1", "two columns", "centered title spans the gutter, header and footer"); p.frame("Weekly");
  let y = p.heading("Tidewater Weekly Report", 190, 70, 20, 1);
  let a = p.para(text(5), xs[0], y, w), b = p.para(text(5), xs[1], y, w); // order: left then right
  pages.push(p.done()); }
{ const { w, xs } = cols(2); const p = P("t2", "two columns", "subheading inside each column"); p.frame("Review"); let y = 70;
  y = p.heading("Annual Review", M, y, 20, 1);
  let l = p.heading("Traffic", xs[0], y, 15, 2); l = p.para(text(4), xs[0], l, w);
  let r = p.heading("Costs", xs[1], y, 15, 2); r = p.para(text(4), xs[1], r, w); pages.push(p.done()); }
{ const { w, xs } = cols(2); const p = P("t3", "two columns", "short left-aligned title above the columns"); p.frame("Brief");
  const y = p.heading("Summary", M, 70, 18, 1); p.para(text(5), xs[0], y, w); p.para(text(4), xs[1], y, w); pages.push(p.done()); }
{ const { w, xs } = cols(2); const p = P("t4", "two columns", "uneven column lengths"); p.frame("Memo");
  const y = p.heading("Memo to Crews", 200, 70, 20, 1); p.para(text(7), xs[0], y, w); p.para(text(2), xs[1], y, w); pages.push(p.done()); }
{ const { w, xs } = cols(2); const p = P("t5", "two columns", "full-width caption between two two-column blocks"); p.frame("Figures");
  let y = p.heading("Channel Survey", 200, 70, 20, 1);
  p.para(text(3), xs[0], y, w); let yb = p.para(text(3), xs[1], y, w); const cy = yb + 14;
  const cap = p.wrap("Figure 1. Depth soundings taken across the main channel during the spring survey season.", 504, 10);
  let yy = cy; for (const l of cap) { const b = p._box(l, M, yy, 10, false); p.order.push(b.id); yy += 13; }
  yy += 14; p.para(text(3), xs[0], yy, w); p.para(text(3), xs[1], yy, w); pages.push(p.done()); }

// --- three columns ---
{ const { w, xs } = cols(3); const p = P("c1", "three columns", "newsletter"); p.frame("Newsletter");
  p.para(text(4), xs[0], 70, w); p.para(text(4), xs[1], 70, w); p.para(text(4), xs[2], 70, w); pages.push(p.done()); }
{ const { w, xs } = cols(3); const p = P("c2", "three columns", "title and three columns"); p.frame("Digest");
  const y = p.heading("Port Digest", 230, 70, 22, 1); p.para(text(5), xs[0], y, w); p.para(text(4), xs[1], y, w); p.para(text(5), xs[2], y, w); pages.push(p.done()); }

// --- sidebars ---
{ const p = P("sb1", "sidebar", "left sidebar 170 wide, main text right"); p.frame("Guide");
  let y = 70; y = p.heading("Pilot Guide", M, y, 20, 1);
  p.para(text(4), M, y, 170, 10); p.para(text(7), M + 194, y, 310); pages.push(p.done()); }
{ const p = P("sb2", "sidebar", "right sidebar 170 wide"); p.frame("Guide");
  let y = 70; y = p.heading("Berth Guide", M, y, 20, 1);
  p.para(text(7), M, y, 310); p.para(text(4), M + 334, y, 170, 10); pages.push(p.done()); }
{ const p = P("sb3", "sidebar", "left sidebar with a short list"); p.frame("Guide");
  let y = 70; y = p.heading("Crew Guide", M, y, 20, 1);
  const s = p.heading("Contacts", M, y, 13, 2);
  p.list([text(1), text(1)], M, s, 170, false, 10); p.para(text(6), M + 194, y, 310); pages.push(p.done()); }

// --- tables ---
{ const p = P("tb1", "table", "4-column table under a paragraph"); p.frame("Tables"); let y = 70;
  y = p.heading("Tide Table", M, y, 20, 1); y = p.para(text(2), M, y, 504);
  y = p.table([["Day", "High", "Low", "Range"], ["Mon", "4.2 m", "0.6 m", "3.6 m"], ["Tue", "4.4 m", "0.5 m", "3.9 m"], ["Wed", "4.1 m", "0.7 m", "3.4 m"], ["Thu", "3.9 m", "0.9 m", "3.0 m"]], [M, 190, 320, 440], y);
  p.para(text(2), M, y, 504); pages.push(p.done()); }
{ const p = P("tb2", "table", "3-column table between paragraphs"); let y = 60;
  y = p.heading("Berth Fees", M, y, 20, 1); y = p.para(text(2), M, y, 504);
  y = p.table([["Class", "Length", "Fee"], ["Small", "to 12 m", "40"], ["Medium", "to 30 m", "95"], ["Large", "to 60 m", "210"]], [M, 220, 380], y);
  y = p.heading("Notes", M, y, 15, 2); p.para(text(3), M, y, 504); pages.push(p.done()); }
{ const p = P("tb3", "table", "table with empty cells"); p.frame("Ledger"); let y = 70;
  y = p.heading("Ledger", M, y, 20, 1);
  y = p.table([["Item", "Count", "Unit", "Note"], ["Rope", "12", "coil", ""], ["Lamps", "", "each", "spare"], ["Buoys", "7", "", "red"], ["Chain", "30", "m", "tested"]], [M, 180, 290, 400], y);
  p.para(text(3), M, y, 504); pages.push(p.done()); }
{ const p = P("tb4", "table", "two tables with prose between"); let y = 60;
  y = p.heading("Duty Roster", M, y, 20, 1);
  y = p.table([["Shift", "Lead", "Crew"], ["Early", "Rao", "4"], ["Late", "Iyer", "3"], ["Night", "Shah", "2"]], [M, 200, 340], y);
  y = p.para(text(2), M, y, 504);
  y = p.table([["Gate", "Open", "Close"], ["A", "06:00", "18:00"], ["B", "07:00", "19:00"], ["C", "08:00", "20:00"]], [M, 200, 340], y);
  pages.push(p.done()); }

// --- mixed ---
{ const { w, xs } = cols(2); const p = P("m1", "mixed", "table inside the left column, prose in the right"); p.frame("Mixed");
  const y = p.heading("Dock Statistics", 200, 70, 20, 1);
  let l = p.para(text(2), xs[0], y, w);
  l = p.table([["Dock", "Boats", "Idle"], ["North", "14", "2"], ["South", "9", "4"], ["East", "11", "1"]], [xs[0], xs[0] + 90, xs[0] + 170], l);
  p.para(text(2), xs[0], l, w);
  p.para(text(7), xs[1], y, w); pages.push(p.done()); }
{ const { w, xs } = cols(2); const p = P("m2", "mixed", "two columns, then a full-width list"); p.frame("Mixed");
  let y = p.heading("Harbor Rules", M, 70, 20, 1);
  let a = p.para(text(3), xs[0], y, w); let b = p.para(text(3), xs[1], y, w);
  y = Math.max(a, b) + 6; y = p.heading("Required Gear", M, y, 15, 2); p.list([text(1), text(1), text(1)], M, y, 504); pages.push(p.done()); }
{ const p = P("m3", "mixed", "three heading levels, a list and a table"); p.frame("Manual"); let y = 70;
  y = p.heading("Lock Manual", M, y, 22, 1); y = p.heading("Operation", M, y, 16, 2); y = p.para(text(2), M, y, 504);
  y = p.heading("Daily checks", M, y, 13, 3); y = p.list([text(1), text(1)], M, y, 504);
  y = p.heading("Limits", M, y, 16, 2);
  p.table([["Gate", "Load", "Cycle"], ["Inner", "800 t", "12 min"], ["Outer", "950 t", "14 min"], ["Spare", "400 t", "9 min"]], [M, 200, 340], y); pages.push(p.done()); }

// --- adversarial (known weak spots, kept on purpose) ---
{ const { w, xs } = cols(2, 8); const p = P("a1", "adversarial", "two columns with an 8 pt gutter, narrower than the cut threshold"); p.frame("Dense"); // gutter of 8
  const y = p.heading("Dense Layout", 200, 70, 20, 1); p.para(text(5), xs[0], y, w); p.para(text(5), xs[1], y, w); pages.push(p.done()); }
{ const p = P("a2", "adversarial", "a poem set in three short columns looks like a table"); p.frame("Verse"); let y = 70;
  y = p.heading("Harbor Verse", M, y, 20, 1);
  const rows = [["low tide", "grey gulls", "salt wind"], ["slow boats", "rope creak", "cold dawn"], ["lamp lit", "wet stone", "far bell"], ["quiet bay", "tin roofs", "last ship"]];
  for (const r of rows) { r.forEach((c, i) => { const b = p._box(c, [M, 200, 340][i], y, 11, false); p.order.push(b.id); }); y += 18; }
  pages.push(p.done()); }
{ const p = P("a3", "adversarial", "section titles are bold at body size, no size cue"); p.frame("Plain"); let y = 70;
  y = p.heading("Rules of Use", M, y, 20, 1);
  y = p.heading("Entry", M, y, 11, 2); y = p.para(text(3), M, y, 504);
  y = p.heading("Exit", M, y, 11, 2); p.para(text(3), M, y, 504); pages.push(p.done()); }
{ const p = P("a4", "adversarial", "callout box in a right strip beside a body paragraph"); p.frame("Callout"); let y = 70;
  y = p.heading("Weather Notes", M, y, 20, 1); y = p.para(text(3), M, y, 504);
  const top = y; const l = p.para(text(5), M, top, 300);
  p.para("Remember: report any fog bank to the signal station at once.", M + 324, top, 180, 10);
  p.para(text(3), M, Math.max(l, top + 90), 504); pages.push(p.done()); }

writeFileSync(new URL("../data/pages.json", import.meta.url), JSON.stringify({ meta: { generator: "scripts/make-pages.mjs", seed: 20261129, page: [PW, PH], note: "hand-authored synthetic pages; gold structure specified by construction" }, pages }, null, 1) + "\n");
console.log(`data/pages.json: ${pages.length} pages, ${pages.reduce((n, p) => n + p.boxes.length, 0)} boxes`);

// --- stress set: randomly composed pages. the engine thresholds were frozen BEFORE this set was
// generated, so this set is the honest test of whether the hand-tuned rules generalise. ---
function randomPage(n) {
  const nc = pick([1, 2, 2, 3]);
  const gutter = 10 + Math.floor(rnd() * 24);
  const p = P("r" + String(n).padStart(2, "0"), `${nc} column${nc > 1 ? "s" : ""}`, nc > 1 ? `random layout, gutter ${gutter} pt` : "random layout, single column");
  p.gutter = gutter;
  if (rnd() < 0.6) p.frame("Stress");
  let y = 70;
  if (rnd() < 0.7) {
    const size = pick([18, 20, 22]); const t = pick(["Harbor Survey Results", "Annual Mooring Plan", "Signal Station Log", "Pilot Training Notes"]);
    const wd = t.length * size * 0.5;
    y = p.heading(t, rnd() < 0.5 ? M : (PW - wd) / 2, y, size, 1);
  }
  const { w, xs } = cols(nc, gutter);
  const y0 = y; let ymax = y0;
  for (let c = 0; c < nc; c++) {
    let yc = y0; const k = 1 + Math.floor(rnd() * 3);
    for (let i = 0; i < k; i++) {
      const kind = pick(["para", "para", "para", "list", "head", "table"]);
      if (kind === "para") yc = p.para(text(2 + Math.floor(rnd() * 3)), xs[c], yc, w);
      else if (kind === "list") yc = p.list([text(1), text(1)], xs[c], yc, w);
      else if (kind === "head") { yc = p.heading(pick(["Overview", "Schedule", "Findings", "Risks"]), xs[c], yc, 14, 2); yc = p.para(text(2), xs[c], yc, w); }
      else if (w >= 200) yc = p.table([["Item", "Qty", "Cost"], ["Rope", String(1 + Math.floor(rnd() * 9)), "12"], ["Lamp", String(1 + Math.floor(rnd() * 9)), "30"], ["Buoy", String(1 + Math.floor(rnd() * 9)), "48"]], [xs[c], xs[c] + w * 0.4, xs[c] + w * 0.75], yc);
      else yc = p.para(text(2), xs[c], yc, w);
    }
    ymax = Math.max(ymax, yc);
  }
  if (nc > 1 && rnd() < 0.4) p.para(text(2), M, ymax + 6, 504);
  return p.done();
}
const stress = Array.from({ length: 40 }, (_, i) => randomPage(i + 1));
writeFileSync(new URL("../data/stress.json", import.meta.url), JSON.stringify({ meta: { generator: "scripts/make-pages.mjs", seed: 20261129, note: "randomly composed pages; thresholds frozen before generation" }, pages: stress }, null, 1) + "\n");
console.log(`data/stress.json: ${stress.length} pages, ${stress.reduce((n, p) => n + p.boxes.length, 0)} boxes`);

// --- noisy set: the stress pages again, passed through the kind of damage real extractors do.
// body lines are sometimes split into two fragments, positions wobble by up to 2.5 pt in y,
// and widths are off by up to 12% (proportional fonts). the gold structure is carried through. ---
function perturb(src) {
  const page = JSON.parse(JSON.stringify(src));
  page.id = "n" + src.id.slice(1);
  page.note = src.note + ", noisy extraction";
  const protectedIds = new Set([...page.gold.headings.map((h) => h.id), ...page.gold.listItems, ...page.gold.furniture, ...page.gold.tables.flatMap((t) => t.cells.map((c) => c.id))]);
  const out = [], order = [];
  const ordSet = new Map();
  for (const b of page.boxes) {
    b.y = +(b.y + (rnd() - 0.5) * 5).toFixed(1);
    b.x = +(b.x + (rnd() - 0.5) * 2).toFixed(1);
    b.w = +(b.w * (0.88 + 0.24 * rnd())).toFixed(1);
    const words = b.text.split(" ");
    if (!protectedIds.has(b.id) && words.length >= 6 && rnd() < 0.18) {
      const k = Math.floor(words.length / 2);
      const left = words.slice(0, k).join(" "), rightT = words.slice(k).join(" ");
      const w1 = +(b.w * (left.length / b.text.length)).toFixed(1);
      const b2 = { ...b, id: b.id + "b", text: rightT, x: +(b.x + w1 + b.size * 0.5).toFixed(1), y: +(b.y + (rnd() - 0.5) * 0.8).toFixed(1), w: +(b.w - w1 - b.size * 0.5).toFixed(1) };
      out.push({ ...b, text: left, w: w1 }, b2);
      ordSet.set(b.id, [b.id, b2.id]);
    } else out.push(b);
  }
  page.boxes = out;
  page.gold.order = page.gold.order.flatMap((id) => ordSet.get(id) || [id]);
  return page;
}
const noisy = stress.map(perturb);
writeFileSync(new URL("../data/noisy.json", import.meta.url), JSON.stringify({ meta: { generator: "scripts/make-pages.mjs", seed: 20261129, note: "stress pages with split lines, 2.5 pt y wobble and 12% width error" }, pages: noisy }, null, 1) + "\n");
console.log(`data/noisy.json: ${noisy.length} pages, ${noisy.reduce((n, p) => n + p.boxes.length, 0)} boxes`);
