# Twelve Archive Runbook

## Adding New Pages to Volume III

> **Note:** Appending pages to the end of Volume III keeps all existing global page numbers aligned. Inserting pages into the middle of a volume will shift later page numbers and misalign entries in `data/vlm_overrides.json` and `data/stamp_overrides.json`.

### 1. Optional safety backup
```bash
cp -R /Users/cooleyo/Desktop/Twelve/data /Users/cooleyo/Desktop/Twelve/data.bak_$(date +%Y%m%d)
```

### 2. Replace the original Volume III PDF
Export the updated PDF over the exact existing filename:
```text
/Users/cooleyo/Desktop/Twelve/originals/Twelve - Book of Remembrance Volume III.pdf
```

### 3. Rebuild and publish (`sync12`)
```bash
sync12
```
What this does (via `update_archive.sh --publish`):
- Reads `originals/Volume I–III.pdf` in `tools/build_global_archive.py` to recalculate `grand_total`.
- Extends the final Volume III split part filename if the page count or end date changed, and removes the old renamed copy from `web_ready/searchable_pdfs/Vol 3/`.
- Re-stamps bottom-right `Page X of <grand_total>` across all three volumes in `numbered_originals/` and re-slices `web_ready/numbered_pdfs/`.
- Re-applies `data/ocr_fixes.json` and `data/vlm_overrides.json` (`ocr_index.py --reclean`), verifies `vlm_overrides.json` has ≥ 9,000 entries, and rotates backups (last 30).
- Syncs `searchable_volumes` and `searchable_pdfs` to Cloudflare R2 and publishes the web app.

### 4. Re-apply left page stamps (`reapply-left-stamps`)
```bash
reapply-left-stamps
```
What this does:
- Reads every page marked `"left"` in `data/stamp_overrides.json`.
- Calls `fix-stamps` → `stamp-left` → `tools/stamp_left.py`, which dynamically locates the current dated Volume I–III PDFs (`_find_vol`), recalculates `grand_total`, and stamps `Page X of <grand_total>` on the bottom-left across full volumes and matching split PDFs.
- Bumps the PDF cache-buster in `src/06_pdf_renderer.js`.
- Syncs both `web_ready/searchable_pdfs` and `web_ready/searchable_volumes` to Cloudflare R2 (`--checksum` skips unchanged volumes).
- Purges Cloudflare cache, commits updated metadata, and runs `qpub12`.

### 5. Spot-check after publishing
- Check a previously left-stamped page (e.g., **p. 216**) to confirm both left and right stamps show the new `grand_total`.
- Check the **last page of Volume III** to confirm the new content, date range, and total page count.
- Optionally check an edited OCR/scripture page (e.g., Vol I **p. 1754** / **p. 1766**).

---

## Quick Reference

| Command | Defined in | Purpose |
| :--- | :--- | :--- |
| `sync12` | `tools/twelve.zsh` | Full rebuild, OCR/VLM reclean, PDF re-stamp/re-slice, and publish |
| `reapply-left-stamps` | `~/.zshrc` | Re-runs `fix-stamps` on all `"left"` pages in `data/stamp_overrides.json` |
| `fix-stamps <pages...>` | `~/.zshrc` | Stamps specified page(s), bumps cache-buster, syncs both PDF folders to R2, purges CF, runs `qpub12` |
| `stamp-left <pages...>` | `~/.zshrc` | Runs `tools/stamp_left.py` on specified global page numbers |
