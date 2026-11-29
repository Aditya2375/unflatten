// unit tests: every fixture is small enough to verify by hand.
import * as core from "../docs/core.js";

let failed = 0, n = 0;
function eq(a, b, name) { n++; const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) { failed++; console.error(`FAIL ${name}\n  got  ${x}\n  want ${y}`); } }
function near(a, b, name, eps = 1e-9) { n++; if (Math.abs(a - b) > eps) { failed++; console.error(`FAIL ${name}: got ${a}, want ${b}`); } }

const B = (id, x, y, w, size = 11, text = id, bold = false) => ({ id, x, y, w, h: size, size, bold, text });

// ---- orderScore: pairs kept in order ----
near(core.orderScore(["a", "b", "c"], ["a", "b", "c"]), 1, "order: identical");
near(core.orderScore(["c", "b", "a"], ["a", "b", "c"]), 0, "order: reversed");
near(core.orderScore(["b", "a", "c"], ["a", "b", "c"]), 2 / 3, "order: one adjacent swap keeps 2 of 3 pairs");
near(core.orderScore(["a", "c"], ["a", "b", "c"]), 1 / 3, "order: a dropped box counts against both its pairs (only a<c survives)");
near(core.orderScore([], []), 1, "order: empty is perfect");

// ---- toRows: half a line height ----
{
  const rows = core.toRows([B("r", 100, 10.8, 20), B("l", 10, 10, 20), B("below", 10, 30, 20)]);
  eq(rows.map((r) => r.items.map((b) => b.id)), [["l", "r"], ["below"]], "toRows: wobble inside half a line stays in one row, sorted left to right");
  const split = core.toRows([B("a", 10, 10, 20), B("b", 100, 17, 20)]);
  eq(split.length, 2, "toRows: 7 pt apart on 11 pt text is two rows");
}

// ---- xyCut ----
{
  const U = (id, x, y, w, h = 11) => ({ id, x, y, w, h });
  // two columns, 24 pt gutter, 3 lines each, rows aligned. column-major expected.
  const units = [U("L1", 50, 100, 200), U("R1", 274, 100, 200), U("L2", 50, 114, 200), U("R2", 274, 114, 200), U("L3", 50, 128, 200), U("R3", 274, 128, 200)];
  const leaves = core.xyCut(units);
  eq(leaves.flat().map((u) => u.id), ["L1", "L2", "L3", "R1", "R2", "R3"], "xyCut: columns are read one after the other");
  // a full-width line above the columns is read first
  const withTitle = [U("T", 50, 60, 424), ...units];
  eq(core.xyCut(withTitle).flat().map((u) => u.id), ["T", "L1", "L2", "L3", "R1", "R2", "R3"], "xyCut: spanning title first, then columns");
  // gutter narrower than the threshold is not a gutter
  const tight = [U("L1", 50, 100, 200), U("R1", 258, 100, 200), U("L2", 50, 114, 200), U("R2", 258, 114, 200)];
  eq(core.xyCut(tight).flat().map((u) => u.id), ["L1", "R1", "L2", "R2"], "xyCut: an 8 pt gap is not a column gutter, rows are read across");
  // single unit
  eq(core.xyCut([U("only", 0, 0, 10)]).flat().map((u) => u.id), ["only"], "xyCut: one unit");
}

// ---- findTables ----
{
  const mk = (rows, anchors, y0 = 100, pitch = 17) => rows.flatMap((r, ri) => r.map((t, ci) => (t === "" ? null : B(`c${ri}${ci}`, anchors[ci], y0 + ri * pitch, 5.5 * t.length, 10, t, ri === 0)))).filter(Boolean);
  const t3 = mk([["A", "B", "C"], ["1", "2", "3"], ["4", "5", "6"]], [50, 150, 250]);
  const r = core.findTables(t3);
  eq(r.tables.length, 1, "tables: 3x3 grid found");
  eq(r.tables[0].cells.map((c) => `${c.r}${c.c}`), ["00", "01", "02", "10", "11", "12", "20", "21", "22"], "tables: cell coordinates");
  eq(core.findTables(mk([["A", "B", "C"], ["1", "2", "3"]], [50, 150, 250])).tables.length, 0, "tables: two rows are not enough");
  const ragged = core.findTables(mk([["A", "B", "C"], ["1", "", "3"], ["4", "5", "6"]], [50, 150, 250]));
  eq(ragged.tables[0].cells.filter((c) => c.r === 1).map((c) => c.c), [0, 2], "tables: an empty cell keeps its column");
  // misaligned left edges break the table
  const bad = mk([["A", "B"], ["1", "2"], ["4", "5"]], [50, 150]); bad[3].x += 20;
  eq(core.findTables(bad).tables.length, 0, "tables: a cell off its anchor rejects the run");
  // prose inside the rectangle rejects it
  const noisy = [...t3, B("p", 120, 112, 90, 11, "prose in the middle")];
  eq(core.findTables(noisy).tables.length, 0, "tables: foreign text inside the rectangle rejects it");
  // wide boxes are never cells
  const wide = mk([["A", "B"], ["1", "2"], ["4", "5"]], [50, 300]).map((b) => ({ ...b, w: 200 }));
  eq(core.findTables(wide).tables.length, 0, "tables: boxes wider than 110 pt are prose, not cells");
}

