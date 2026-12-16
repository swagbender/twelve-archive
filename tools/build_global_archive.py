#!/usr/bin/env python3
import glob, io, os, re
from pypdf import PdfReader, PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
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
    writer.compress_identical_objects(remove_duplicates=True)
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

# 2. Count grand total pages from Originals and extend final Vol III split if needed
orig_paths = {vol: os.path.join(ORIG_DIR, fname) for vol, fname in VOLUMES}
vol_page_counts = {vol: len(PdfReader(p).pages) for vol, p in orig_paths.items()}
grand_total = sum(vol_page_counts.values())

vol3_parts = [p for p in parts if p[1] == "III"]
if vol3_parts:
    last_part = vol3_parts[-1]
    _, vol, start_p, old_end_p, start_d, old_end_d, old_path = last_part
    actual_vol3_pages = vol_page_counts["III"]
    if actual_vol3_pages != old_end_p:
        diff = actual_vol3_pages - old_end_p
        sign = "+" if diff > 0 else ""
        print(f"Volume III page count changed ({old_end_p:,} -> {actual_vol3_pages:,}, {sign}{diff} pages).")
        env_end_d = os.environ.get("TWELVE_VOL3_END_DATE", "").strip()
        if env_end_d and re.match(r"^\d{4}-\d{2}-\d{2}$", env_end_d):
            new_end_d = env_end_d
        else:
            tty_in = None
            try:
                tty_in = open("/dev/tty", "r", encoding="utf-8")
                tty_out = open("/dev/tty", "w", encoding="utf-8")
            except OSError:
                tty_in = None
            while True:
                prompt_msg = f"\nVolume III expanded ({old_end_p:,} -> {actual_vol3_pages:,}). Enter final entry date (YYYY-MM-DD) [current: {old_end_d}]: "
                if tty_in:
                    tty_out.write(prompt_msg)
                    tty_out.flush()
                    new_end_d = tty_in.readline().strip()
                else:
                    new_end_d = input(prompt_msg).strip()
                if not new_end_d:
                    new_end_d = old_end_d
                if re.match(r"^\d{4}-\d{2}-\d{2}$", new_end_d):
                    break
                msg = "Invalid format. Please enter YYYY-MM-DD (e.g. 2026-12-07).\n"
                if tty_in:
                    tty_out.write(msg)
                    tty_out.flush()
                else:
                    print(msg.strip())
            if tty_in:
                tty_in.close()
                tty_out.close()

        old_name = os.path.basename(old_path)
        new_name = f"Twelve - Book of Remembrance Volume III - Part {start_p:04d}-{actual_vol3_pages:04d} ({start_d} to {new_end_d}).pdf"
        new_path = os.path.join(os.path.dirname(old_path), new_name)

        if os.path.exists(old_path) and old_path != new_path:
            os.remove(old_path)
        old_search_pdf = os.path.join(ROOT, "web_ready", "searchable_pdfs", "Vol 3", old_name)
        if os.path.exists(old_search_pdf) and old_name != new_name:
            os.remove(old_search_pdf)

        parts[-1] = (last_part[0], vol, start_p, actual_vol3_pages, start_d, new_end_d, new_path)
        vol_dates["III"][1] = new_end_d
        print(f"Updated final split part -> {new_name}\n")

print(f"Grand total across Originals: {grand_total:,} pages\n")

# 3. Clone each Original, merge stamp page, and re-compress content streams
stamped_paths = {}
global_page = 1
for vol, fname in VOLUMES:
    src_path = orig_paths[vol]
    writer = PdfWriter(clone_from=src_path)
    vol_start = global_page

    for page in writer.pages:
        w, h = float(page.mediabox.width), float(page.mediabox.height)
        page.merge_page(make_stamp_page(w, h, f"Page {global_page:,} of {grand_total:,}"))
        page.compress_content_streams()
        global_page += 1

    start_d, end_d = vol_dates[vol]
    dated_fname = f"Twelve - Book of Remembrance Volume {vol} ({start_d} to {end_d}).pdf"
    dest_path = os.path.join(NUM_ORIG_DIR, dated_fname)
    atomic_write(writer, dest_path)

    for existing in glob.glob(os.path.join(NUM_ORIG_DIR, f"Twelve - Book of Remembrance Volume {vol}*.pdf")):
        if os.path.abspath(existing) != os.path.abspath(dest_path):
            os.remove(existing)

    stamped_paths[vol] = dest_path
    size_mb = os.path.getsize(dest_path) / (1024 * 1024)
    print(f"[numbered_originals] {dated_fname} -> {size_mb:.1f} MB (Global {vol_start:,}–{global_page - 1:,})")

assert global_page - 1 == grand_total

# 4. Slice split parts from compressed numbered_originals
print(f"\nSlicing {len(parts)} split parts from numbered_originals...")
total_split_pages = 0
for _, vol, start_p, end_p, _, _, dest_path in parts:
    writer = PdfWriter()
    writer.append(stamped_paths[vol], pages=(start_p - 1, end_p))
    atomic_write(writer, dest_path)
    total_split_pages += (end_p - start_p + 1)

assert total_split_pages == grand_total, f"Split page sum {total_split_pages} != {grand_total}"

check_txt = PdfReader(stamped_paths["I"]).pages[0].extract_text() or ""
print(f"Verified page 1 text tail: {check_txt.strip()[-40:]!r}")
print("Done.")
