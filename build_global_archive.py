#!/usr/bin/env python3
import glob, io, os, re
from pypdf import PdfReader, PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

ROOT = "/Users/cooleyo/Desktop/Twelve"
ORIG_DIR = os.path.join(ROOT, "Originals")
NUM_ORIG_DIR = os.path.join(ROOT, "numbered_originals")
SPLIT_DIR = os.path.join(ROOT, "web_ready", "numbered_pdfs")

VOLUMES = [
    ("I",   "Twelve - Book of Remembrance Volume I.pdf"),
    ("II",  "Twelve - Book of Remembrance Volume II.pdf"),
    ("III", "Twelve - Book of Remembrance Volume III.pdf"),
]

PATTERN = re.compile(
    r"Volume\s+([IVXLCDM]+)\s*-\s*Part\s+(\d+)-(\d+)\s*\((\d{4}-\d{2}-\d{2})\s+to\s+(\d{4}-\d{2}-\d{2})\)\.pdf$"
)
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

def atomic_write(writer, dest_path):
    os.makedirs(os.path.dirname(dest_path), exist_ok=True)
    tmp_path = f"{dest_path}.tmp.pdf"
    with open(tmp_path, "wb") as f:
        writer.write(f)
    os.replace(tmp_path, dest_path)

# 1. Scan split parts first to map each volume's start/end dates
parts = []
for path in glob.glob(os.path.join(SPLIT_DIR, "**", "*.pdf"), recursive=True):
    m = PATTERN.search(os.path.basename(path))
    if m:
        vol, start_p, end_p, start_d, end_d = (
            m.group(1), int(m.group(2)), int(m.group(3)), m.group(4), m.group(5)
        )
        parts.append((ROMAN_ORDER.get(vol, 99), vol, start_p, end_p, start_d, end_d, path))

parts.sort(key=lambda x: (x[0], x[2]))

vol_dates = {}
for _, vol, _, _, start_d, end_d, _ in parts:
    if vol not in vol_dates:
        vol_dates[vol] = [start_d, end_d]
    else:
        vol_dates[vol][1] = end_d

# 2. Load clean Originals and calculate grand total pages
orig_readers = {vol: PdfReader(os.path.join(ORIG_DIR, fname)) for vol, fname in VOLUMES}
grand_total = sum(len(r.pages) for r in orig_readers.values())
print(f"Grand total across Originals: {grand_total:,} pages\n")

# 3. Rebuild numbered_originals with date-stamped titles and continuous global "Page X of Total"
stamped_readers = {}
global_page = 1
for vol, fname in VOLUMES:
    reader = orig_readers[vol]
    writer = PdfWriter()
    vol_start = global_page

    for page in reader.pages:
        w, h = float(page.mediabox.width), float(page.mediabox.height)
        page.merge_page(make_stamp_page(w, h, f"Page {global_page:,} of {grand_total:,}"))
        writer.add_page(page)
        global_page += 1

    start_d, end_d = vol_dates[vol]
    dated_fname = f"Twelve - Book of Remembrance Volume {vol} ({start_d} to {end_d}).pdf"
    dest_path = os.path.join(NUM_ORIG_DIR, dated_fname)
    atomic_write(writer, dest_path)

    # Remove older undated or outdated-date file for this volume if present
    for existing in glob.glob(os.path.join(NUM_ORIG_DIR, f"Twelve - Book of Remembrance Volume {vol}*.pdf")):
        if os.path.abspath(existing) != os.path.abspath(dest_path):
            os.remove(existing)

    stamped_readers[vol] = PdfReader(dest_path)
    print(f"[numbered_originals] Global {vol_start:,}–{global_page - 1:,} of {grand_total:,} -> {dated_fname}")

assert global_page - 1 == grand_total

# 4. Slice stamped numbered_originals into web_ready/numbered_pdfs
print(f"\nSlicing {len(parts)} split parts from numbered_originals...")
total_split_pages = 0
for _, vol, start_p, end_p, _, _, dest_path in parts:
    src_reader = stamped_readers[vol]
    writer = PdfWriter()
    for page_idx in range(start_p - 1, end_p):
        writer.add_page(src_reader.pages[page_idx])
    atomic_write(writer, dest_path)
    total_split_pages += (end_p - start_p + 1)

assert total_split_pages == grand_total, f"Split page sum {total_split_pages} != {grand_total}"
print(f"Done: Both numbered_originals (3 dated files) and web_ready/numbered_pdfs ({len(parts)} files) synced at {grand_total:,} pages.")
