# Twelve — Book of Remembrance Archive (Architecture & Maintenance Playbook)

## Current Edition
- **Valid As Of:** 2026-12-12
- **Scope:** Volumes I–III (9,610 pages across 36 split parts, full native resolution, continuous global `Page X of Total` numbering)

---

## Golden Rules (Read Before Editing)
1. **Never edit `app.js` directly.** It is a generated bundle built from `src/*.js` via `python3 build_app.py` (or `update_archive.sh`).
2. **Never edit `docs/` directly.** `docs/` is synced automatically for GitHub Pages by `update_archive.sh`.
3. **Never modify `Originals/` in place.** Those full-volume PDFs are the immutable source of truth.
4. **Keep `pages_data.js` out of `sw.js` precache.** At ~9.4 MB, caching it slows SW updates; bump the cache version string in `sw.js` whenever changing `search.html`, `app.js`, or manifest files.
5. **Run `test_ui.py` before publishing.** `update_archive.sh` (`up12`) runs `build_app.py`, `node --check app.js`, and Playwright UI tests before pushing.

---

## Directory & File Map

### 1. Frontend & Reader App (`search.html` + `src/` -> `app.js`)
- `search.html` — Single-page PWA shell, CSS layout (Quick Peek, Codex Reader, Split view, Zen mode, responsive rules), and DOM structure.
- `build_app.py` — Concatenates `src/*.js` in sorted order into `app.js`.
- `app.js` — Generated JS bundle loaded by `search.html` (do not edit manually).
- `sw.js` — Service Worker caching `search.html`, `app.js`, `manifest.webmanifest`, and `icon.svg`.
- `manifest.webmanifest` & `icon.svg` — PWA manifest and icon.
- `vendor/` — Locally bundled PDF.js (`pdf.min.js`, `pdf.worker.min.js`) for full offline parity.
- `ref/` — Local Bible, Quran, and dictionary reference corpora.
- `src/` — Modular frontend source files (bundled alphabetically): `00_authors_data.js`, `00_page_meta.js`, `00_themes_data.js`, `01_search.js`, `02_aliveness.js`, `03_drawer_and_fixes.js`, `04_browse_drawer.js`, `05_navigation_and_insights.js`, `06_pdf_renderer.js`, `07_notes_zen_and_toolbars.js`, `08_scroll_stream.js`, `09_scripture.js`, `10_dictionary.js`, `11_cloud_sync.js`, `13_enigram_prologue.js`, `14_authors.js`, `15_themes.js`, `16_page_meta_bar.js`, `17_saved_menu.js`
  - `00_*` — Generated author, page metadata, and theme lookup tables.
  - `01_search.js` — Client-side search engine, query parser, filters, and result cards.
  - `02_aliveness.js` — Ambient UI polish and reading progress transitions.
  - `03_drawer_and_fixes.js` — Quick Peek / Codex Reader lifecycle (`openPeekDrawer`, `openCodexReader`), `#peek-pre` OCR rendering, selection pill (`Fix`, `Search`, `Cite`), and OCR Fix Queue UI.
  - `04_browse_drawer.js` — Volume/part/date browse drawer.
  - `05_navigation_and_insights.js` — Keyboard shortcuts (`j`/`k`, arrows, `g`, `/`), jump history stack, and archive stats.
  - `06_pdf_renderer.js` — Inline PDF.js renderer, `OCR / PDF Scan / Split` modes, `1-Page / 2-Page Spread`, `Fit Width` (`w`), zoom (`+`/`-`/`100%`), scan filters (`i`), and companion OCR page (`#peek-pre-2`).
  - `07_notes_zen_and_toolbars.js` — Margin notes, Zen mode (`z`), Zen metadata/page overlay (`v`), auto-fading PDF toolbar, reflow mode, and shortcut cheatsheet (`?`).
  - `08_scroll_stream.js` — Continuous scroll mode (`c` / `Mode: Flip` <-> `Mode: Scroll`).
  - `09_scripture.js` & `10_dictionary.js` — Bible/Quran (`b`) and dictionary lookup modals.
  - `11_cloud_sync.js` — GitHub Gist sync for stars, notes, and reading position.
  - `13_enigram_prologue.js` — Prologue / Enigram introduction reader.
  - `14_authors.js` & `15_themes.js` — Author and Theme index modals.
  - `16_page_meta_bar.js` & `17_saved_menu.js` — Compact metadata/verse ribbon and saved passages menu.

