# Twelve — Book of Remembrance Archive

## Current Edition
* **Valid As Of:** 2026-12-06
* **Scope:** Volumes I–III (36 split parts, full native resolution, continuous global `Page X of Total` numbering)

## Directory Layout
* `Originals/` — Raw, unnumbered full-volume PDF exports (`Twelve - Book of Remembrance Volume I.pdf`, `II.pdf`, `III.pdf`). Single source of truth; never modified in place.
* `numbered_originals/` — Full-volume PDFs stamped with continuous global `Page X of Total` and named with each volume's derived date span: `Twelve - Book of Remembrance Volume <Vol> (YYYY-MM-DD to YYYY-MM-DD).pdf`.
* `web_ready/numbered_pdfs/` — Split parts (`Vol 1`, `Vol 2`, `Vol 3`) sliced from `numbered_originals/` at full native resolution.
* `build_global_archive.py` — Master rebuild script that recalculates the grand total from `Originals/`, derives volume start/end dates from the split parts, and updates both `numbered_originals/` and `web_ready/numbered_pdfs/`.

## How to Publish a New Edition
1. Export the updated full-volume PDF into `Originals/` (replacing the previous unnumbered volume file).
2. Create a placeholder file for the new segment in `web_ready/numbered_pdfs/Vol 3/` (or `Vol 4/`) using the naming pattern:
   `Twelve - Book of Remembrance Volume III - Part XXXX-YYYY (YYYY-MM-DD to YYYY-MM-DD).pdf`
3. If starting **Volume IV**, add `("IV", "Twelve - Book of Remembrance Volume IV.pdf")` to `VOLUMES` in `build_global_archive.py`.
4. Run `/Users/cooleyo/Desktop/Twelve/build_global_archive.py` (automatically updates monolithic volume end dates and removes superseded filenames).
5. Update **Valid As Of** at the top of this file, commit `README.md` and `build_global_archive.py` to Git, and sync `/Users/cooleyo/Desktop/Twelve/` to Google Drive.
