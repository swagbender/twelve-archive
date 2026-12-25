# Twelve — Project Map

## Top-Level Layout
- **App / Built Outputs:** `app.js` (bundled from `src/`), `index.html`, `search.html`, `sw.js`, `manifest.json`, `manifest.webmanifest`, `pages_data.js`, `authors_data.js`, `twelve_search.db`
- **Build & QA:** `build_app.py`, `ocr_index.py`, `update_archive.sh`, `test_ui.py`
- **Source & Tooling:** `src/` (modular JS), `tools/` (Python & zsh pipeline scripts), `vendor/` (bundled libs)
- **Content & Assets:** `Originals/`, `numbered_originals/`, `web_ready/`, `data/`, `docs/`, `backups/`, `ref/`, `icon.svg`, `og-preview.png`
- **Docs:** `README.md`, `INDEX.md`, `RUNBOOK.md`, `RUNBOOK_FUNCTIONS.md`, `CHANGELOG.md`, `PDF_PATCHES.md`, `SECRETS.md`

## `src/` Module Index
### Generated Data Stubs (`00_*`)
- `00_authors_data.js` (1L)
- `00_changelog_data.js` (8672L)
- `00_figures_data.js` (1L)
- `00_highlights_data.js` (1L)
- `00_page_meta.js` (1L)
- `00_resonance_data.js` (2L)
- `00_themes_data.js` (1L)

### Core Search, Navigation & Reader
- `01_search.js` (1067L) — Search/filter cards, snippets, in-reader search toggle (`#peek-inreader-toggle-btn`, `#clearFilters`, `#dateFrom`, `#dateTo`)
- `02_aliveness.js` (169L) — Spark bars, random page dice, "On This Day" & serendipity (`#dice-btn`, `#otd-back-btn`, `#otd-next-btn`, `#serendipity-box`)
- `03_drawer_and_fixes.js` (1843L) — Quick-Peek/Codex drawer, bookmarks drawer, floating pinned anchor pill (`#twelve-anchor-pill`), OCR fix queue (`twelve_anchor_pill_pos_v1`, `twelve_codex_bookmarks_v1`, `twelve_ocr_fix_queue_*`)
- `04_browse_drawer.js` (51L) — Browse drawer (`#browse-content`)
- `05_navigation_and_insights.js` (725L) — URL state, home Continue Reading bar, scribe mode, result card stepping (`twelve_reader_progress_v1`, `twelve_places_history_v1`, `twelve_scribe_mode_v1`, `twelve_sync_token`)
- `06_pdf_renderer.js` (982L) — PDF.js loading, zoom/fit-width, spread & flip animation (`#ocr-spread-wrap`, `#pdf-canvas-row`, `twelve_pdf_fit_width_v1`, `twelve_peek_spread_v1`, `twelve_peek_flip_anim_v1`, `twelve_peek_view_mode_v1`, `twelve_reader_pdf_state_v1`)
- `07_notes_zen_and_toolbars.js` (2167L) — Page stepping, Jump-to-Page, page notes & commonplace threads, Zen mode (`twelve_page_notes_v1`, `twelve_commonplace_threads_v1`, `twelve_ocr_reflow_v1`, `twelve_peek_meta_open_v1`)
- `08_scroll_stream.js` (460L) — Continuous scroll mode stream window & spread rows (`twelve_peek_scroll_v1`)
- `17_saved_menu.js` (502L) — Saved/Recent/Set Places dropdown menu (`#peek-saved-menu-btn`, `#peek-saved-menu`, `twelve_recent_pages_v1`, `twelve_places_history_v1`, `twelve_codex_bookmarks_v1`)
- `23_command_palette.js` (734L) — Global/volume page resolver & command palette (`twelve_reader_progress_v1`)

### Cross-Reference, Modals & Overlays
- `09_scripture.js` (2726L) — Bible/Quran/ancient citation detection, scripture bar & saved passages (`twelve_saved_passages_v1`, `twelve_peek_meta_open_v1`)
- `10_dictionary.js` (261L) — Local dictionary lookup modal (`#twelve-dict-*`)
- `12_arc_map.js` (804L) — Arc map graph & connections tray (`#arc-map-*`, `twelve_arc_map_collapsed_v1`)
- `13_enigram_prologue.js` (633L) — Prologue banner & modal (`#enigram-*`, `twelve_enigram_banner_dismissed_v1`)
- `14_authors.js` (359L) — Authors modal & reader badge
- `15_themes.js` (279L) — Themes modal & reader badge
- `16_page_meta_bar.js` (374L) — Page metadata & entity step bar (`#peek-sub`, `#peek-scripture-bar`)
- `19_etymology_tree.js` (419L) — Etymology lineage modal (`#lineage-*`)
- `20_diagram_atlas.js` (441L) — Diagram atlas modal & badge (`#atlas-*`)
- `21_figures.js` (261L) — Figures modal
- `22_concordance.js` (420L) — Unified concordance & co-occurrence modal (`#main-concordance-btn`, `#peek-concordance-btn`)
- `26_resonance.js` (363L) — Page resonance drawer & highlights (`#resonance-*`)
- `27_synoptic_compare.js` (360L) — Side-by-side synoptic page compare (`#peek-synoptic-btn`, `twelve_commonplace_threads_v1`)
- `stamp_overrides.js` (152L) — Stamp overrides modal & tools button

