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

### 3. Rebuild, verify, and publish (`append12` or `sync12`)
For appending or extending pages, prefer **`append12`** (wraps `update_archive.sh --publish`, cleans stale `Part 2542-*.pdf` splits first, and optionally runs `vlm-page` on specified pages):

* **New pages only** (no new writing on the previous page):
  ```bash
  append12
  ```
* **Extended previous page + a few new pages** (e.g., added lines to p. 9611 and appended 9612-9614):
  ```bash
  append12 9611 9612 9613 9614
  ```
* **Larger batch (~50 pages)** using zsh brace expansion:
  ```bash
  append12 {9611..9661}
  ```
* **Very large batch (hundreds of pages):** run `append12` first with no arguments so OCR, splits, R2 sync, and publishing finish cleanly, then run `vlm-page` in smaller batches (e.g., 50-100 pages at a time):
  ```bash
  for pg in {9611..9700}; do vlm-page "$pg" || break; done
  python3 /Users/cooleyo/Desktop/Twelve/tools/verify_archive.py && qpub12
  ```

> **Note on editing an existing page:** Always include that page's number in `append12` / `vlm-page` (e.g., `9611`) so its older entry in `data/vlm_overrides.json` does not mask the new handwriting.

What runs automatically inside `update_archive.sh --publish` (used by both `append12` and `sync12`):
- Reads `originals/Volume I-III.pdf` in `tools/build_global_archive.py` to recalculate `grand_total`.
- Extends the final Volume III split part filename if the page count or end date changed, and removes the old renamed copy from `web_ready/searchable_pdfs/Vol 3/`.
- Re-stamps bottom-right `Page X of <grand_total>` across all three volumes in `numbered_originals/` and re-slices `web_ready/numbered_pdfs/`.
- Runs `ocr_index.py`, which indexes new pages first, keeps `grand_total` synced globally across all rows in `twelve_search.db`, re-applies `data/ocr_fixes.json` and `data/vlm_overrides.json` (`--reclean`), verifies `vlm_overrides.json` has >= 9,000 entries, and rotates backups (last 30).
- Runs `tools/embed_ocr_layer.py` to build `web_ready/searchable_pdfs/` (reads from `~/.cache/twelve/twelve_search.db`).
- Runs `tools/sync_split_meta.py` immediately after `embed_ocr_layer.py` to keep `split_file`, `date_range`, and `grand_total` aligned across `twelve_search.db`, `pages_data.js`, and `docs/pages_data.js`.
- Runs `tools/verify_archive.py` right before `build_changelog.py` and aborts publishing on any blank/missing `searchable_pdfs/` path, stale total, blank date range, or missing final-page entry in `src/00_page_meta.js`.
- Syncs `searchable_volumes` and `searchable_pdfs` to Cloudflare R2 and publishes the web app.

*(Multi-date pages: `tools/extract_dates.py` carries over `found_dates[-1]` - the last date on the page - so continuation pages do not inherit an earlier date.)*

### 4. Re-apply left page stamps (`reapply-left-stamps`)
```bash
reapply-left-stamps
```
What this does:
- Reads every page marked `"left"` in `data/stamp_overrides.json`.
- Calls `fix-stamps` -> `stamp-left` -> `tools/stamp_left.py`, which dynamically locates the current dated Volume I-III PDFs (`_find_vol`), recalculates `grand_total`, and stamps `Page X of <grand_total>` on the bottom-left across full volumes and matching split PDFs.
- Bumps the PDF cache-buster in `src/06_pdf_renderer.js`.
- Syncs both `web_ready/searchable_pdfs` and `web_ready/searchable_volumes` to Cloudflare R2 (`--checksum` skips unchanged volumes).
- Purges Cloudflare cache, commits updated metadata, and runs `qpub12`.

### 5. Spot-check after publishing
- Hard-refresh (`Cmd+Shift+R`) after publish.
- Check a previously left-stamped page (e.g., **p. 216**) to confirm both left and right stamps show the new `grand_total`.
- Check the **last page(s) of Volume III** (and any extended previous page) to confirm the new content, date range, and total page count.
- Optionally check an edited OCR/scripture page (e.g., Vol I **p. 1754** / **p. 1766**).

---

## Quick Reference

| Command | Defined in | Purpose |
| :--- | :--- | :--- |
| `append12 [pages...]` | `~/.zshrc` | Cleans stale `Part 2542-*.pdf` splits, runs `update_archive.sh --publish`, optionally runs `vlm-page` on listed pages + re-verifies + `qpub12` |
| `sync12` | `tools/twelve.zsh` / `~/.zshrc` | Full rebuild, OCR/VLM reclean, split meta sync, archive verification, PDF re-stamp/re-slice, publish, and deploy watch |
| `python3 tools/verify_archive.py` | `tools/verify_archive.py` | Pre-publish gate checking PDF paths, totals, date ranges, and final page in `src/00_page_meta.js` |
| `python3 tools/sync_split_meta.py` | `tools/sync_split_meta.py` | Syncs `split_file`, `date_range`, and `grand_total` across `twelve_search.db`, `pages_data.js`, and `docs/pages_data.js` |
| `reapply-left-stamps` | `~/.zshrc` | Re-runs `fix-stamps` on all `"left"` pages in `data/stamp_overrides.json` |
| `fix-stamps <pages...>` | `~/.zshrc` | Stamps specified page(s), bumps cache-buster, syncs both PDF folders to R2, purges CF, runs `qpub12` |
| `stamp-left <pages...>` | `~/.zshrc` | Runs `tools/stamp_left.py` on specified global page numbers |

## Disaster Recovery: Restoring from Cold Storage (`TWELVE_COLD`)

1. **Copy back & verify checksums**
   ```zsh
   rsync -rtv /Volumes/TWELVE_COLD/Twelve/ ~/Desktop/Twelve/
   cd ~/Desktop/Twelve && shasum -a 256 -c manifests/manifest-sha256.txt | grep -c ": OK$"
   # Expected: 41
   ```
2. **Reconnect Git history** (`.git/` is excluded from the USB backup)
   ```zsh
   cd ~/Desktop/Twelve
   git init
   git remote add origin https://github.com/swagbender/twelve-archive.git
   git fetch origin
   git reset --mixed origin/master
   ```
3. **Restore shell dotfiles & dependencies**
   ```zsh
   cp ~/Desktop/Twelve/backups/shell/.zshrc ~/.zshrc
   cp ~/Desktop/Twelve/backups/shell/.zprofile ~/.zprofile
   cp ~/Desktop/Twelve/backups/shell/.zshenv ~/.zshenv
   cp ~/Desktop/Twelve/backups/shell/.gitconfig ~/.gitconfig
   source ~/.zshrc
   # Install if missing: brew install node python3 && pip install playwright && playwright install chromium
   ```
4. **Verify archive & accessibility check**
   ```zsh
   cd ~/Desktop/Twelve
   python3 tools/verify_archive.py
   python3 -c 'import test_ui; test_ui.test_axe_accessibility()'
   ```
5. **Re-seed Google Drive** (once Drive is available)
   ```zsh
   rsync -av --delete --exclude='.git/' --exclude='.DS_Store' \
     ~/Desktop/Twelve/ "/Users/$USER/My Drive (ocooley@gmail.com)/Twelve/"
   fixity12
   ```
