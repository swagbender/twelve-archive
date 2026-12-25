# Twelve — Gold Standard Roadmap

High-leverage upgrades to push *Twelve* toward institutional archival and digital-edition standards.

## 1. Build & Patch Guardrails (Quick Wins) — ✅ Completed 2026-12-25 (commit `651df3f`)
- [x] (2026-12-25) Add a pre-build syntax gate (`for f in src/*.js; do node --check "$f" || exit 1; done`) at the top of `qpub12` / `pub12` so bad edits fail before touching `app.js` or `sw.js`.
- [x] (2026-12-25) Ensure one-off patch scripts are idempotent (assert target markers aren't already present before inserting).
- [x] (2026-12-25) Add an Escape-stack Playwright test in `test_ui.py`: open reader -> open Margin Notes -> press `Escape` once (notes panel closes, reader stays open) -> press `Escape` again (returns to home).

## 2. Archival Fixity & Immutable Volume Snapshots — 🟡 Partial 2026-12-25 (offline cold copy pending)
- [x] (2026-12-25) Package finalized Volumes I & II with lightweight BagIt-style manifests (payload + SHA-256 checksums + `bag-info.txt`).
- [x] (2026-12-25) Add a periodic checksum-scrub script comparing local, Cloudflare R2, and Google Drive hashes to catch silent drift or partial uploads.
- [ ] Confirm 3-2-1 redundancy (3 copies, 2 storage types, 1 off-site/cold archive — local Mac, Google Drive & Cloudflare R2 verified; offline external drive pending).

### Archival Fixity Usage (`fixity12`)
- **What it is for:** Verifies SHA-256 checksums across all 41 tracked PDFs and core metadata (`manifests/manifest-sha256.txt` & `manifests/bag-info.txt`) to catch silent corruption, partial uploads, or stale Google Drive mirrors.
- **Verify local + Google Drive:** run `fixity12` from anywhere.
- **Regenerate baseline after intentional changes:** run `cd /Users/cooleyo/Desktop/Twelve && python3 tools/archival_fixity.py`, sync updated files + `manifests/` to Google Drive, then re-run `fixity12`.

## 3. Accessibility (WCAG 2.2 AA)
- [ ] Pair visual/color cues (OCR emendations, uncertain readings, annotations) with non-color labels, symbols, or underlines.
- [ ] Make hover tooltips, scripture/footnote previews, and the selection popover fully keyboard-reachable and dismissible.
- [ ] Run an automated `axe` audit via Playwright inside `test_ui.py` plus one macOS VoiceOver pass.
- [ ] Add `lang` attributes (and `dir="rtl"` where needed) for non-English passages.

## 4. Open Export & Interoperability — ✅ Completed 2026-12-25
- [x] (2026-12-25) Add a single-command export dumping full corpus text + metadata (`ocr_fixes.json`, `vlm_overrides.json`, dates, citations, margin notes) as plain Markdown/JSONL or TEI-XML so the archive outlives the frontend.
- [x] (2026-12-25) Verify canonical permalinks via `read.twelvearchive.org` resolve cleanly to volume, page, and optional passage anchors.

### Open Export Usage (`tools/export_archive.py`)
- **What it is for:** Dumps all 9,611 pages, metadata, VLM override status, permalinks, and latest KV margin notes into plain, app-independent files so the archive outlives the frontend.
- **Output (in gitignored `exports/`):** `twelve_corpus.md` (readable Markdown), `twelve_corpus.jsonl` (machine-readable JSONL with `raw_ocr_text` + `stream_sha256`), and `export_meta.json` (counts + SHA-256 receipts).
- **Refresh snapshot:** run `cd /Users/cooleyo/Desktop/Twelve && python3 tools/export_archive.py`, then sync `exports/` to Google Drive (and eventually an offline external drive).
