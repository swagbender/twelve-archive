#!/usr/bin/env python3
import glob, io, os, re
from pypdf import PdfReader, PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

BASE_DIR = "/Users/cooleyo/Desktop/Twelve/web_ready/numbered_pdfs"

ORIG_PDFS = {
    "I": "/Users/cooleyo/Desktop/Twelve/Originals/Twelve - Book of Remembrance Volume I.pdf",
    "II": "/Users/cooleyo/Desktop/Twelve/Originals/Twelve - Book of Remembrance Volume II.pdf",
    "III": "/Users/cooleyo/Desktop/Twelve/Originals/Twelve - Book of Remembrance Volume III.pdf",
}

PATTERN = re.compile(r"Volume\s+([IVXLCDM]+)\s*-\s*Part\s+(\d+)-(\d+)\s*\(")
ROMAN_ORDER = {"I": 1, "II": 2, "III": 3, "IV": 4, "V": 5}

def make_stamp_page(width, height, text):
    text_width = len(text) * 4.7
    x = max(18, width - 24 - text_width)
    y = 18

    w_tmp = PdfWriter()
    page = w_tmp.add_blank_page(width=width, height=height)
    font = DictionaryObject({
        NameObject("/Type"): NameObject("/Font"),
        NameObject("/Subtype"): NameObject("/Type1"),
        NameObject("/BaseFont"): NameObject("/Helvetica"),
    })
    page[NameObject("/Resources")] = DictionaryObject({
        NameObject("/Font"): DictionaryObject({NameObject("/F1"): font})
    })
    stream = DecodedStreamObject()
    stream.set_data(f"BT 0.35 0.35 0.35 rg /F1 9 Tf {x:.1f} {y:.1f} Td ({text}) Tj ET".encode("ascii"))
    page[NameObject("/Contents")] = stream

    buf = io.BytesIO()
    w_tmp.write(buf)
    buf.seek(0)
    return PdfReader(buf).pages[0]

# 1. Load clean Originals and calculate grand total pages
orig_readers = {vol: PdfReader(path) for vol, path in ORIG_PDFS.items()}
grand_total = sum(len(r.pages) for r in orig_readers.values())
print(f"Loaded Originals: {grand_total:,} total pages across {len(orig_readers)} volumes.")

# 2. Gather existing split part blueprints in canonical order
parts = []
for path in glob.glob(os.path.join(BASE_DIR, "**", "*.pdf"), recursive=True):
    m = PATTERN.search(os.path.basename(path))
    if m:
        vol, start_p, end_p = m.group(1), int(m.group(2)), int(m.group(3))
        parts.append((ROMAN_ORDER.get(vol, 99), vol, start_p, end_p, path))

parts.sort(key=lambda x: (x[0], x[2]))

# 3. Slice from clean Originals + stamp global "Page X of Total"
global_page = 1
for _, vol, start_p, end_p, dest_path in parts:
    src_reader = orig_readers[vol]
    writer = PdfWriter()
    part_start_global = global_page

    for page_idx in range(start_p - 1, end_p):
        page = src_reader.pages[page_idx]
        w, h = float(page.mediabox.width), float(page.mediabox.height)
        page.merge_page(make_stamp_page(w, h, f"Page {global_page:,} of {grand_total:,}"))
        writer.add_page(page)
        global_page += 1

    tmp_path = f"{dest_path}.tmp.pdf"
    with open(tmp_path, "wb") as f:
        writer.write(f)
    os.replace(tmp_path, dest_path)

    print(
        f"Vol {vol} ({start_p:04d}-{end_p:04d}) -> Global {part_start_global:,}-{global_page - 1:,} of {grand_total:,} | {os.path.basename(dest_path)}"
    )

assert global_page - 1 == grand_total, f"Mismatch: stamped {global_page - 1}, expected {grand_total}"
print(f"\nComplete: {len(parts)} files updated ({grand_total:,} pages total). Removing /tmp test PDFs...")
