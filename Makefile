NODE ?= node

all: data test

# pages are produced by a seeded generator; data.js bundles them for the browser
data/pages.json data/stress.json data/noisy.json: scripts/make-pages.mjs
	$(NODE) scripts/make-pages.mjs

docs/data.js: data/pages.json data/stress.json data/noisy.json scripts/gen-data.mjs
	$(NODE) scripts/gen-data.mjs

data: docs/data.js

test: data
	$(NODE) tests/unit.mjs
	$(NODE) tests/parity.mjs
	$(NODE) tests/web.mjs

check-generated: data
	git diff --exit-code data docs/data.js

browser-test:
	$(NODE) tests/browser.mjs

serve:
	python3 -m http.server 8000 --directory docs

clean:
	rm -f docs/data.js

.PHONY: all data test check-generated browser-test serve clean
