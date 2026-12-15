#!/usr/bin/env python3
import argparse, glob, json, os, re, sqlite3
from pypdf import PdfReader, PdfWriter
from pypdf.generic import ArrayObject, DecodedStreamObject, DictionaryObject, NameObject

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB_PATH = os.path.expanduser("~/.cache/twelve/twelve_search.db")
VOL_OUT_DIR = os.path.join(ROOT, "web_ready", "searchable_volumes")
SPLIT_SRC_DIR = os.path.join(ROOT, "web_ready", "numbered_pdfs")
SPLIT_OUT_DIR = os.path.join(ROOT, "web_ready", "searchable_pdfs")

def pdf_escape(text):
    safe = text.encode("latin-1", "replace").decode("latin-1")
    return safe.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")

def build_coordinate_text_stream(boxes, fallback_text, width, height):
    ops = ["q", "BT", "3 Tr"]

    if boxes:
        for item in boxes:
            if len(item) != 5:
                continue
            nx, ny, nw, nh, word = item
            if not word:
                continue
            px = nx * width
            py = ny * height
            pw = max(nw * width, 2.0)
            ph = max(min(nh * height, 36.0), 6.0)

            est_w = max(len(word) * ph * 0.52, 1.0)
            tz = max(30.0, min(300.0, (pw / est_w) * 100.0))

            ops.append(f"/F1 {ph:.2f} Tf")
            ops.append(f"{tz:.1f} Tz")
            ops.append(f"1 0 0 1 {px:.2f} {py:.2f} Tm")
            ops.append(f"({pdf_escape(word)}) Tj")
    elif fallback_text:
        lines = [ln.strip() for ln in fallback_text.splitlines() if ln.strip()]
        ops.extend(["/F1 8 Tf", "10 TL", f"36 {height - 48:.2f} Td"])
        for i, ln in enumerate(lines[:int((height - 72) // 10)]):
            op = "Tj" if i == 0 else "'"
            ops.append(f"({pdf_escape(ln[:110])}) {op}")
    else:
        return None

    ops.extend(["ET", "Q"])
    stream = DecodedStreamObject()
    stream.set_data("\n".join(ops).encode("latin-1"))
    return stream

def ensure_f1_font(page):
    res = page.get("/Resources")
    if res is None:
        res = DictionaryObject()
        page[NameObject("/Resources")] = res
    else:
        res = res.get_object()

    fonts = res.get("/Font")
    if fonts is None:
        fonts = DictionaryObject()
        res[NameObject("/Font")] = fonts
    else:
        fonts = fonts.get_object()

    if "/F1" not in fonts:
        fonts[NameObject("/F1")] = DictionaryObject({
            NameObject("/Type"): NameObject("/Font"),
            NameObject("/Subtype"): NameObject("/Type1"),
            NameObject("/BaseFont"): NameObject("/Helvetica"),
        })

def inject_stream(writer, out_page, stream):
    ensure_f1_font(out_page)
    stream_ref = writer._add_object(stream)
    contents = out_page.get("/Contents")
    if contents is None:
        out_page[NameObject("/Contents")] = stream_ref
    elif isinstance(contents.get_object(), list):
        contents.get_object().append(stream_ref)
    else:
        out_page[NameObject("/Contents")] = ArrayObject([contents, stream_ref])

def load_volume_map(conn, vol):
    rows = conn.execute(
        "SELECT local_page, ocr_text, boxes_json FROM pages WHERE volume = ? ORDER BY local_page",
        (vol,)
    ).fetchall()
    return {r[0]: (r[1] or "", json.loads(r[2]) if r[2] else []) for r in rows}

def embed_pdf(src_path, dst_path, page_map, start_local_page=1):
    reader = PdfReader(src_path)
    writer = PdfWriter()
    boxed_pages = 0

    for offset, page in enumerate(reader.pages):
        local_page = start_local_page + offset
        writer.add_page(page)
        out_page = writer.pages[-1]
        ocr_text, boxes = page_map.get(local_page, ("", []))
        if boxes:
            boxed_pages += 1
        stream = build_coordinate_text_stream(
            boxes, ocr_text, float(out_page.mediabox.width), float(out_page.mediabox.height)
        )
        if stream is not None:
            inject_stream(writer, out_page, stream)

    os.makedirs(os.path.dirname(dst_path), exist_ok=True)
    tmp_path = dst_path + ".tmp"
    with open(tmp_path, "wb") as f:
        writer.write(f)
    os.replace(tmp_path, dst_path)
    return len(reader.pages), boxed_pages

def process_volume(vol, conn):
    matches = sorted(glob.glob(os.path.join(ROOT, "numbered_originals", f"*Volume {vol} (*.pdf")))
    if not matches:
        print(f"Volume {vol} not found in numbered_originals/")
        return
    src_path = matches[0]
    dst_path = os.path.join(VOL_OUT_DIR, os.path.basename(src_path))
    page_map = load_volume_map(conn, vol)
    expected_pages = len(PdfReader(src_path).pages)
    if len(page_map) != expected_pages:
        raise RuntimeError(f"DB/PDF page mismatch for Volume {vol}: DB has {len(page_map)}, PDF has {expected_pages}")
    total, boxed = embed_pdf(src_path, dst_path, page_map, start_local_page=1)
    src_mb = os.path.getsize(src_path) / (1024 * 1024)
    dst_mb = os.path.getsize(dst_path) / (1024 * 1024)
    print(f"Volume {vol}: {total:,} pages ({boxed:,} with word boxes) | {src_mb:.1f} MB -> {dst_mb:.1f} MB")

def process_splits(conn):
    folder_to_vol = {"Vol 1": "I", "Vol 2": "II", "Vol 3": "III"}
    split_files = sorted(glob.glob(os.path.join(SPLIT_SRC_DIR, "Vol *", "*.pdf")))
    vol_maps = {}
    vol_offsets = {}
    total_pages = 0
    total_boxed = 0

    for src_path in split_files:
        bn = os.path.basename(src_path)
        sub = os.path.basename(os.path.dirname(src_path))
        vol = folder_to_vol.get(sub)
        if not vol:
            continue
        if vol not in vol_maps:
            vol_maps[vol] = load_volume_map(conn, vol)
        start_p = vol_offsets.get(vol, 0) + 1
        dst_path = os.path.join(SPLIT_OUT_DIR, sub, bn)
        pages, boxed = embed_pdf(src_path, dst_path, vol_maps[vol], start_local_page=start_p)
        vol_offsets[vol] = start_p + pages - 1
        total_pages += pages
        total_boxed += boxed

    print(f"Split Parts: {len(split_files)} files | {total_pages:,} pages ({total_boxed:,} with word boxes) -> {SPLIT_OUT_DIR}")

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--volumes", nargs="*", default=[], help="Volumes to build, e.g. I II III")
    ap.add_argument("--splits", action="store_true", help="Build all searchable split parts in web_ready/searchable_pdfs/")
    args = ap.parse_args()

    if not args.volumes and not args.splits:
        args.volumes = ["I", "II", "III"]
        args.splits = True

    conn = sqlite3.connect(DB_PATH)
    for vol in args.volumes:
        process_volume(vol, conn)
    if args.splits:
        process_splits(conn)
    conn.close()

if __name__ == "__main__":
    main()
