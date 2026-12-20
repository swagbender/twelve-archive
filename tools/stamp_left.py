#!/usr/bin/env python3
"""Stamp a mirrored bottom-left page number on specific global pages across Volumes I–III (full + split PDFs)."""
import glob
import os
import re
import sys
import fitz

VOLUMES = [
    (
        1,
        "./numbered_originals/Twelve - Book of Remembrance Volume I (2021-05-02 to 2023-08-08).pdf",
        "./web_ready/searchable_volumes/Twelve - Book of Remembrance Volume I (2021-05-02 to 2023-08-08).pdf",
    ),
    (
        2,
        "./numbered_originals/Twelve - Book of Remembrance Volume II (2023-08-09 to 2024-06-03).pdf",
        "./web_ready/searchable_volumes/Twelve - Book of Remembrance Volume II (2023-08-09 to 2024-06-03).pdf",
    ),
    (
        3,
        "./numbered_originals/Twelve - Book of Remembrance Volume III (2024-06-03 to 2026-11-06).pdf",
        "./web_ready/searchable_volumes/Twelve - Book of Remembrance Volume III (2024-06-03 to 2026-11-06).pdf",
    ),
]

LEFT_X = 32.2
BASELINE_Y = 576.0
COLOR = (89 / 255.0, 89 / 255.0, 89 / 255.0)
PART_RE = re.compile(r"Part\s+(\d+)-(\d+)", re.IGNORECASE)


def stamp_page(path, local_index, label):
    if not os.path.exists(path):
        print(f"Skipping missing file: {path}")
        return
    doc = fitz.open(path)
    page = doc[local_index]
    already = any(r.x0 < 100 and r.y0 > 550 for r in page.search_for(label))
    if already:
        print(f"Already stamped: {path} (local p.{local_index + 1})")
        doc.close()
        return
    page.insert_text(
        fitz.Point(LEFT_X, BASELINE_Y),
        label,
        fontname="helv",
        fontsize=9.0,
        color=COLOR,
    )
    print(f"Stamped '{label}' -> {path} (local p.{local_index + 1})")
    tmp = path + ".tmp"
    doc.save(tmp, garbage=0, deflate=True)
    doc.close()
    os.replace(tmp, path)


def find_split_pdfs(vol_num, local_pno):
    matches = []
    for base in ("numbered_pdfs", "searchable_pdfs"):
        pattern = f"./web_ready/{base}/Vol {vol_num}/*.pdf"
        for path in sorted(glob.glob(pattern)):
            m = PART_RE.search(os.path.basename(path))
            if not m:
                continue
            p_start, p_end = int(m.group(1)), int(m.group(2))
            if p_start <= local_pno <= p_end:
                matches.append((path, local_pno - p_start))
    return matches


def main():
    if len(sys.argv) < 2:
        print("Usage: stamp_left.py <global_page> [global_page ...]")
        sys.exit(1)

    try:
        pages = sorted(set(int(a.replace(",", "")) for a in sys.argv[1:]))
    except ValueError:
        print("Error: page numbers must be integers.")
        sys.exit(1)

    vol_ranges = []
    cursor = 1
    for vol_num, orig, searchable in VOLUMES:
        with fitz.open(orig) as d:
            count = d.page_count
        vol_ranges.append((vol_num, cursor, cursor + count - 1, orig, searchable))
        cursor += count
    total_pages = cursor - 1

    for vol_num, start, end, orig, searchable in vol_ranges:
        for pno in pages:
            if not (start <= pno <= end):
                continue
            local_pno = pno - start + 1
            local_idx = local_pno - 1
            label = f"Page {pno:,} of {total_pages:,}"

            # 1. Full volume PDFs
            stamp_page(orig, local_idx, label)
            stamp_page(searchable, local_idx, label)

            # 2. Matching split part PDFs
            splits = find_split_pdfs(vol_num, local_pno)
            if not splits:
                print(f"Warning: no split PDF found for Vol {vol_num} local p.{local_pno}")
            for split_path, split_idx in splits:
                stamp_page(split_path, split_idx, label)

    for p in pages:
        if p < 1 or p > total_pages:
            print(f"Warning: page {p} is outside 1–{total_pages:,}")


if __name__ == "__main__":
    main()
