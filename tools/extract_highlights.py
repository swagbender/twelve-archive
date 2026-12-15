#!/usr/bin/env python3
import argparse, json, os, sqlite3, time
from concurrent.futures import ProcessPoolExecutor
import Quartz
from Foundation import NSURL

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ORIG_DIR = os.path.join(ROOT, "Originals")
DB_PATH = os.path.expanduser("~/.cache/twelve/twelve_search.db")
OUT_JS = os.path.join(ROOT, "src", "00_highlights_data.js")
OUT_JSON = os.path.join(ROOT, "data", "highlights_data.json")

VOLUMES = [
    ("I",   "Twelve - Book of Remembrance Volume I.pdf"),
    ("II",  "Twelve - Book of Remembrance Volume II.pdf"),
    ("III", "Twelve - Book of Remembrance Volume III.pdf"),
]

def _scan_volume_chunk(args):
    vol, pdf_path, start_page, end_page, global_offset = args
    url = NSURL.fileURLWithPath_(pdf_path)
    doc = Quartz.CGPDFDocumentCreateWithURL(url)
    if not doc:
        return []
    cs = Quartz.CGColorSpaceCreateDeviceRGB()
    results = []

    for local_p in range(start_page, end_page + 1):
        page = Quartz.CGPDFDocumentGetPage(doc, local_p)
        if not page:
            continue
        rect = Quartz.CGPDFPageGetBoxRect(page, Quartz.kCGPDFCropBox)
        pw, ph = rect.size.width, rect.size.height
        if pw <= 0 or ph <= 0:
            continue

        # ~72 DPI target width (~550px) — fast and accurate for highlighter strokes
        scale = min(1.0, 560.0 / max(pw, ph))
        w = max(64, int(round(pw * scale)))
        h = max(64, int(round(ph * scale)))
        bpr = w * 4
        buf = bytearray(h * bpr)

        ctx = Quartz.CGBitmapContextCreate(
            buf, w, h, 8, bpr, cs,
            Quartz.kCGImageAlphaPremultipliedLast | Quartz.kCGBitmapByteOrder32Big
        )
        Quartz.CGContextSetRGBFillColor(ctx, 1.0, 1.0, 1.0, 1.0)
        Quartz.CGContextFillRect(ctx, Quartz.CGRectMake(0, 0, w, h))
        Quartz.CGContextSaveGState(ctx)
        Quartz.CGContextScaleCTM(ctx, scale, scale)
        Quartz.CGContextTranslateCTM(ctx, -rect.origin.x, -rect.origin.y)
        Quartz.CGContextDrawPDFPage(ctx, page)
        Quartz.CGContextRestoreGState(ctx)

        mv = memoryview(buf)
        yellow_rows = []
        total_yellow = 0

        # Scan top-to-bottom rows (row 0 = top of page; Vision ny = 1.0 - (row / h))
        for y in range(h):
            row_off = y * bpr
            row_y_count = 0
            min_x = w
            max_x = 0
            for x in range(0, w, 2):
                i = row_off + x * 4
                r = mv[i]
                g = mv[i + 1]
                b = mv[i + 2]
                if r > 205 and g > 195 and b < 155 and (min(r, g) - b) > 65:
                    row_y_count += 1
                    if x < min_x:
                        min_x = x
                    if x > max_x:
                        max_x = x
            if row_y_count >= 5:
                total_yellow += row_y_count
                yellow_rows.append((y, min_x / w, (max_x + 2) / w))

        # Require meaningful highlight coverage (filters stray specks/artifacts)
        if total_yellow >= 45 and len(yellow_rows) >= 4:
            # Group strictly contiguous yellow scanlines into individual stroke bands
            bands = []
            cur_y0, cur_y1, cur_x0, cur_x1 = yellow_rows[0][0], yellow_rows[0][0], yellow_rows[0][1], yellow_rows[0][2]
            for y, x0, x1 in yellow_rows[1:]:
                if y - cur_y1 <= 2:
                    cur_y1 = y
                    if x0 < cur_x0:
                        cur_x0 = x0
                    if x1 > cur_x1:
                        cur_x1 = x1
                else:
                    if cur_y1 - cur_y0 >= 2:
                        bands.append((cur_x0, cur_y0 / h, cur_x1, (cur_y1 + 1) / h))
                    cur_y0, cur_y1, cur_x0, cur_x1 = y, y, x0, x1
            if cur_y1 - cur_y0 >= 2:
                bands.append((cur_x0, cur_y0 / h, cur_x1, (cur_y1 + 1) / h))

            if bands:
                results.append((global_offset + local_p, vol, local_p, bands, total_yellow))

    return results

