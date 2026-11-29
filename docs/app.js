import { DATA } from "./data.js";
import * as core from "./core.js";

const SETS = { hand: DATA.hand.pages, stress: DATA.stress.pages, noisy: DATA.noisy.pages };
const ALL = Object.entries(SETS).flatMap(([set, pages]) => pages.map((p) => ({ p, set })));
const byId = new Map(ALL.map((x) => [x.p.id, x]));

// precompute every page under both methods
const run = new Map();
for (const { p } of ALL) {
  const e = core.recover(p), b = core.baseline(p);
  run.set(p.id, { engine: e, baseline: b, se: core.score(p, e), sb: core.score(p, b) });
}
const agg = (set, m) => core.aggregate(SETS[set].map((p) => run.get(p.id)[m === "engine" ? "se" : "sb"]));

const $ = (sel) => document.querySelector(sel);
const NS = "http://www.w3.org/2000/svg";
const pct = (x) => (x * 100).toFixed(1) + "%";

// tiny DOM builder: everything dynamic goes through textContent
function h(tag, attrs = {}, ...kids) {
  const el = tag.startsWith("svg:") ? document.createElementNS(NS, tag.slice(4)) : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") el.setAttribute("class", v);
    else if (k === "text") el.textContent = v;
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat(9)) if (kid !== null && kid !== undefined) el.append(kid);
  return el;
}
function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }
function into(sel, ...kids) { const el = $(sel); clear(el); el.append(...kids.flat(9)); return el; }

// ---- Pages tab ----
const state = { id: ALL[0].p.id, view: "engine" };

function labelsFor(page, view) {
  const src = view === "gold" ? page.gold : run.get(page.id)[view];
  const lab = new Map();
  const tableIds = new Set((src.tables || []).flatMap((t) => t.cells.map((c) => c.id)));
  for (const b of page.boxes) lab.set(b.id, "body");
  for (const id of src.listItems) lab.set(id, "list");
  for (const hd of src.headings) lab.set(hd.id, "heading");
  for (const id of tableIds) lab.set(id, "cell");
  for (const id of src.furniture) lab.set(id, "furniture");
  return { lab, order: src.order };
}

function drawPage() {
  const { p: page, set } = byId.get(state.id);
  const r = run.get(page.id);
  const shown = labelsFor(page, state.view);
  const gold = labelsFor(page, "gold").lab;
  const rank = new Map(shown.order.map((id, i) => [id, i + 1]));
  const svg = h("svg:svg", { class: "sheet", viewBox: `0 0 ${page.size[0]} ${page.size[1]}`, role: "img", "aria-label": `page ${page.id}, ${state.view} view` });
  for (const b of page.boxes) {
    const cls = shown.lab.get(b.id);
    const wrong = state.view !== "gold" && cls !== gold.get(b.id);
    const rect = h("svg:rect", { class: `bx ${cls}${wrong ? " miss" : ""}`, x: b.x, y: b.y, width: b.w, height: b.h * 1.05 }, h("svg:title", { text: `${b.id}: ${b.text}` }));
    svg.append(rect);
    if (rank.has(b.id)) svg.append(h("svg:text", { class: "num", x: b.x - 2, y: b.y + b.h * 0.85, "text-anchor": "end" }, document.createTextNode(String(rank.get(b.id)))));
  }
  into("#sheet-host", svg);

  const s = state.view === "baseline" ? r.sb : r.se;
  into("#p-scores", state.view === "gold" ? [h("span", { class: "chip", text: "gold structure" })] : core.METRICS.map((m) => h("span", { class: "chip", text: `${m} ${pct(s[m])}` })));
  $("#p-note").textContent = `${page.id} (${set} set): ${page.kind}. ${page.note}.`;
  if (state.view === "baseline") $("#p-md").textContent = r.baseline.order.map((id) => page.boxes.find((b) => b.id === id).text).join("\n");
  else if (state.view === "engine") $("#p-md").textContent = core.toMarkdown(r.engine.blocks);
  else $("#p-md").textContent = "(gold labels are drawn on the page; Markdown is produced by the engine view)";
  for (const btn of document.querySelectorAll("#view-seg button")) btn.classList.toggle("on", btn.dataset.view === state.view);
  $("#p-select").value = state.id;
}

function initPages() {
  const sel = $("#p-select");
  for (const [set, label] of [["hand", "Hand set"], ["stress", "Stress set"], ["noisy", "Noisy set"]]) {
    const g = h("optgroup", { label });
    for (const p of SETS[set]) g.append(h("option", { value: p.id, text: `${p.id} - ${p.kind}: ${p.note}` }));
    sel.append(g);
  }
  sel.addEventListener("change", () => { state.id = sel.value; setHash(); drawPage(); });
  for (const btn of document.querySelectorAll("#view-seg button")) btn.addEventListener("click", () => { state.view = btn.dataset.view; drawPage(); });
}

// ---- Leaderboard ----
function aggTable(sel, set) {
  const head = h("tr", {}, h("th", { text: "Method" }), ...[...core.METRICS, "overall"].map((m) => h("th", { text: m })));
  const e = agg(set, "engine"), b = agg(set, "baseline");
  const row = (name, a, other) => h("tr", {}, h("td", { text: name }), ...[...core.METRICS, "overall"].map((m) => h("td", { class: a[m] > other[m] + 1e-9 ? "best" : "", text: pct(a[m]) })));
  const t = $(sel);
  clear(t.querySelector("thead")); clear(t.querySelector("tbody"));
  t.querySelector("thead").append(head);
  t.querySelector("tbody").append(row("Engine", e, b), row("Baseline (top-to-bottom dump)", b, e));
}
function initLeaderboard() {
  aggTable("#agg-hand", "hand");
  aggTable("#agg-stress", "stress");
  aggTable("#agg-noisy", "noisy");
  const tb = $("#losses tbody"); clear(tb);
  for (const { p, set } of ALL) {
    const r = run.get(p.id);
    for (const m of core.METRICS) if (r.se[m] < 0.995) tb.append(h("tr", {}, h("td", {}, h("a", { href: `#pages/${p.id}`, text: p.id })), h("td", { text: set }), h("td", { text: p.note }), h("td", { text: m }), h("td", { class: "bad", text: pct(r.se[m]) }), h("td", { text: pct(r.sb[m]) })));
  }
}

// ---- routing ----
function setHash() { history.replaceState(null, "", `#pages/${state.id}`); }
function route() {
  const [tab, arg] = (location.hash.slice(1) || "pages").split("/");
  const name = ["pages", "leaderboard", "method"].includes(tab) ? tab : "pages";
  if (name === "pages" && arg && byId.has(arg)) state.id = arg;
  for (const a of document.querySelectorAll("nav .tab")) a.classList.toggle("on", a.dataset.tab === name);
  for (const s of document.querySelectorAll(".panel")) s.classList.toggle("hidden", s.id !== `tab-${name}`);
  if (name === "pages") drawPage();
}

initPages();
initLeaderboard();
addEventListener("hashchange", route);
route();
