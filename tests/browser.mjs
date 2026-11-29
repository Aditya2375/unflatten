// browser end-to-end: serve docs/, drive the real page, assert the engine runs in-browser
// and the interactive flows work. needs @playwright/test.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { join, extname } from "node:path";
import { chromium } from "@playwright/test";

const root = new URL("..", import.meta.url).pathname;
const docs = join(root, "docs");
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };

const server = createServer((req, res) => {
  const path = join(docs, req.url === "/" ? "index.html" : decodeURIComponent(req.url.split("?")[0]));
  let body;
  try { body = readFileSync(path); } catch { res.writeHead(404); res.end("nope"); return; }
  res.writeHead(200, { "content-type": MIME[extname(path)] || "application/octet-stream" });
  res.end(body);
});
await new Promise((r) => server.listen(0, r));
const port = server.address().port;

let failed = 0;
function ok(cond, name) { if (cond) console.log("ok - " + name); else { failed++; console.error("FAIL " + name); } }

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.waitForSelector(".tab.on");
  await page.waitForSelector("svg.sheet rect.bx");
  ok(errors.length === 0, "page loads with no JS errors" + (errors.length ? ": " + errors[0] : ""));

  // deep link straight to a leaderboard: all three set tables are populated
  const deep = await browser.newPage();
  const deepErrors = [];
  deep.on("pageerror", (e) => deepErrors.push(String(e)));
  await deep.goto(`http://127.0.0.1:${port}/#leaderboard`);
  await deep.waitForSelector("#tab-leaderboard:not(.hidden) #agg-hand tbody tr");
  const rows = await deep.$$eval("#agg-hand tbody tr, #agg-stress tbody tr, #agg-noisy tbody tr", (r) => r.length);
  ok(rows === 6 && deepErrors.length === 0, "deep link /#leaderboard renders engine and baseline rows for all three sets" + (deepErrors.length ? ": " + deepErrors[0] : ""));
  const handOrder = await deep.$eval("#agg-hand tbody tr:first-child td:nth-child(2)", (e) => e.textContent);
  ok(handOrder === "99.2%", "hand-set engine reading order shows the locked 99.2%, got " + handOrder);
  await deep.close();

  // deep link to a page + view: hashchange must redraw
  const d2 = await browser.newPage();
  await d2.goto(`http://127.0.0.1:${port}/#pages/t1`);
  await d2.waitForSelector("svg.sheet rect.bx");
  ok((await d2.$eval("#p-select", (e) => e.value)) === "t1", "deep link /#pages/t1 selects page t1");
  await d2.close();

  // two-column page: engine numbers the left column before the right, baseline does not
  await page.selectOption("#p-select", "t2");
  const rectsByNum = async () => page.$$eval("svg.sheet", (svgs) => {
    const svg = svgs[0]; const out = {};
    // a numbered rect is immediately followed by its number label
    for (const r of svg.querySelectorAll("rect.bx")) { const nxt = r.nextElementSibling; if (nxt && nxt.tagName === "text") out[nxt.textContent] = Number(r.getAttribute("x")); }
    return out;
  });
  let eng = await rectsByNum();
  const live = await page.$$eval("svg.sheet rect.bx:not(.furniture)", (r) => r.length);
  ok(Object.keys(eng).length === live && live > 10, `engine view numbers every non-furniture box (${Object.keys(eng).length} of ${live})`);
  const engCols = Object.entries(eng).sort((a, b) => Number(a[0]) - Number(b[0])).map(([, x]) => (x < 200 ? "L" : "R")).join("");
  ok(/^L+R+$/.test(engCols), "engine reads the left column fully, then the right: " + engCols);
  await page.click('[data-view="baseline"]');
  const baseCols = Object.entries(await rectsByNum()).sort((a, b) => Number(a[0]) - Number(b[0])).map(([, x]) => (x < 200 ? "L" : "R")).join("");
  ok(!/^L+R+$/.test(baseCols), "baseline interleaves the columns: " + baseCols);

  // score chips and markdown
  await page.click('[data-view="engine"]');
  const chips = await page.$$eval("#p-scores .chip", (c) => c.map((x) => x.textContent));
  ok(chips.length === 5 && chips.every((c) => /\d/.test(c)), "score chips show five metrics");
  ok((await page.textContent("#p-md")).startsWith("# "), "engine view shows recovered Markdown starting with a heading");

  // known failure page: poem read as a table, red outlines show the disagreement with gold
  await page.selectOption("#p-select", "a2");
  const missCount = await page.$$eval("svg.sheet rect.bx.miss", (r) => r.length);
  ok(missCount === 12, "a2 marks the 12 poem boxes read as table cells, got " + missCount);
  await page.click('[data-view="gold"]');
  ok((await page.$$eval("svg.sheet rect.bx.miss", (r) => r.length)) === 0, "gold view never marks misses");

  // leaderboard: loss table links back to pages
  await page.click('[data-tab="leaderboard"]');
  await page.waitForSelector("#losses tbody tr");
  ok((await page.$$eval("#losses tbody tr", (r) => r.length)) > 5, "loss table lists the pages where the engine drops points");
  await page.click('#losses tbody tr:first-child a');
  await page.waitForSelector("#tab-pages:not(.hidden)");
  ok(/^#pages\//.test(await page.evaluate(() => location.hash)), "loss-table link navigates to the page view");

  // method tab
  await page.click('[data-tab="method"]');
  ok((await page.textContent("#tab-method")).includes("XY-cut"), "method tab explains the XY-cut");
} finally {
  await browser.close();
  server.close();
}
console.log(failed ? `browser: ${failed} FAILURES` : "browser: all flows pass");
process.exit(failed ? 1 : 0);
