# Twelve — Book of Remembrance Archive

## Current Edition
* **Valid As Of:** 2026-12-06
* **Scope:** Volumes I–III (36 split parts, full native resolution, continuous global `Page X of Total` numbering)

## Directory Layout
* `Originals/` — Raw, unnumbered full-volume PDF exports (single source of truth; never modified in place).
* `numbered_originals/` — Full-volume PDFs stamped with continuous global `Page X of Total`.
* `web_ready/numbered_pdfs/` — Split parts (`Vol 1`, `Vol 2`, `Vol 3`) sliced from `numbered_originals/` at full native resolution.
* `build_global_archive.py` — Master rebuild script that recalculates the grand total from `Originals/` and updates both `numbered_originals/` and `web_ready/numbered_pdfs/`.

## How to Publish a New Edition
1. Export the updated full-volume PDF into `Originals/` (replacing the previous unnumbered volume file).
2. Create a placeholder file for the new segment in `web_ready/numbered_pdfs/Vol 3/` (or `Vol 4/`) using the naming pattern:
   `Twelve - Book of Remembrance Volume III - Part XXXX-YYYY (YYYY-MM-DD to YYYY-MM-DD).pdf`
3. If starting **Volume IV**, add `("IV", "Twelve - Book of Remembrance Volume IV.pdf")` to `VOLUMES` in `build_global_archive.py`.
4. Run `/Users/cooleyo/Desktop/Twelve/build_global_archive.py`.
5. Update **Valid As Of** at the top of this file and sync `/Users/cooleyo/Desktop/Twelve/` to Google Drive.