def extract_highlighted_words(boxes, bands):
    if not boxes or not bands:
        return []
    # Convert each yellow stroke band to Vision bottom-up coords with tight vertical tolerance
    vbands = []
    for bx0, by0_top, bx1, by1_top in bands:
        vy_top = 1.0 - max(0.0, by0_top - 0.004)
        vy_bot = 1.0 - min(1.0, by1_top + 0.004)
        vx0 = max(0.0, bx0 - 0.008)
        vx1 = min(1.0, bx1 + 0.008)
        vbands.append((vx0, vy_bot, vx1, vy_top))

    matched = []
    for idx, item in enumerate(boxes):
        if len(item) != 5:
            continue
        wx, wy, ww, wh, word = item
        if not word:
            continue
        # Highlighter strokes typically sit across the lower/middle body of handwritten letters
        w_left = wx + ww * 0.15
        w_right = wx + ww * 0.85
        w_low = wy + wh * 0.15
        w_mid = wy + wh * 0.55
        for vx0, vy_bot, vx1, vy_top in vbands:
            if w_right >= vx0 and w_left <= vx1:
                if (vy_bot <= w_low <= vy_top) or (vy_bot <= w_mid <= vy_top) or (wy <= vy_top and wy + wh >= vy_bot):
                    matched.append((wy, wx, idx, word))
                    break

    if not matched:
        return []

    # Sort top-to-bottom (higher wy first), then left-to-right, and group into contiguous runs
    matched.sort(key=lambda t: (-round(t[0], 2), t[1]))
    passages = []
    cur_words = [matched[0][3]]
    prev_y, prev_x = matched[0][0], matched[0][1]
    for wy, wx, _, word in matched[1:]:
        # Start a new snippet if there's a vertical paragraph gap (>3.2% page height)
        if abs(prev_y - wy) > 0.032:
            txt = " ".join(cur_words).strip()
            if len(txt) >= 3:
                passages.append(txt)
            cur_words = [word]
        else:
            cur_words.append(word)
        prev_y, prev_x = wy, wx
    txt = " ".join(cur_words).strip()
    if len(txt) >= 3:
        passages.append(txt)
    return passages

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true", help="Print count and samples without writing files")
    args = ap.parse_args()

    t0 = time.time()
    tasks = []
    global_offset = 0
    for vol, fname in VOLUMES:
        pdf_path = os.path.join(ORIG_DIR, fname)
        url = NSURL.fileURLWithPath_(pdf_path)
        doc = Quartz.CGPDFDocumentCreateWithURL(url)
        n = Quartz.CGPDFDocumentGetNumberOfPages(doc) if doc else 0
        chunk_size = 250
        for s in range(1, n + 1, chunk_size):
            e = min(n, s + chunk_size - 1)
            tasks.append((vol, pdf_path, s, e, global_offset))
        global_offset += n

    raw_hits = []
    with ProcessPoolExecutor() as ex:
        for chunk_res in ex.map(_scan_volume_chunk, tasks):
            raw_hits.extend(chunk_res)

    raw_hits.sort(key=lambda r: r[0])

    entries = []
    with sqlite3.connect(f"file:{DB_PATH}?mode=ro", uri=True) as conn:
        for gp, vol, lp, blocks, score in raw_hits:
            row = conn.execute(
                "SELECT boxes_json, ocr_text FROM pages WHERE global_page = ?", (gp,)
            ).fetchone()
            boxes = json.loads(row[0]) if row and row[0] else []
            passages = extract_highlighted_words(boxes, blocks)
            entries.append({
                "g": gp,
                "v": vol,
                "p": lp,
                "s": score,
                "q": passages,
            })

    elapsed = time.time() - t0
    print(f"Scanned {global_offset:,} pages in {elapsed:.1f}s -> found {len(entries)} highlighted pages.")
    for item in entries[:5]:
        preview = " | ".join(item["q"])[:140] if item["q"] else "(no box text)"
        print(f"  Global #{item['g']} (Vol {item['v']} p.{item['p']}): {preview}")

    if not args.dry_run:
        with open(OUT_JSON, "w", encoding="utf-8") as f:
            json.dump(entries, f, ensure_ascii=False, indent=2)
        with open(OUT_JS, "w", encoding="utf-8") as f:
            f.write("window.TWELVE_HIGHLIGHTS = ")
            json.dump(entries, f, ensure_ascii=False, separators=(",", ":"))
            f.write(";\n")
        print(f"Wrote {OUT_JS} ({os.path.getsize(OUT_JS):,} bytes)")

if __name__ == "__main__":
    main()