// ---- bodySize, furniture, classify ----
{
  const bs = [B("t", 50, 60, 100, 20, "Title", true), B("p1", 50, 100, 400, 11, "x".repeat(70)), B("p2", 50, 114, 400, 11, "x".repeat(70)), B("f", 50, 780, 80, 8, "footer")];
  eq(core.bodySize(bs), 11, "bodySize: most characters win");
  eq([...core.findFurniture(bs, 792, 11)], ["f"], "furniture: small text in the bottom band");
  const big = [...bs.slice(0, 3), B("late", 50, 780, 80, 11, "body-size text low on the page")];
  eq([...core.findFurniture(big, 792, 11)], [], "furniture: body-size text in the band is kept");
  const ctx = { body: 11, furniture: new Set(), tableIds: new Set() };
  const c = core.classify([B("t", 50, 60, 100, 22, "Title"), B("s", 50, 90, 100, 15, "Section"), B("b", 50, 120, 100, 11, "Boldline", true), B("l", 50, 140, 100, 11, "- item"), B("x", 50, 160, 100, 11, "Ends with period.", true)], ctx);
  eq([...c.heads], [["t", 1], ["s", 2], ["b", 3]], "classify: level is the rank of the style, bold-only at body size is last");
  eq([...c.items], ["l"], "classify: bullet line is a list item");
}

// ---- scoring helpers ----
near(core.tableScore([{ cells: [{ id: "a", r: 0, c: 0 }, { id: "b", r: 0, c: 1 }] }], [{ cells: [{ id: "a", r: 0, c: 0 }, { id: "b", r: 0, c: 1 }] }]), 1, "tableScore: exact");
near(core.tableScore([], [{ cells: [{ id: "a", r: 0, c: 0 }] }]), 0, "tableScore: missed table is 0");
near(core.tableScore([{ cells: [{ id: "a", r: 0, c: 0 }] }], []), 0, "tableScore: false table is 0");
near(core.tableScore([], []), 1, "tableScore: nothing to find, nothing found");
near(core.tableScore([{ cells: [{ id: "a", r: 0, c: 0 }, { id: "b", r: 0, c: 1 }] }], [{ cells: [{ id: "a", r: 0, c: 1 }, { id: "b", r: 0, c: 0 }] }]), 0, "tableScore: swapped columns score nothing");

// ---- recover on a hand-built page ----
{
  const page = { id: "t", size: [612, 792], boxes: [
    B("h", 54, 70, 150, 20, "Title", true), B("a", 54, 100, 200, 11, "alpha one"), B("b", 54, 114, 200, 11, "alpha two"),
    B("c", 330, 100, 200, 11, "beta one"), B("d", 330, 114, 200, 11, "beta two"), B("f", 250, 770, 60, 8, "p 1")] };
  const r = core.recover(page);
  eq(r.order, ["h", "a", "b", "c", "d"], "recover: title, left column, right column, footer dropped");
  eq(r.furniture, ["f"], "recover: footer");
  eq(core.toMarkdown(r.blocks), "# Title\n\nalpha one alpha two\n\nbeta one beta two\n", "toMarkdown: heading and merged paragraphs");
  const base = core.baseline(page);
  eq(base.order, ["h", "a", "c", "b", "d", "f"], "baseline: reads across the columns");
}

// ---- metric plumbing ----
{
  const a = core.aggregate([{ order: 1, furniture: 1, heading: 1, list: 1, table: 1 }, { order: 0, furniture: 1, heading: 1, list: 1, table: 0 }]);
  near(a.order, 0.5, "aggregate: macro average"); near(a.overall, 0.8, "aggregate: overall is the mean of the five metrics");
}
{
  const md = core.toMarkdown([{ type: "table", rows: [["a|b", "c"], ["1", "2"]] }, { type: "list", ordered: true, items: ["x", "y"] }]);
  eq(md, "| a\\|b | c |\n| --- | --- |\n| 1 | 2 |\n\n1. x\n2. y\n", "toMarkdown: table pipes escaped, ordered list");
}

// determinism: two separate runs give identical output
{
  const page = { id: "d", size: [612, 792], boxes: [B("a", 54, 100, 200), B("b", 330, 100, 200), B("c", 54, 114, 200)] };
  eq(core.recover(page), core.recover(JSON.parse(JSON.stringify(page))), "recover is deterministic across separate calls");
}

console.log(failed ? `unit: ${failed} of ${n} FAILED` : `unit: all ${n} checks pass`);
process.exit(failed ? 1 : 0);
