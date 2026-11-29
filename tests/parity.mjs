// behaviour locks. these pin the benchmark numbers the README and the site quote,
// the per-page claims the story depends on, and the failures we chose to keep.
import { readFileSync } from "node:fs";
import * as core from "../docs/core.js";

const load = (f) => JSON.parse(readFileSync(new URL(`../data/${f}.json`, import.meta.url), "utf8")).pages;
const SETS = { hand: load("pages"), stress: load("stress"), noisy: load("noisy") };

let failed = 0;
function ok(c, name) { if (!c) { failed++; console.error("FAIL " + name); } }
const r4 = (x) => Math.round(x * 1e4) / 1e4;

const per = {};
const agg = {};
for (const [set, pages] of Object.entries(SETS)) {
  per[set] = new Map(pages.map((p) => [p.id, { e: core.score(p, core.recover(p)), b: core.score(p, core.baseline(p)) }]));
  agg[set] = { engine: core.aggregate([...per[set].values()].map((x) => x.e)), baseline: core.aggregate([...per[set].values()].map((x) => x.b)) };
}

// ---- locked aggregates (the numbers in the README and the Leaderboard tab) ----
const LOCK = {
  hand:   { engine: { order: 0.992, furniture: 1, heading: 1, list: 1, table: 0.9583, overall: 0.9901 }, baseline: { order: 0.8814, furniture: 0.125, heading: 0.9593, list: 1, table: 0.75, overall: 0.7431 } },
  stress: { engine: { order: 0.9968, furniture: 1, heading: 1, list: 1, table: 0.975, overall: 0.9944 }, baseline: { order: 0.8439, furniture: 0.475, heading: 1, list: 1, table: 0.7, overall: 0.8038 } },
  noisy:  { engine: { order: 0.9376, furniture: 1, heading: 1, list: 1, table: 0.975, overall: 0.9825 }, baseline: { order: 0.8475, furniture: 0.475, heading: 1, list: 1, table: 0.7, overall: 0.8045 } },
};
for (const set of Object.keys(LOCK)) for (const m of ["engine", "baseline"]) for (const k of Object.keys(LOCK[set][m])) {
  ok(r4(agg[set][m][k]) === LOCK[set][m][k], `lock ${set}/${m}/${k}: got ${r4(agg[set][m][k])}, want ${LOCK[set][m][k]}`);
  console.log(`parity: ${set} ${m} ${k}=${r4(agg[set][m][k])}`);
}

// ---- the story: layout rules beat the naive dump where layout matters ----
for (const set of Object.keys(SETS)) {
  ok(agg[set].engine.order > agg[set].baseline.order, `${set}: engine reading order beats the baseline`);
  ok(agg[set].engine.table > agg[set].baseline.table, `${set}: engine table score beats the baseline`);
  ok(agg[set].engine.furniture > agg[set].baseline.furniture, `${set}: engine furniture score beats the baseline`);
}
// robustness gradient: noisy extraction hurts reading order, and the lock says by how much
ok(agg.noisy.engine.order < agg.stress.engine.order - 0.05, "noisy extraction costs the engine more than 5 points of reading order");
ok(agg.noisy.engine.order > agg.noisy.baseline.order, "...but it still beats the baseline");

// ---- per-page locks on the hand set ----
const hand = per.hand;
const perfect = ["s1", "s2", "s3", "t1", "t2", "t3", "t4", "t5", "c1", "sb1", "sb2", "sb3", "tb1", "tb2", "tb3", "tb4", "m1", "m2", "m3", "a3", "a4"];
for (const id of perfect) ok(core.METRICS.every((m) => hand.get(id).e[m] === 1), `hand ${id}: engine recovers every label exactly`);
// two columns, tables in a column, sidebars and callouts are the pages where the baseline loses reading order
for (const id of ["t1", "t2", "t3", "t4", "c1", "sb1", "sb2", "m1", "a4"]) ok(hand.get(id).e.order > hand.get(id).b.order, `hand ${id}: engine beats the baseline on reading order`);
// bold headings at body size: the size-only baseline misses them
ok(hand.get("a3").e.heading === 1 && hand.get("a3").b.heading === 0.5, "hand a3: bold-only headings found by the engine, missed by the size-only baseline");

// ---- documented failures, kept on purpose ----
ok(r4(hand.get("a1").e.order) === 0.8246, "hand a1 (8 pt gutter): reading order 0.8246, columns interleave");
ok(hand.get("a2").e.table === 0, "hand a2 (poem in three short columns): read as a table, table score 0");
ok(r4(hand.get("c2").e.order) === 0.9841, "hand c2 (title sits inside the middle column): title read after the left column");
const failing = [...hand].filter(([, v]) => core.METRICS.some((m) => v.e[m] < 0.999)).map(([id]) => id).sort();
ok(JSON.stringify(failing) === JSON.stringify(["a1", "a2", "c2"]), `exactly the documented hand pages lose points, got ${failing}`);

// ---- gold sanity: every gold id exists, order has no duplicates, furniture is outside the order ----
for (const [set, pages] of Object.entries(SETS)) for (const p of pages) {
  const ids = new Set(p.boxes.map((b) => b.id));
  ok(ids.size === p.boxes.length, `${set}/${p.id}: unique box ids`);
  const g = p.gold;
  ok(g.order.every((id) => ids.has(id)) && new Set(g.order).size === g.order.length, `${set}/${p.id}: gold order is unique and refers to real boxes`);
  ok(g.furniture.every((id) => ids.has(id) && !g.order.includes(id)), `${set}/${p.id}: furniture is outside the reading order`);
  ok(g.order.length + g.furniture.length === p.boxes.length, `${set}/${p.id}: every box is either ordered or furniture`);
}

// ---- a golden Markdown, so output formatting cannot drift silently ----
{
  const p = SETS.hand.find((x) => x.id === "m3");
  const md = core.toMarkdown(core.recover(p).blocks);
  ok(md.startsWith("# Lock Manual\n\n## Operation\n\n"), "m3 markdown opens with the h1 and h2");
  ok(md.includes("### Daily checks\n\n- "), "m3 markdown has an h3 followed by a bullet list");
  ok(md.endsWith("| Gate | Load | Cycle |\n| --- | --- | --- |\n| Inner | 800 t | 12 min |\n| Outer | 950 t | 14 min |\n| Spare | 400 t | 9 min |\n"), "m3 markdown ends with the exact table");
}

console.log(failed ? `parity: ${failed} FAILURES` : "parity: all locked behaviors hold");
process.exit(failed ? 1 : 0);
