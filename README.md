# Unflatten

Rebuild reading order, headings, lists and tables from the positioned text lines a PDF extractor gives you, then score the result against gold structure. Rule-based, zero dependencies, runs in the browser.

**Live:** https://aditya2375.github.io/unflatten/

![status](https://github.com/Aditya2375/unflatten/actions/workflows/ci.yml/badge.svg)

## What this is

A PDF text extractor does not return a document. It returns lines: some text, an x and y, a font size, a bold flag. Everything else (which column comes next, what is a heading, where a table starts) has to be recovered from geometry. [Docling](https://github.com/docling-project/docling) does that with trained layout and table models on real documents. This repo builds a small original version of the same stages with plain rules, so you can see exactly where the geometry is enough and where it is not.

What it recovers:

- **Running headers and footers**, dropped from the reading order.
- **Tables**, from short cells that share column anchors over three or more rows. Output is a Markdown table.
- **Reading order**, with an XY-cut that looks for column gutters first, so a two-column page is read column by column and a table is never split into page columns.
- **Headings** (by font size, or short bold lines) with a level, and **lists** (bullets and numbers) with wrapped lines kept inside their item.

What it does **not** do: parse PDFs, read pixels, run OCR, handle ruled or merged-cell tables, right-to-left text, rotated text or figures. The input is a list of boxes. Every page in this repo is **synthetic**; the gold structure is specified by construction, not by annotation of real documents.

## Run it

Needs Node 20 or newer. No install step for the engine or the tests.

```sh
git clone https://github.com/Aditya2375/unflatten.git
cd unflatten
make test            # unit + parity locks + static integrity (no network, no dependencies)
make serve           # then open http://localhost:8000
```

Browser end-to-end tests need Playwright:

```sh
npm ci --ignore-scripts
npx playwright install chromium
make browser-test
```

`make test` regenerates `docs/data.js` from `data/*.json` first. `data/*.json` come from the seeded generator `scripts/make-pages.mjs`; `make check-generated` fails if anything is stale.

## Results

Scores are averaged over pages. **Order** is the fraction of gold line pairs the output keeps in the same relative order (dropped lines count against it). The others are F1: furniture, heading (id and level), list item, table cell (row, column and line). The baseline sorts lines top to bottom and left to right, with no columns, tables or furniture handling. It uses the same size rule for headings (the engine adds a bold-line branch, which is what wins `a3`), so the comparison is about layout, not typography.

| Set | Method | Order | Furniture | Heading | List | Table | Overall |
|---|---|---|---|---|---|---|---|
| Hand, 24 pages, 541 lines | Engine | 99.2% | 100% | 100% | 100% | 95.8% | 99.0% |
| | Baseline | 88.1% | 12.5% | 95.9% | 100% | 75.0% | 74.3% |
| Stress, 40 random pages, 1,209 lines | Engine | 99.7% | 100% | 100% | 100% | 97.5% | 99.4% |
| | Baseline | 84.4% | 47.5% | 100% | 100% | 70.0% | 80.4% |
| Noisy, same 40 pages damaged, 1,255 lines | Engine | 93.8% | 100% | 100% | 100% | 97.5% | 98.3% |
| | Baseline | 84.8% | 47.5% | 100% | 100% | 70.0% | 80.5% |

These are locked in `tests/parity.mjs`; the site recomputes them in your browser.

How to read them honestly:

- **The hand set is easy by design.** I wrote the pages and the rules together. Twenty-one of the 24 pages are recovered exactly. That tells you the rules do what they were built to do, not that they would survive a real PDF.
- **The stress set is less tuned, not untuned.** Its 40 pages are composed randomly (1 to 3 columns, 10 to 33 pt gutters, optional title, headings, lists, tables, a full-width paragraph). It was generated after the gutter, cell-width, furniture and heading thresholds were frozen. It shares the generator's habits, though: monospaced text, clean margins, one kind of table.
- **The noisy set is where the rules show strain.** It re-runs the stress pages after the kinds of damage extractors do: up to 18% of the longer body lines split into two fragments, y positions wobble by up to 2.5 pt, widths are wrong by up to 12%. Reading order drops 5.9 points, and 16 of 40 pages lose some. The main cause is width error: a box that runs 12% too wide reaches across the gutter and the vertical cut disappears.
- **Heading and list scores are ceilings, not wins.** The generator draws headings at clear sizes and lists with explicit markers, so both are 100% for the engine on every set. The baseline matches on stress because it uses the same rule. The one real separation is `a3` (bold headings at body size), where the size-only baseline finds half.
- **Furniture and table are where the baseline is weak on purpose.** It has no concept of either.

## Failures kept on purpose

| Page | What happens | Why |
|---|---|---|
| `a1` | Reading order 82.5%. Columns interleave. | 8 pt gutter, narrower than the 14 pt cut threshold. |
| `a2` | Table 0%. A poem in three short columns is read as a table. | Short cells on shared anchors over three rows is exactly the table rule. Geometry alone cannot tell them apart. |
| `c2` | Reading order 98.4%. The title is read after the left column. | The title sits inside the middle column, so the first vertical gutter splits it off. |
| `r03`, `r13`, `r36` | Small order losses. | A centered title above a left-aligned strip, the same flaw as `c2`. |
| `r08` | Table 0%, order 94.5%. | Gutter of exactly 14 pt; jitter closes it. |

The Pages tab draws each one, with red outlines where the engine's label disagrees with gold.

## Method in one screen

1. **Furniture.** Small text (under 0.9 times body size) in the top or bottom 6% of the page.
2. **Rows.** Boxes belong to one row when their vertical centers are within half a line height.
3. **Tables.** Boxes 110 pt wide or narrower form rows. A run of at least three consecutive rows with two or more cells each, left edges on shared anchors (6 pt tolerance), no foreign text inside the rectangle, becomes one table unit.
4. **Reading order.** XY-cut over lines and whole tables. If a vertical gutter of 14 pt or more exists, split into columns and recurse. Otherwise cut at the single widest horizontal gap and recurse. (Cutting at every gap slices side-by-side columns into rows and interleaves them. That was the first bug.) A region with no cut is read row by row.
5. **Headings and lists.** Heading: at least 1.2 times body size, or short bold text without end punctuation. Level: rank of the style on that page. List item: starts with a bullet or `1.`.
6. **Blocks.** Ordered lines merge into paragraphs when they are the next line at the same left edge and size. Output is Markdown.

## Process notes

- Two things were changed **after** looking at noisy-set results: the row tolerance (a fixed 3 pt became half a line height) and the sort inside an uncut region (by y alone, which put a split line's right fragment before its left one, became row by row). Both are bugs or brittleness the noisy set exposed. The hand-set and stress numbers were recomputed after the change and moved by less than 0.1 points. The gutter, cell-width and furniture thresholds were not changed after any set was generated.
- Heading levels in gold are the rank of the style on the page, which is also how the engine assigns them. This is a stated definition, not an independent annotation.
- Section headings in the random pages are 14 pt; where a page has no title they are level 1.

## Layout

```
docs/core.js        the engine, the baseline, the metrics (shared by Node and the browser)
docs/app.js         the page viewer and leaderboard (DOM built with textContent, no innerHTML)
data/*.json         generated pages with gold structure
scripts/            make-pages.mjs (seeded generator), gen-data.mjs (browser bundle)
tests/              unit, parity (locked numbers), web (static integrity), browser (Playwright)
```

## License

MIT. See `LICENSE`. Inspired by Docling (MIT); no Docling code, models or data are used.