### 2. OCR, Metadata & Search Indexing Pipeline
- `ocr_index.py` — Apple Vision OCR + SQLite FTS5 indexing pipeline; builds `twelve_search.db`, `pages_data.js`, `manifest.json`, and `INDEX.md`.
- `vlm_transcribe.py`, `vlm_overrides.json`, `vlm_usage.json` — VLM transcription overrides and token/cost log.
- `audit_ocr.py` & `ocr_fixes.json` — OCR quality auditor and regex/dictionary cleanup rules.
- `extract_authors.py`, `known_authors.json`, `author_candidates.json`, `authors_data.js` — Author extraction and curation.
- `extract_themes.py`, `known_themes.json`, `theme_candidates.json` — Theme extraction and curation.
- `extract_dates.py` & `build_index.py` — Entry date normalization and index rebuild helpers.
- `twelve_search.db` — Local SQLite FTS5 database (~76.8 MB) with page text and word bounding boxes.
- `pages_data.js` — Generated client-side corpus (~9.4 MB) loaded by `search.html`.
- `manifest.json` & `INDEX.md` — Generated archive manifest and Markdown index.

### 3. PDF Generation & Storage Directories
- `Originals/` — Raw, unnumbered full-volume PDFs (`Volume I.pdf`, `II.pdf`, `III.pdf`).
- `numbered_originals/` — Full-volume PDFs stamped with continuous global `Page X of Total` and derived date spans.
- `web_ready/` — Web-ready PDFs (`numbered_pdfs/` and `searchable_pdfs/`) served locally and hosted on Cloudflare R2.
- `build_global_archive.py` — Recalculates global page totals from `Originals/`, stamps `numbered_originals/`, and slices `web_ready/numbered_pdfs/`.
- `embed_ocr_layer.py` — Embeds searchable OCR text layers into full volumes and split PDFs.
- `verify_manifest.py` — Verifies page counts, paths, and manifest alignment.

### 4. Testing, Deployment & Ops Scripts
- `update_archive.sh` (alias: `up12`) — End-to-end build, lint, Playwright UI test, `docs/` sync, and GitHub Pages publish script.
- `test_ui.py` — Playwright + Chromium desktop & mobile UI regression test suite.
- `docs/` — Generated static site published to GitHub Pages.
- `r2_kpi.py` & `github_kpi.py` — Cloudflare R2 bandwidth/storage and GitHub telemetry scripts.
- `.env` — Local secrets/tokens (gitignored).

---

## Common Workflows & Aliases
- `read12` — Start local server on `http://127.0.0.1:8712/search.html`.
- `python3 build_app.py && node --check app.js` — Rebuild and syntax-check `app.js` locally after editing `src/*.js`.
- `python3 test_ui.py` — Run Playwright desktop & mobile UI regression tests.
- `up12` (`./update_archive.sh --fast --publish`) — Rebuild, run `test_ui.py`, sync `docs/`, and publish to GitHub Pages.

---

## How to Publish a New Edition (New Pages / Volume)
1. Export the updated full-volume PDF into `Originals/` (replacing the previous unnumbered volume file).
2. Create a placeholder file for the new segment in `web_ready/numbered_pdfs/Vol 3/` (or `Vol 4/`) using the naming pattern: `Twelve - Book of Remembrance Volume III - Part XXXX-YYYY (YYYY-MM-DD to YYYY-MM-DD).pdf`.
3. If starting **Volume IV**, add `("IV", "Twelve - Book of Remembrance Volume IV.pdf")` to `VOLUMES` in `build_global_archive.py`.
4. Run `python3 ~/Desktop/Twelve/build_global_archive.py` to update `numbered_originals/` and `web_ready/numbered_pdfs/`.
5. Run `python3 ~/Desktop/Twelve/ocr_index.py` (and `embed_ocr_layer.py` if updating searchable PDF layers).
6. Update **Valid As Of** at the top of `README.md`, run `up12`, and sync `~/Desktop/Twelve/` to Google Drive.