### Sync & Versioning
- `11_cloud_sync.js` (591L) — Cloud sync token, device ID, local data collection & sync buttons (`twelve_device_id_v1`, `twelve_codex_bookmarks_v1`, `twelve_ocr_fix_queue_*`)
- `24_changelog.js` (280L) — In-app changelog modal
- `25_update_notifier.js` (147L) — Asset version checker & update toast (`#site-version-pill`)

## `tools/` Scripts
- **Archive & Build:** `build_global_archive.py`, `build_index.py`, `build_dictionary.py`, `build_resonance.py`, `build_changelog.py`, `log_changelog.py`, `sync_split_meta.py`, `stamp_left.py`, `serve_reader.py`, `twelve.zsh`
- **OCR & VLM:** `audit_ocr.py`, `embed_ocr_layer.py`, `fix_ocr_batch.py`, `fix_vlm.py`, `vlm_report.py`, `vlm_transcribe.py`
- **Metadata Extraction:** `extract_authors.py`, `extract_dates.py`, `extract_figures.py`, `extract_highlights.py`, `extract_themes.py`
- **Verification & Infra:** `verify_archive.py`, `verify_manifest.py`, `backup_gist_state.py`, `github_kpi.py`, `r2_kpi.py`, `r2_prune.py`

## Shell Functions
- **`tools/twelve.zsh`:**
  - **Build & Serve:** `up12` (`update_archive.sh --fast`), `read12` (local server), `stop12`
  - **OCR & Changelog:** `fix-ocr`, `fix-ocr-batch`, `log12`, `changelog12`, `_log_twelve_changelog`, `gver`
  - **VLM:** `vlm-page`, `vlm-range`, `vlm-next`, `vlm-status`, `vlm-spend`, `vlm-backup`, `fix-vlm`
  - **Helper:** `_require_twelve_dir`
- **`~/.zshrc`:**
  - **Quotas / KPIs:** `r2-kpi` (`tools/r2_kpi.py`), `ghquota` (`tools/github_kpi.py`)
  - **Stamps:** `stamp-left`, `stamp-status`, `stamp-dismiss`
- *(Note: `pub12` / `qpub12` live outside that grep filter—likely aliases or in `RUNBOOK_FUNCTIONS.md`.)*

## `data/` Key Files
- **OCR / VLM:** `vlm_overrides.json` (5.4MB active), `vlm_usage.json`, `ocr_fixes.json` (50KB), `scan_errata.json`
- **Metadata & Overrides:** `known_authors.json`, `known_figures.json`, `known_themes.json`, `highlights_data.json`, `date_overrides.json`, `scripture_overrides.json`, `stamp_overrides.json`, `author_candidates.json`, `theme_candidates.json`, `changelog.json`

## `docs/` (GitHub Pages Mirror)
- Mirrors `index.html`, `search.html`, `app.js`, `pages_data.js`, `authors_data.js`, `sw.js`, `manifest.webmanifest`, `robots.txt`, `icon.svg`, `og-preview.png`, `data/`, `ref/`, `vendor/`.

## `update_archive.sh` Flags
- `--fast` — rebuild UI, skipping unchanged OCR & metadata extractors
- `--ui` / `--ui-only` — lightweight UI shell rebuild (`index.html`, `app.js`, `docs/`)
- `--publish` — publish/sync outputs
- `--skip-tests` — skip test suite
- `-v` / `--verbose` — verbose logging
- Also calls `tools/embed_ocr_layer.py --volumes I II III --splits`, `qpdf --linearize`, `ocr_index.py --ui-only` (root + `docs/` with `--base-url "$TWELVE_R2_BASE_URL"`), `rclone sync` to `$TWELVE_R2_BUCKET`, and `rsync` (excluding `numbered_originals/` & `web_ready/`).

## Notes & Known Quirks
- No `src/18_*.js` module exists (benign gap; nothing references it).
- `twelve_places_history_v1` is shared by `03_drawer_and_fixes.js` (`getHistoryItems()` feeds `#twelve-anchor-pill` dropdown with `ts` timestamps + `.is-on-pin` state) and `17_saved_menu.js` (Set Places section).
- Run `node --check src/<file>.js` before `qpub12` to catch syntax errors before bundling.
- Use `qpub12` for UI/JS-only tweaks; use `pub12` when OCR, metadata, or PDFs change.
