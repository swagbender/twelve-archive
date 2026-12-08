#!/usr/bin/env python3
import argparse, glob, hashlib, json, os, re, shutil, sqlite3, time
import Quartz, Vision
from Foundation import NSURL
from pypdf import PdfReader

ROOT = "/Users/cooleyo/Desktop/Twelve"
ORIG_DIR = os.path.join(ROOT, "Originals")
SPLIT_DIR = os.path.join(ROOT, "web_ready", "searchable_pdfs")
LOCAL_CACHE_DIR = os.path.expanduser("~/.cache/twelve")
WORK_DB_PATH = os.path.join(LOCAL_CACHE_DIR, "twelve_search.db")
FINAL_DB_PATH = os.path.join(ROOT, "twelve_search.db")
HTML_PATH = os.path.join(ROOT, "search.html")
FIXES_PATH = os.path.join(ROOT, "ocr_fixes.json")

VOLUMES = [
    ("I",   "Twelve - Book of Remembrance Volume I.pdf"),
    ("II",  "Twelve - Book of Remembrance Volume II.pdf"),
    ("III", "Twelve - Book of Remembrance Volume III.pdf"),
]

PATTERN = re.compile(
    r"Volume\s+([IVXLCDM]+)\s*-\s*Part\s+(\d+)-(\d+)\s*\((\d{4}-\d{2}-\d{2})\s+to\s+(\d{4}-\d{2}-\d{2})\)\.pdf$"
)


def extract_word_boxes(candidate, clean_fn):
    """Return list of [x, y, w, h, word] in Vision normalized coords (origin bottom-left)."""
    full_str = str(candidate.string())
    boxes = []
    for m in re.finditer(r"\S+", full_str):
        raw_word = m.group(0)
        cleaned = clean_fn(raw_word).strip()
        if not cleaned:
            continue
        ns_range = (m.start(), m.end() - m.start())
        try:
            box_obs, err = candidate.boundingBoxForRange_error_(ns_range, None)
            if box_obs is not None and err is None:
                rect = box_obs.boundingBox()
                boxes.append([
                    round(float(rect.origin.x), 5),
                    round(float(rect.origin.y), 5),
                    round(float(rect.size.width), 5),
                    round(float(rect.size.height), 5),
                    cleaned,
                ])
        except Exception:
            pass
    return boxes

def load_fixes():
    if not os.path.exists(FIXES_PATH):
        return [], []
    with open(FIXES_PATH, "r", encoding="utf-8") as f:
        data = json.load(f)
    custom_words = data.get("custom_words", [])
    rules = [(re.compile(pat, re.IGNORECASE), repl) for pat, repl in data.get("replacements", [])]
    return custom_words, rules

def clean_text(raw, rules):
    txt = raw
    for rx, repl in rules:
        txt = rx.sub(repl, txt)
    return txt

def init_db(conn):
    conn.executescript("""
    PRAGMA journal_mode=DELETE;
    PRAGMA synchronous=NORMAL;
    CREATE TABLE IF NOT EXISTS pages (
        global_page INTEGER PRIMARY KEY,
        volume TEXT NOT NULL,
        local_page INTEGER NOT NULL,
        grand_total INTEGER NOT NULL,
        split_file TEXT,
        date_range TEXT,
        stream_sha256 TEXT NOT NULL,
        raw_ocr_text TEXT NOT NULL,
        ocr_text TEXT NOT NULL,
        updated_at REAL NOT NULL
    );
    CREATE VIRTUAL TABLE IF NOT EXISTS pages_fts USING fts5(
        global_page UNINDEXED,
        ocr_text,
        tokenize='porter unicode61'
    );
    """)
    cols = {r[1] for r in conn.execute("PRAGMA table_info(pages)").fetchall()}
    if "raw_ocr_text" not in cols:
        conn.execute("ALTER TABLE pages ADD COLUMN raw_ocr_text TEXT NOT NULL DEFAULT ''")
        conn.execute("UPDATE pages SET raw_ocr_text = ocr_text WHERE raw_ocr_text = ''")
    try:
        conn.execute("ALTER TABLE pages ADD COLUMN boxes_json TEXT")
    except Exception:
        pass
    conn.commit()

def build_volume_lookup():
    lookup = {}
    for path in glob.glob(os.path.join(ROOT, "web_ready", "searchable_volumes", "*.pdf")):
        rel = os.path.relpath(path, ROOT)
        m = re.search(r"Volume\s+([IVXLCDM]+)\s*\(", os.path.basename(path))
        if m:
            lookup[m.group(1)] = rel
    return lookup

def build_split_lookup():
    folder_to_vol = {"Vol 1": "I", "Vol 2": "II", "Vol 3": "III"}
    lookup = {}
    vol_offsets = {}
    for path in sorted(glob.glob(os.path.join(ROOT, "web_ready", "searchable_pdfs", "Vol *", "*.pdf"))):
        rel = os.path.relpath(path, ROOT)
        bn = os.path.basename(path)
        sub = os.path.basename(os.path.dirname(path))
        vol = folder_to_vol.get(sub)
        if not vol:
            continue
        md = re.search(r"\((\d{4}-\d{2}-\d{2})\s+to\s+(\d{4}-\d{2}-\d{2})\)", bn)
        date_range = f"{md.group(1)} to {md.group(2)}" if md else ""
        n_pages = len(PdfReader(path).pages)
        start_p = vol_offsets.get(vol, 0) + 1
        end_p = start_p + n_pages - 1
        vol_offsets[vol] = end_p
        for lp in range(start_p, end_p + 1):
            lookup[(vol, lp)] = (rel, date_range, lp - start_p + 1)
    return lookup

def page_hash(pypdf_page):
    data = pypdf_page.get_contents()
    raw = data.get_data() if data is not None else b""
    return hashlib.sha256(raw).hexdigest()

def ocr_quartz_page(q_page, custom_words, rules=None, scale=2.8):
    bounds = q_page.boundsForBox_(Quartz.kPDFDisplayBoxMediaBox)
    w, h = int(bounds.size.width * scale), int(bounds.size.height * scale)

    cs = Quartz.CGColorSpaceCreateDeviceRGB()
    ctx = Quartz.CGBitmapContextCreate(None, w, h, 8, w * 4, cs, Quartz.kCGImageAlphaPremultipliedLast)
    Quartz.CGContextSetRGBFillColor(ctx, 1, 1, 1, 1)
    Quartz.CGContextFillRect(ctx, Quartz.CGRectMake(0, 0, w, h))
    Quartz.CGContextScaleCTM(ctx, scale, scale)
    q_page.drawWithBox_toContext_(Quartz.kPDFDisplayBoxMediaBox, ctx)
    cg_img = Quartz.CGBitmapContextCreateImage(ctx)

    req = Vision.VNRecognizeTextRequest.alloc().init()
    req.setRecognitionLevel_(Vision.VNRequestTextRecognitionLevelAccurate)
    req.setUsesLanguageCorrection_(True)
    if custom_words:
        req.setCustomWords_(custom_words)
    if hasattr(Vision, "VNRecognizeTextRequestRevision3"):
        req.setRevision_(Vision.VNRecognizeTextRequestRevision3)

    handler = Vision.VNImageRequestHandler.alloc().initWithCGImage_options_(cg_img, None)
    handler.performRequests_error_([req], None)

    lines = []
    boxes = []
    cleaner = (lambda w: clean_text(w, rules)) if rules else (lambda w: w)
    for obs in (req.results() or []):
        cand = obs.topCandidates_(1)
        if cand:
            lines.append(cand[0].string())
            boxes.extend(extract_word_boxes(cand[0], cleaner))
    return "\n".join(lines), boxes

def reclean_all(conn, rules):
    rows = conn.execute("SELECT global_page, raw_ocr_text FROM pages").fetchall()
    conn.execute("DELETE FROM pages_fts")
    for gp, raw in rows:
        cleaned = clean_text(raw, rules)
        conn.execute("UPDATE pages SET ocr_text = ? WHERE global_page = ?", (cleaned, gp))
        conn.execute("INSERT INTO pages_fts (global_page, ocr_text) VALUES (?, ?)", (gp, cleaned))
    conn.commit()
    return len(rows)

def export_search_html(conn, base_url="", out_path=None):
    prefix = base_url.rstrip("/") + "/" if base_url else ""
    split_lookup = build_split_lookup()
    vol_lookup = build_volume_lookup()
    rows = conn.execute(
        "SELECT global_page, volume, local_page, grand_total, split_file, date_range, ocr_text FROM pages ORDER BY global_page"
    ).fetchall()
    records = [
        {
            "g": r[0], "v": r[1], "l": r[2], "t": r[3],
            "f": r[4] or "", "sp": split_lookup.get((r[1], r[2]), ("", "", 1))[2],
            "vf": vol_lookup.get(r[1], ""),
            "d": r[5] or "", "x": r[6]
        }
        for r in rows
    ]
    html = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#08090d">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="icon.svg">
<title>TWELVE — Book of Remembrance ({len(records):,} Pages)</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,400&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
<style>
  :root {{
    --bg: #08090d;
    --surface: rgba(18, 21, 30, 0.82);
    --surface-solid: #12151e;
    --surface-hover: #181d29;
    --border: rgba(212, 175, 55, 0.18);
    --border-subtle: rgba(255, 255, 255, 0.08);
    --gold: #d4af37;
    --gold-soft: #f3d98b;
    --blue: #8ab4f8;
    --sage: #81c995;
    --text: #eceef4;
    --muted: #8e96aa;
    color-scheme: dark;
  }}
  * {{ box-sizing: border-box; }}
  body {{
    font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
    max-width: 1020px;
    margin: 0 auto;
    padding: 2.5rem 1.25rem 4rem;
    background:
      radial-gradient(ellipse 80% 45% at 50% -10%, rgba(212, 175, 55, 0.12), transparent 65%),
      radial-gradient(ellipse 60% 40% at 85% 20%, rgba(138, 180, 248, 0.06), transparent 60%),
      var(--bg);
    color: var(--text);
    min-height: 100vh;
    line-height: 1.5;
  }}
  .hero {{
    text-align: center;
    margin-bottom: 2rem;
    padding-bottom: 1.5rem;
    border-bottom: 1px solid var(--border-subtle);
    position: relative;
  }}
  .crest {{
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    border-radius: 50%;
    border: 1px solid var(--border);
    background: rgba(212, 175, 55, 0.06);
    color: var(--gold-soft);
    font-family: 'Cormorant Garamond', Georgia, serif;
    font-weight: 700;
    font-size: 1rem;
    letter-spacing: 0.12em;
    margin-bottom: 0.75rem;
    box-shadow: 0 0 24px rgba(212, 175, 55, 0.14);
  }}
  h1 {{
    font-family: 'Cormorant Garamond', Georgia, serif;
    font-size: clamp(2.1rem, 4vw, 2.85rem);
    font-weight: 600;
    letter-spacing: 0.22em;
    text-transform: uppercase;
    margin: 0;
    color: #fff;
  }}
  .subtitle {{
    font-family: 'Cormorant Garamond', Georgia, serif;
    font-style: italic;
    font-size: 1.15rem;
    color: var(--gold-soft);
    margin: 0.25rem 0 0.65rem;
    letter-spacing: 0.04em;
  }}
  .pill-row {{
    display: flex;
    justify-content: center;
    flex-wrap: wrap;
    gap: 0.5rem;
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.74rem;
    color: var(--muted);
  }}
  .pill {{
    padding: 0.2rem 0.65rem;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.03);
    border: 1px solid var(--border-subtle);
  }}
  .search-shell {{
    background: var(--surface);
    backdrop-filter: blur(12px);
    border: 1px solid var(--border);
    border-radius: 14px;
    padding: 1rem 1.15rem;
    box-shadow: 0 18px 40px rgba(0, 0, 0, 0.45);
  }}
  .search-input-wrap {{
    position: relative;
    display: flex;
    align-items: center;
  }}
  input[type="search"] {{
    width: 100%;
    font-family: 'Inter', sans-serif;
    font-size: 1.05rem;
    padding: 0.85rem 3rem 0.85rem 1rem;
    border-radius: 10px;
    border: 1px solid var(--border-subtle);
    background: #0c0e14;
    color: #fff;
    transition: border-color 0.2s, box-shadow 0.2s;
  }}
  input[type="search"]:focus {{
    outline: none;
    border-color: var(--gold);
    box-shadow: 0 0 0 3px rgba(212, 175, 55, 0.16);
  }}
  .kbd-hint {{
    position: absolute;
    right: 0.85rem;
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.75rem;
    color: var(--muted);
    background: rgba(255, 255, 255, 0.05);
    border: 1px solid var(--border-subtle);
    padding: 0.12rem 0.45rem;
    border-radius: 5px;
    pointer-events: none;
  }}
  .controls-row {{
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem 1rem;
    margin-top: 0.85rem;
    align-items: center;
    justify-content: space-between;
    font-size: 0.84rem;
  }}
  #filters {{
    display: flex;
    flex-wrap: wrap;
    gap: 0.65rem;
    align-items: center;
  }}
  label {{
    color: var(--muted);
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    cursor: pointer;
    user-select: none;
  }}
  select, input[type="date"] {{
    font-family: 'Inter', sans-serif;
    font-size: 0.82rem;
    padding: 0.38rem 0.6rem;
    border-radius: 7px;
    border: 1px solid var(--border-subtle);
    background: #0c0e14;
    color: var(--text);
  }}
  select:focus, input[type="date"]:focus {{
    outline: none;
    border-color: var(--gold);
  }}
  button {{
    font-family: 'Inter', sans-serif;
    font-size: 0.8rem;
    padding: 0.4rem 0.75rem;
    border-radius: 7px;
    border: 1px solid var(--border-subtle);
    background: rgba(255, 255, 255, 0.04);
    color: var(--text);
    cursor: pointer;
    transition: background 0.15s, border-color 0.15s;
  }}
  button:hover {{
    background: rgba(212, 175, 55, 0.12);
    border-color: var(--border);
  }}
  input[type="checkbox"] {{ accent-color: var(--gold); }}
  .meta {{
    font-family: 'JetBrains Mono', monospace;
    color: var(--muted);
    font-size: 0.78rem;
    margin: 0.75rem 0.25rem 1rem;
  }}
  details#browse-drawer {{
    margin: 0 0 1.5rem;
    background: var(--surface);
    border: 1px solid var(--border-subtle);
    border-radius: 12px;
    padding: 0.85rem 1.15rem;
    transition: border-color 0.2s;
  }}
  details#browse-drawer[open] {{ border-color: var(--border); }}
  details#browse-drawer > summary {{
    cursor: pointer;
    color: var(--gold-soft);
    font-weight: 500;
    font-size: 0.92rem;
    letter-spacing: 0.02em;
    user-select: none;
    list-style: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }}
  details#browse-drawer > summary::-webkit-details-marker {{ display: none; }}
  details#browse-drawer > summary::after {{
    content: "Expand ▾";
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.75rem;
    color: var(--muted);
  }}
  details#browse-drawer[open] > summary::after {{ content: "Collapse ▴"; }}
  #browse-content a {{
    transition: transform 0.15s ease, border-color 0.15s ease, background 0.15s ease;
  }}
  #browse-content a:hover {{
    transform: translateY(-1px);
    border-color: var(--gold) !important;
    background: #161b26 !important;
  }}
  .card {{
    background: var(--surface);
    border: 1px solid var(--border-subtle);
    border-left: 3px solid var(--gold);
    border-radius: 10px;
    padding: 1rem 1.25rem;
    margin-bottom: 0.9rem;
    transition: border-color 0.18s, transform 0.18s;
  }}
  .card:hover {{
    border-color: var(--border);
    transform: translateY(-1px);
  }}
  .hdr {{
    font-family: 'Cormorant Garamond', Georgia, serif;
    font-size: 1.2rem;
    font-weight: 700;
    color: #fff;
    margin-bottom: 0.25rem;
    letter-spacing: 0.02em;
  }}
  .sub {{
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.76rem;
    color: var(--muted);
    margin-bottom: 0.65rem;
  }}
  .sub a {{ text-decoration: none; }}
  .sub a:hover {{ text-decoration: underline; }}
  pre {{
    white-space: pre-wrap;
    font-family: 'Inter', sans-serif;
    font-size: 0.92rem;
    color: #dce1ec;
    margin: 0;
    line-height: 1.58;
  }}
  mark {{
    background: rgba(212, 175, 55, 0.28);
    color: var(--gold-soft);
    border-bottom: 1px solid var(--gold);
    padding: 0 3px;
    border-radius: 3px;
  }}
  body::before {{
    content: "";
    position: fixed;
    inset: 0;
    pointer-events: none;
    z-index: 9999;
    opacity: 0.032;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
  }}
  .hero {{
    position: relative;
    overflow: hidden;
  }}
  .hero > * {{
    position: relative;
    z-index: 1;
  }}
  .hero::before {{
    content: "";
    position: absolute;
    top: -15px;
    left: 50%;
    transform: translateX(-50%);
    width: 460px;
    height: 230px;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(212, 175, 55, 0.34) 0%, rgba(212, 175, 55, 0.10) 45%, rgba(212, 175, 55, 0) 74%);
    pointer-events: none;
    animation: auraPulse 5s ease-in-out infinite;
    z-index: 0;
  }}
  @keyframes auraPulse {{
    0%, 100% {{ opacity: 0.45; transform: translateX(-50%) scale(0.92); }}
    50% {{ opacity: 1; transform: translateX(-50%) scale(1.12); }}
  }}
  @keyframes cardReveal {{
    from {{ opacity: 0; transform: translateY(6px); }}
    to {{ opacity: 1; transform: translateY(0); }}
  }}
  #results .card {{
    animation: cardReveal 0.22s ease both;
  }}
  .sparkline-shell {{
    margin: 0.85rem auto 0;
    padding: 0.65rem 0.85rem 0.55rem;
    background: rgba(16, 19, 28, 0.72);
    border: 1px solid rgba(212, 175, 55, 0.18);
    border-radius: 10px;
  }}
  .sparkline-hdr {{
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.72rem;
    color: var(--muted);
    margin-bottom: 6px;
  }}
  .sparkline-bars {{
    display: flex;
    align-items: flex-end;
    gap: 2px;
    height: 38px;
    width: 100%;
  }}
  .spark-bar {{
    flex: 1;
    min-width: 2px;
    background: rgba(212, 175, 55, 0.22);
    border-radius: 2px 2px 0 0;
    cursor: pointer;
    transition: background 0.18s ease, height 0.25s ease, transform 0.15s ease;
  }}
  .spark-bar:hover {{
    background: rgba(212, 175, 55, 0.65);
    transform: scaleY(1.06);
  }}
  .spark-bar.has-hits {{
    background: linear-gradient(180deg, #f3d266 0%, #c89d28 100%);
    box-shadow: 0 0 6px rgba(212, 175, 55, 0.35);
  }}
  .spark-bar.is-selected {{
    background: #38bdf8;
    box-shadow: 0 0 8px rgba(56, 189, 248, 0.55);
  }}
  .serendipity-shell {{
    margin: 0.9rem 0 1rem;
    padding: 0.9rem 1.05rem;
    background: linear-gradient(145deg, rgba(22, 26, 38, 0.92), rgba(13, 16, 24, 0.95));
    border: 1px solid rgba(212, 175, 55, 0.26);
    border-radius: 12px;
  }}
  .serendipity-top {{
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    margin-bottom: 0.55rem;
  }}
  .serendipity-title {{
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.78rem;
    letter-spacing: 0.04em;
    color: var(--gold-soft);
    text-transform: uppercase;
  }}
  .btn-dice {{
    background: rgba(212, 175, 55, 0.14);
    border: 1px solid rgba(212, 175, 55, 0.42);
    color: var(--gold-soft);
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.74rem;
    padding: 4px 10px;
    border-radius: 7px;
    cursor: pointer;
    transition: background 0.15s ease, transform 0.12s ease;
  }}
  .btn-dice:hover {{
    background: rgba(212, 175, 55, 0.26);
  }}
  .btn-dice:active {{
    transform: scale(0.97);
  }}
  /* Card action buttons (Peek & Star) */
  .card-hdr-row {{
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 10px;
  }}
  .card-actions {{
    display: flex;
    gap: 6px;
    flex-shrink: 0;
  }}
  .btn-card-act {{
    background: rgba(255, 255, 255, 0.04);
    border: 1px solid rgba(212, 175, 55, 0.28);
    color: var(--gold-soft);
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.72rem;
    padding: 3px 8px;
    border-radius: 6px;
    cursor: pointer;
    transition: background 0.15s ease, border-color 0.15s ease, transform 0.1s ease;
  }}
  .btn-card-act:hover {{
    background: rgba(212, 175, 55, 0.18);
    border-color: rgba(212, 175, 55, 0.55);
  }}
  .btn-card-act.is-starred {{
    background: rgba(212, 175, 55, 0.24);
    border-color: var(--gold);
    color: #fff3c4;
  }}
  /* Trending in Results Entity Pulse */
  .entity-pulse {{
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    margin: 0.5rem 0 0.9rem;
    padding: 0.55rem 0.75rem;
    background: rgba(16, 19, 28, 0.72);
    border: 1px solid rgba(212, 175, 55, 0.18);
    border-radius: 10px;
  }}
  .entity-pulse-lbl {{
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.7rem;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--muted);
    margin-right: 4px;
  }}
  .entity-pill {{
    background: rgba(212, 175, 55, 0.1);
    border: 1px solid rgba(212, 175, 55, 0.3);
    color: var(--gold-soft);
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.72rem;
    padding: 3px 9px;
    border-radius: 999px;
    cursor: pointer;
    transition: background 0.15s ease, transform 0.12s ease;
  }}
  .entity-pill:hover {{
    background: rgba(212, 175, 55, 0.24);
    transform: translateY(-1px);
  }}
  .entity-pill span {{
    opacity: 0.68;
    font-size: 0.66rem;
    margin-left: 4px;
  }}
  /* Saved Passages Drawer */
  #bookmarks-drawer {{
    margin: 0.75rem 0 0.9rem;
    padding: 0.65rem 0.9rem;
    background: rgba(16, 19, 28, 0.78);
    border: 1px solid rgba(212, 175, 55, 0.24);
    border-radius: 10px;
  }}
  #bookmarks-drawer summary {{
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.8rem;
    color: var(--gold-soft);
    cursor: pointer;
    user-select: none;
  }}
  .bm-item {{
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    padding: 7px 10px;
    background: rgba(255, 255, 255, 0.03);
    border: 1px solid rgba(255, 255, 255, 0.07);
    border-radius: 8px;
    font-size: 0.82rem;
  }}
  .bm-meta {{
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.74rem;
    color: var(--gold-soft);
  }}
  .bm-snippet {{
    color: var(--muted);
    font-size: 0.78rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 520px;
  }}
  /* Quick-Peek Side Drawer */
  .peek-backdrop {{
    position: fixed;
    inset: 0;
    background: rgba(4, 6, 10, 0.68);
    backdrop-filter: blur(3px);
    z-index: 10000;
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.2s ease;
  }}
  .peek-backdrop.open {{
    opacity: 1;
    pointer-events: auto;
  }}
  .peek-drawer {{
    position: fixed;
    top: 0;
    right: 0;
    width: min(640px, 94vw);
    height: 100vh;
    background: linear-gradient(180deg, #111520 0%, #0a0c12 100%);
    border-left: 1px solid rgba(212, 175, 55, 0.35);
    box-shadow: -12px 0 40px rgba(0, 0, 0, 0.65);
    z-index: 10001;
    display: flex;
    flex-direction: column;
    transform: translateX(100%);
    transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1);
  }}
  .peek-drawer.open {{
    transform: translateX(0);
  }}
  .peek-head {{
    padding: 1rem 1.2rem;
    border-bottom: 1px solid rgba(212, 175, 55, 0.2);
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
  }}
  .peek-title {{
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.85rem;
    color: var(--gold-soft);
    font-weight: 600;
  }}
  .peek-sub {{
    padding: 0.55rem 1.2rem;
    background: rgba(255, 255, 255, 0.02);
    border-bottom: 1px solid rgba(255, 255, 255, 0.06);
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.74rem;
    color: var(--muted);
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
  }}
  .peek-body {{
    flex: 1;
    overflow-y: auto;
    padding: 1.25rem;
  }}
  .peek-body pre {{
    font-size: 0.96rem;
    line-height: 1.68;
    color: #e6ebf5;
  }}
  .peek-foot {{
    padding: 0.85rem 1.2rem;
    border-top: 1px solid rgba(212, 175, 55, 0.2);
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
  }}
  .ocr-fix-panel {{
    display: none;
    padding: 0.9rem 1.2rem;
    background: rgba(212, 175, 55, 0.06);
    border-bottom: 1px solid rgba(212, 175, 55, 0.28);
    gap: 8px;
    flex-direction: column;
  }}
  .ocr-fix-panel.open {{
    display: flex;
  }}
  .ocr-fix-panel label {{
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.7rem;
    color: var(--gold-soft);
    display: flex;
    flex-direction: column;
    gap: 4px;
  }}
  .ocr-fix-panel textarea {{
    width: 100%;
    min-height: 54px;
    background: #0b0e16;
    border: 1px solid rgba(212, 175, 55, 0.35);
    border-radius: 7px;
    color: #f1f5f9;
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.78rem;
    padding: 7px 9px;
    resize: vertical;
  }}
  .bm-toolbar {{
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 8px;
    padding-bottom: 6px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  }}
  .ocr-queue-box {{
    margin-top: 4px;
    padding-top: 8px;
    border-top: 1px solid rgba(212, 175, 55, 0.22);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }}
  .ocr-queue-list {{
    max-height: 130px;
    overflow-y: auto;
    display: grid;
    gap: 5px;
  }}
  .ocr-queue-item {{
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    padding: 5px 8px;
    background: rgba(0, 0, 0, 0.35);
    border: 1px solid rgba(255, 255, 255, 0.08);
    border-radius: 6px;
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.7rem;
    color: #dbe3f0;
  }}
  .ocr-queue-text {{
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }}
  .card.is-active-card {{
    border-color: var(--gold-soft) !important;
    box-shadow: 0 0 0 1px rgba(212, 175, 55, 0.45), 0 8px 24px rgba(0, 0, 0, 0.45);
  }}
  .insights-strip {{
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-top: 8px;
    padding-top: 8px;
    border-top: 1px solid rgba(255, 255, 255, 0.08);
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.7rem;
  }}
  .vol-dist-group {{
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }}
  .vol-pill {{
    cursor: pointer;
    padding: 2px 8px;
    border-radius: 999px;
    border: 1px solid rgba(212, 175, 55, 0.28);
    background: rgba(255, 255, 255, 0.04);
    color: var(--text);
    font-family: inherit;
    font-size: 0.68rem;
  }}
  .vol-pill:hover, .vol-pill.active {{
    border-color: var(--gold-soft);
    background: rgba(212, 175, 55, 0.18);
    color: var(--gold-soft);
  }}
  .concept-chips {{
    display: flex;
    align-items: center;
    gap: 5px;
    flex-wrap: wrap;
  }}
  .concept-chip {{
    cursor: pointer;
    padding: 2px 7px;
    border-radius: 5px;
    border: 1px solid rgba(138, 180, 248, 0.25);
    background: rgba(138, 180, 248, 0.08);
    color: #9ec1ff;
    font-family: inherit;
    font-size: 0.67rem;
  }}
  .concept-chip:hover {{
    background: rgba(138, 180, 248, 0.2);
    border-color: #8ab4f8;
  }}
  .reader-resume-bar {{
    max-width: 1120px;
    margin: 10px auto 0;
    padding: 10px 14px;
    border-radius: 10px;
    border: 1px solid rgba(212, 175, 55, 0.28);
    background: rgba(212, 175, 55, 0.06);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.74rem;
  }}
  .reader-vol-btns {{
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
    align-items: center;
  }}
  .peek-drawer.is-wide {{
    width: min(1140px, 96vw) !important;
    max-width: 96vw !important;
  }}
  .peek-drawer.is-fullpage {{
    width: 100vw !important;
    max-width: 100vw !important;
    height: 100vh !important;
    max-height: 100vh !important;
    top: 0 !important;
    right: 0 !important;
    bottom: 0 !important;
    left: 0 !important;
    border-radius: 0 !important;
    border: none !important;
  }}
  .peek-body.is-split {{
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 14px;
    align-items: start;
  }}
  .peek-body.is-split > * {{
    min-width: 0;
    width: 100%;
  }}
  @media (max-width: 820px) {{
    .peek-body.is-split {{
      display: flex !important;
      flex-direction: column !important;
      align-items: stretch !important;
      gap: 12px !important;
    }}
    .peek-body.is-split > .pdf-pane,
    .peek-body.is-split > .ocr-spread-wrap,
    .peek-body.is-split #peek-pre {{
      position: static !important;
      width: 100% !important;
      max-width: 100% !important;
      min-width: 0 !important;
      flex: 0 0 auto !important;
    }}
  }}
  .pdf-pane {{
    display: none;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    background: rgba(0, 0, 0, 0.35);
    border: 1px solid rgba(255, 255, 255, 0.08);
    border-radius: 8px;
    padding: 10px;
    overflow: auto;
  }}
  .pdf-pane.open {{
    display: flex;
  }}
  .pdf-toolbar {{
    width: 100%;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.69rem;
    color: var(--muted);
  }}
  .pdf-canvas-row {{
    display: flex;
    justify-content: center;
    align-items: flex-start;
    gap: 12px;
    width: 100%;
    flex-wrap: nowrap;
  }}
  .pdf-canvas-row.is-spread canvas {{
    max-width: calc(50% - 6px);
  }}
  #peek-pdf-canvas, #peek-pdf-canvas-2 {{
    max-width: 100%;
    height: auto;
    border-radius: 4px;
    box-shadow: 0 4px 18px rgba(0, 0, 0, 0.5);
    background: #fff;
  }}
  .ocr-spread-wrap {{
    display: grid;
    grid-template-columns: 1fr;
    gap: 14px;
    width: 100%;
  }}
  .ocr-spread-wrap.is-spread {{
    grid-template-columns: 1fr 1fr;
  }}
  @media (max-width: 820px) {{
    .pdf-canvas-row.is-spread {{
      flex-wrap: wrap;
    }}
    .pdf-canvas-row.is-spread canvas {{
      max-width: 100%;
    }}
    .ocr-spread-wrap.is-spread {{
      grid-template-columns: 1fr;
    }}
  }}
  .peek-jump-wrap {{
    display: flex;
    align-items: center;
    gap: 5px;
    flex-wrap: wrap;
    justify-content: center;
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.72rem;
    color: var(--muted);
  }}
  .peek-jump-wrap select,
  .peek-jump-wrap input {{
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid rgba(212, 175, 55, 0.28);
    border-radius: 6px;
    color: var(--text);
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.72rem;
    padding: 3px 6px;
  }}
  .peek-jump-wrap input {{
    width: 68px;
    text-align: center;
  }}
</style>
</head>
<body data-base-url="{prefix}">
<header class="hero">
  <div class="crest">XII</div>
  <h1>Twelve</h1>
  <div class="subtitle">Book of Remembrance &bull; Digital Codex &amp; Full-Text Archive</div>
  <div class="pill-row">
    <span class="pill">Volumes I &ndash; III</span>
    <span class="pill">{len(records):,} Indexed Pages</span>
    <span class="pill">2021 &ndash; 2026</span>
  </div>
</header>

<section class="search-shell">
  <div class="search-input-wrap">
    <input id="q" type="search" placeholder="Search handwritten entries, dates (e.g. 5/2/21), names, or phrases..." autofocus>
    <span class="kbd-hint">/</span>
  </div>
  <div class="controls-row">
    <div id="filters">
      <label>Volume
        <select id="volFilter">
          <option value="">All Volumes</option>
          <option value="I">Volume I</option>
          <option value="II">Volume II</option>
          <option value="III">Volume III</option>
        </select>
      </label>
      <label>From
        <input type="date" id="dateFrom" />
      </label>
      <label>To
        <input type="date" id="dateTo" />
      </label>
      <button type="button" id="clearFilters">Reset</button>
    </div>
    <label><input id="fuzzy" type="checkbox" checked> Fuzzy OCR match</label>
  </div>
  <div id="sparkline-box" class="sparkline-shell" style="display:none;">
    <div class="sparkline-hdr">
      <span id="sparkline-label">Chronological Density (2021 &ndash; 2026)</span>
      <span id="sparkline-hover">Click any month bar to filter</span>
    </div>
    <div id="sparkline-bars" class="sparkline-bars"></div>
    <div id="insights-strip" class="insights-strip" style="display:none;">
      <div id="vol-dist-group" class="vol-dist-group"></div>
      <div id="concept-chips" class="concept-chips"></div>
    </div>
  </div>
</section>

<div class="meta" id="stats">Indexed {len(records):,} pages. Press / to search or expand the codex below.</div>
<div id="reader-resume-bar" class="reader-resume-bar" style="display:none;"></div>

<details id="bookmarks-drawer" style="display:none;">
  <summary id="bookmarks-summary">Saved Passages (0)</summary>
  <div class="bm-toolbar">
    <button type="button" id="bm-export-btn" class="btn-card-act">Export JSON</button>
    <button type="button" id="bm-import-btn" class="btn-card-act">Import JSON</button>
    <input type="file" id="bm-import-file" accept=".json,application/json" style="display:none;" />
  </div>
  <div id="bookmarks-list" style="margin-top:10px;display:grid;gap:8px;"></div>
</details>

<section id="serendipity-box" class="serendipity-shell" style="display:none;"></section>

<details id="browse-drawer">
  <summary>Browse Volumes &amp; Split Parts (3 Volumes &bull; 36 Parts)</summary>
  <div id="browse-content" style="margin-top:12px;display:grid;gap:14px;"></div>
</details>

<div id="entity-pulse-box" class="entity-pulse" style="display:none;"></div>

<div id="results"></div>

<div id="peek-backdrop" class="peek-backdrop"></div>
<aside id="peek-drawer" class="peek-drawer" aria-hidden="true">
  <div class="peek-head">
    <span id="peek-title" class="peek-title">Page Preview</span>
    <div style="display:flex;gap:6px;flex-wrap:wrap;">
      <button type="button" id="peek-view-mode-btn" class="btn-card-act" title="Toggle OCR Text, PDF Scan, or Side-by-Side Split View">View: OCR</button>
      <button type="button" id="peek-spread-btn" class="btn-card-act" title="Toggle 1-page or 2-page notebook spread (shortcut: s)">1-Page</button>
      <button type="button" id="peek-fullpage-btn" class="btn-card-act" title="Expand reader to full page (shortcut: m)">Full Page</button>
      <button type="button" id="peek-copy-link-btn" class="btn-card-act" title="Copy deep link to this page">Copy Link</button>
      <button type="button" id="peek-fix-toggle-btn" class="btn-card-act">Fix OCR</button>
      <button type="button" id="peek-cite-btn" class="btn-card-act">Cite</button>
      <button type="button" id="peek-star-btn" class="btn-card-act">&#9734; Save</button>
      <button type="button" id="peek-close-btn" class="btn-card-act">&times; Close</button>
    </div>
  </div>
  <div id="peek-sub" class="peek-sub"></div>
  <div id="ocr-fix-panel" class="ocr-fix-panel">
    <div style="font-family:'JetBrains Mono',monospace;font-size:0.72rem;color:var(--muted);">
      Highlight misread text below to auto-fill, edit Corrected Text, then click <strong>+ Queue Fix</strong> to collect multiple edits across pages.
    </div>
    <label>Original Misread OCR Text
      <textarea id="ocr-fix-bad" placeholder="Select misread text in the page below or paste here..."></textarea>
    </label>
    <label>Corrected Text
      <textarea id="ocr-fix-good" placeholder="Type the corrected text..."></textarea>
    </label>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
      <button type="button" id="ocr-fix-add-queue" class="btn-card-act is-starred">+ Queue Fix</button>
      <button type="button" id="ocr-fix-copy-cmd" class="btn-card-act">Copy Single Command</button>
      <button type="button" id="ocr-fix-copy-json" class="btn-card-act">Copy JSON Rule</button>
      <span id="ocr-fix-status" style="font-family:'JetBrains Mono',monospace;font-size:0.7rem;color:#81c995;"></span>
    </div>
    <div id="ocr-queue-box" class="ocr-queue-box" style="display:none;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
        <span id="ocr-queue-count" style="font-family:'JetBrains Mono',monospace;font-size:0.72rem;color:var(--gold-soft);">Queued Fixes (0)</span>
        <div style="display:flex;gap:6px;">
          <button type="button" id="ocr-queue-copy-batch" class="btn-card-act is-starred">Copy Batch Command (0)</button>
          <button type="button" id="ocr-queue-clear" class="btn-card-act">Clear</button>
        </div>
      </div>
      <div id="ocr-queue-list" class="ocr-queue-list"></div>
    </div>
  </div>
  <div id="peek-body" class="peek-body">
    <div id="peek-pdf-pane" class="pdf-pane">
      <div class="pdf-toolbar">
        <span id="peek-pdf-status">Loading PDF scan...</span>
        <div style="display:flex;gap:5px;">
          <button type="button" id="pdf-zoom-out" class="btn-card-act" title="Zoom out">&minus;</button>
          <button type="button" id="pdf-zoom-reset" class="btn-card-act" title="Reset zoom">100%</button>
          <button type="button" id="pdf-zoom-in" class="btn-card-act" title="Zoom in">+</button>
        </div>
      </div>
      <div id="pdf-canvas-row" class="pdf-canvas-row">
        <canvas id="peek-pdf-canvas"></canvas>
        <canvas id="peek-pdf-canvas-2" style="display:none;"></canvas>
      </div>
    </div>
    <div id="ocr-spread-wrap" class="ocr-spread-wrap">
      <pre id="peek-pre"></pre>
      <pre id="peek-pre-2" style="display:none;"></pre>
    </div>
  </div>
  <div class="peek-foot">
    <button type="button" id="peek-prev-btn" class="btn-card-act">&larr; Prev</button>
    <div class="peek-jump-wrap">
      <select id="peek-jump-vol" aria-label="Jump volume">
        <option value="I">Vol I</option>
        <option value="II">Vol II</option>
        <option value="III">Vol III</option>
        <option value="G">Global</option>
      </select>
      <span>p.</span>
      <input type="number" id="peek-jump-num" min="1" inputmode="numeric" placeholder="Page" aria-label="Jump page number" />
      <button type="button" id="peek-jump-go" class="btn-card-act">Go</button>
      <span id="peek-pos"></span>
    </div>
    <button type="button" id="peek-next-btn" class="btn-card-act">Next &rarr;</button>
  </div>
</aside>
<script>

function matchesFilters(p, volVal, dFrom, dTo) {{
  if (volVal && p.v !== volVal) return false;
  if (dFrom || dTo) {{
    const parts = (p.d || "").split(" to ");
    const pStart = parts[0] || "";
    const pEnd = parts[1] || pStart;
    if (dFrom && pEnd && pEnd < dFrom) return false;
    if (dTo && pStart && pStart > dTo) return false;
  }}
  return true;
}}

function makeCompactSnippet(text, terms) {{
  const lines = (text || "").split(new RegExp("\\r?\\n"));
  if (lines.length <= 6) return {{ compact: text, truncated: false }};
  let hitIdx = 0;
  if (terms && terms.length) {{
    const lowerTerms = terms.map(t => t.toLowerCase());
    const found = lines.findIndex(ln => lowerTerms.some(t => ln.toLowerCase().includes(t)));
    if (found >= 0) hitIdx = found;
  }}
  const start = Math.max(0, hitIdx - 2);
  const end = Math.min(lines.length, start + 5);
  return {{ compact: lines.slice(start, end).join(String.fromCharCode(10)), truncated: true }};
}}

const PAGE_BY_G = new Map();
const LAST_HIGHLIGHT_RE = new Map();

window.toggleFullText = function(btn) {{
  const card = btn.closest(".card");
  const pre = card && card.querySelector("pre[data-g]");
  if (!pre) return;
  const g = Number(pre.dataset.g);
  const p = PAGE_BY_G.get(g);
  if (!p) return;
  const re = LAST_HIGHLIGHT_RE.get(g) || null;
  const expanded = btn.dataset.expanded === "1";
  if (expanded) {{
    const terms = (qEl.value || "").trim().split(new RegExp("\\s+")).filter(Boolean);
    const snip = makeCompactSnippet(p.x, terms);
    pre.innerHTML = re ? esc(snip.compact).replace(re, '<mark>$1</mark>') : esc(snip.compact);
    btn.dataset.expanded = "0";
    btn.textContent = "Show full page text";
  }} else {{
    pre.innerHTML = re ? esc(p.x).replace(re, '<mark>$1</mark>') : esc(p.x);
    btn.dataset.expanded = "1";
    btn.textContent = "Collapse text";
  }}
}};

const PAGES = {json.dumps(records)};
const qEl = document.getElementById('q');
const fuzzyEl = document.getElementById('fuzzy');
const resEl = document.getElementById('results');
const statsEl = document.getElementById('stats');
function esc(s) {{ return String(s || "").replace(/[&<>]/g, c => ({{'&':'&amp;','<':'&lt;','>':'&gt;'}}[c])); }}

function editDist(a, b) {{
  if (Math.abs(a.length - b.length) > 2) return 99;
  const dp = Array.from({{length: a.length + 1}}, (_, i) => i);
  for (let j = 1; j <= b.length; j++) {{
    let prev = dp[0];
    dp[0] = j;
    for (let i = 1; i <= a.length; i++) {{
      const tmp = dp[i];
      dp[i] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[i], dp[i - 1]);
      prev = tmp;
    }}
  }}
  return dp[a.length];
}}

for (const _p of PAGES) PAGE_BY_G.set(_p.g, _p);

function renderPageCard(p, re, idx = 0, terms = []) {{
  const delay = Math.min(idx * 18, 220);
  if (re) LAST_HIGHLIGHT_RE.set(p.g, re);
  else LAST_HIGHLIGHT_RE.delete(p.g);
  const snip = makeCompactSnippet(p.x, terms);
  const shownText = snip.truncated ? snip.compact : p.x;
  const shownHtml = re ? esc(shownText).replace(re, '<mark>$1</mark>') : esc(shownText);
  const isStarred = window.isPageStarred ? window.isPageStarred(p.g) : false;
  const starCls = isStarred ? "btn-card-act is-starred" : "btn-card-act";
  const starTxt = isStarred ? "&#9733; Saved" : "&#9734; Save";
  const toggleBtn = snip.truncated
    ? `<button type="button" class="toggle-btn" data-expanded="0" onclick="toggleFullText(this)" style="margin-top:8px;background:rgba(212,175,55,0.12);border:1px solid rgba(212,175,55,0.32);color:#e7c96b;font-family:'JetBrains Mono',monospace;font-size:0.72rem;padding:4px 9px;border-radius:6px;cursor:pointer;">Show full page text</button>`
    : "";
  return `
    <div class="card" style="animation-delay:${{delay}}ms;">
      <div class="card-hdr-row">
        <div class="hdr">Page ${{p.g.toLocaleString()}} of ${{p.t.toLocaleString()}} — Volume ${{p.v}} (Vol. p. ${{p.l}})</div>
        <div class="card-actions">
          <button type="button" class="btn-card-act" onclick="openPeekDrawer(${{p.g}})">Peek</button>
          <button type="button" class="btn-card-act" onclick="copyPageCitation(${{p.g}}, this)">Cite</button>
          <button type="button" class="${{starCls}}" data-star-g="${{p.g}}" onclick="toggleStarPage(${{p.g}})">${{starTxt}}</button>
        </div>
      </div>
      <div class="sub">${{esc(p.d)}} &bull; <a style="color:#8ab4f8" href="{prefix}${{encodeURI(p.f.replace("web_ready/numbered_pdfs/", "web_ready/searchable_pdfs/"))}}#page=${{p.sp}}" target="_blank">Split Part (p. ${{p.sp}})</a>${{p.vf ? ` &bull; <a style="color:#81c995" href="{prefix}${{encodeURI(p.vf)}}#page=${{p.l}}" target="_blank">Full Vol ${{p.v}} (p. ${{p.l}})</a>` : ""}}</div>
      <pre data-g="${{p.g}}">${{shownHtml}}</pre>
      ${{toggleBtn}}
    </div>
  `;
}}

function escRe(s) {{
  return String(s).replace(new RegExp("[^a-zA-Z0-9_]", "g"), "\\$&");
}}

function parseDigits(s) {{
  if (!s) return NaN;
  for (let i = 0; i < s.length; i++) {{
    const c = s.charCodeAt(i);
    if (c < 48 || c > 57) return NaN;
  }}
  return Number(s);
}}

function resolveDirectPage(rawTerm) {{
  const t = (rawTerm || "").trim().toLowerCase();
  if (!t) return null;

  // Check volume + local page syntax: "v2 p.615", "vol 2 page 615", "vol ii p 615"
  if (t.startsWith("v")) {{
    const cleaned = t.replace("vol.", "v").replace("volume", "v").replace("vol", "v").replace("page", "p").replace("p.", "p");
    const parts = cleaned.slice(1).trim().split("p");
    if (parts.length === 2) {{
      const vRaw = parts[0].trim().toUpperCase();
      const vMap = {{ "1": "I", "2": "II", "3": "III", "I": "I", "II": "II", "III": "III" }};
      const vRoman = vMap[vRaw];
      const lNum = parseDigits(parts[1].trim());
      if (vRoman && !Number.isNaN(lNum)) {{
        const hit = PAGES.find(p => p.v === vRoman && p.l === lNum) || null;
        return {{ page: hit, explicit: true }};
      }}
    }}
  }}

  // Check global page syntax: "page 2000", "p.2000", "p 2000", "#2000", or bare "2000"
  let explicit = false;
  let numStr = t;
  if (numStr.startsWith("page")) {{ explicit = true; numStr = numStr.slice(4).trim(); }}
  else if (numStr.startsWith("p.")) {{ explicit = true; numStr = numStr.slice(2).trim(); }}
  else if (numStr.startsWith("p ") || (numStr.startsWith("p") && numStr.length > 1 && numStr.charCodeAt(1) >= 48 && numStr.charCodeAt(1) <= 57)) {{
    explicit = true;
    numStr = numStr.slice(1).trim();
  }}
  else if (numStr.startsWith("#")) {{ explicit = true; numStr = numStr.slice(1).trim(); }}

  const gNum = parseDigits(numStr);
  if (!Number.isNaN(gNum) && gNum >= 1) {{
    return {{ page: PAGE_BY_G.get(gNum) || null, explicit }};
  }}
  return null;
}}

function parseBooleanQuery(raw) {{
  const branches = raw.split(new RegExp("\\s+OR\\s+")).map(b => b.trim()).filter(Boolean);
  const parsedBranches = branches.map(branch => {{
    const mustPhrases = [];
    const notPhrases = [];
    const mustTokens = [];
    const notTokens = [];
    let rest = branch;

    // Extract -"excluded phrase" and "exact phrase"
    const quoteRe = new RegExp('(-?)"([^"]+)"', 'g');
    rest = rest.replace(quoteRe, (_m, neg, phrase) => {{
      const clean = phrase.trim();
      if (clean) {{
        if (neg === "-") notPhrases.push(clean);
        else mustPhrases.push(clean);
      }}
      return " ";
    }});

    for (const rawTok of rest.split(new RegExp("\\s+")).filter(Boolean)) {{
      if (rawTok.startsWith("-") && rawTok.length > 1) {{
        notTokens.push(rawTok.slice(1).toLowerCase());
      }} else {{
        mustTokens.push(rawTok.toLowerCase());
      }}
    }}
    return {{ mustPhrases, notPhrases, mustTokens, notTokens }};
  }});
  return parsedBranches;
}}

function runSearch(openDirectPeek = false) {{
  const term = qEl.value.trim();
  const _vf = document.getElementById("volFilter")?.value || "";
  const _df = document.getElementById("dateFrom")?.value || "";
  const _dt = document.getElementById("dateTo")?.value || "";
  const hasFilter = Boolean(_vf || _df || _dt);
  const serenBox = document.getElementById("serendipity-box");

  if (!term && !hasFilter) {{
    resEl.innerHTML = '';
    statsEl.textContent = `Indexed ${{PAGES.length.toLocaleString()}} pages. Supports "exact phrase", -exclude, OR, and page jumps (p.4293, v2 p.615).`;
    if (serenBox) serenBox.style.display = 'block';
    if (window.updateSparkline) window.updateSparkline(null);
    if (window.updateEntityPulse) window.updateEntityPulse(null, term);
    return;
  }}

  const directInfo = term ? resolveDirectPage(term) : null;
  const directPage = directInfo ? directInfo.page : null;
  const isExplicitPageCmd = Boolean(directInfo && directInfo.explicit);

  if (term.length < 2 && !hasFilter && !directInfo) {{
    resEl.innerHTML = '';
    statsEl.textContent = `Indexed ${{PAGES.length.toLocaleString()}} pages.`;
    if (serenBox) serenBox.style.display = 'block';
    if (window.updateSparkline) window.updateSparkline(null);
    if (window.updateEntityPulse) window.updateEntityPulse(null, term);
    return;
  }}
  if (serenBox) serenBox.style.display = 'none';

  const branches = (!isExplicitPageCmd && term.length >= 2) ? parseBooleanQuery(term) : [];
  const useFuzzy = fuzzyEl.checked;
  const highlightSet = new Set();
  for (const b of branches) {{
    for (const ph of b.mustPhrases) highlightSet.add(ph);
    for (const tk of b.mustTokens) if (tk.length >= 2) highlightSet.add(tk);
  }}

  const exactHits = [];
  const fuzzyHits = [];

  if (directPage) {{
    exactHits.push({{ p: directPage, re: null, dist: -1 }});
    if (openDirectPeek && window.openPeekDrawer) {{
      window.openPeekDrawer(directPage.g);
    }}
  }}

  if (!isExplicitPageCmd) {{
    for (const p of PAGES) {{
      if (directPage && p.g === directPage.g) continue;
      if (!matchesFilters(p, _vf, _df, _dt)) continue;
      if (!branches.length) {{
        exactHits.push({{ p, re: null, dist: 0 }});
        continue;
      }}

      const lowerText = p.x.toLowerCase();
      let matchedExactBranch = false;
      let matchedFuzzyBranch = false;
      let bestFuzzyScore = 999;
      const fuzzyMatchedWords = new Set();

      for (const b of branches) {{
        // Check exclusions first
        let excluded = false;
        for (const nph of b.notPhrases) {{
          if (lowerText.includes(nph.toLowerCase())) {{ excluded = true; break; }}
        }}
        if (excluded) continue;
        for (const ntk of b.notTokens) {{
          if (lowerText.includes(ntk)) {{ excluded = true; break; }}
        }}
        if (excluded) continue;

        // Check exact phrases and tokens
        let allPhrasesOk = true;
        for (const ph of b.mustPhrases) {{
          if (!lowerText.includes(ph.toLowerCase())) {{ allPhrasesOk = false; break; }}
        }}
        if (!allPhrasesOk) continue;

        let allTokensExact = true;
        for (const tk of b.mustTokens) {{
          if (!lowerText.includes(tk)) {{ allTokensExact = false; break; }}
        }}
        if (allTokensExact) {{
          matchedExactBranch = true;
          break;
        }}

        // Try fuzzy fallback for tokens >= 4 chars in this branch
        if (useFuzzy && b.mustTokens.some(t => t.length >= 4)) {{
          const words = lowerText.match(new RegExp("[a-z0-9']{{3,}}", "g")) || [];
          let branchFuzzyOk = true;
          let branchScore = 0;
          for (const tk of b.mustTokens) {{
            if (lowerText.includes(tk)) {{
              fuzzyMatchedWords.add(tk);
              continue;
            }}
            if (tk.length < 4) {{ branchFuzzyOk = false; break; }}
            const maxD = tk.length >= 8 ? 2 : 1;
            let bestScore = 99;
            for (const w of words) {{
              const d = w.startsWith(tk) ? 0 : editDist(tk, w);
              if (d <= maxD) {{
                fuzzyMatchedWords.add(w);
                const score = d * 10 + Math.abs(w.length - tk.length);
                if (score < bestScore) bestScore = score;
              }}
            }}
            if (bestScore >= 99) {{ branchFuzzyOk = false; break; }}
            branchScore += bestScore;
          }}
          if (branchFuzzyOk) {{
            matchedFuzzyBranch = true;
            if (branchScore < bestFuzzyScore) bestFuzzyScore = branchScore;
          }}
        }}
      }}

      if (matchedExactBranch) {{
        const alt = Array.from(highlightSet).map(w => escRe(w)).join('|');
        const re = alt ? new RegExp('(' + alt + ')', 'gi') : null;
        exactHits.push({{ p, re, dist: 0 }});
      }} else if (matchedFuzzyBranch) {{
        const allHi = new Set([...highlightSet, ...fuzzyMatchedWords]);
        const alt = Array.from(allHi).map(w => escRe(w)).join('|');
        const re = alt ? new RegExp('(' + alt + ')', 'gi') : null;
        fuzzyHits.push({{ p, re, dist: bestFuzzyScore }});
      }}
    }}
  }}

  fuzzyHits.sort((a, b) => a.dist - b.dist || a.p.g - b.p.g);
  const hits = exactHits.concat(fuzzyHits);

  if (window.updateSparkline) window.updateSparkline(hits);
  if (window.updateEntityPulse) window.updateEntityPulse(hits, term);
  const fuzzyNote = fuzzyHits.length ? ` (${{exactHits.length}} exact, ${{fuzzyHits.length}} fuzzy)` : "";
  statsEl.textContent = `${{hits.length.toLocaleString()}} matching page(s)${{fuzzyNote}} out of ${{PAGES.length.toLocaleString()}} indexed.`;
  const qTerms = Array.from(highlightSet);
  resEl.innerHTML = hits.slice(0, 200).map(({{ p, re }}, idx) => renderPageCard(p, re, idx, qTerms)).join('');
}}
qEl.addEventListener('input', () => runSearch(false));
qEl.addEventListener('keydown', (e) => {{
  if (e.key === 'Enter') runSearch(true);
}});
fuzzyEl.addEventListener('change', runSearch);

["volFilter", "dateFrom", "dateTo"].forEach(id => {{
  const el = document.getElementById(id);
  if (el) el.addEventListener("change", () => {{ if (typeof runSearch === "function") runSearch(); else if (typeof search === "function") search(); }});
}});
const clrBtn = document.getElementById("clearFilters");
if (clrBtn) clrBtn.addEventListener("click", () => {{
  document.getElementById("volFilter").value = "";
  document.getElementById("dateFrom").value = "";
  document.getElementById("dateTo").value = "";
  if (typeof runSearch === "function") runSearch(); else if (typeof search === "function") search();
}});


(function initCodexAliveness() {{
  if (typeof PAGES === "undefined" || !PAGES.length) return;

  // --- A. Chronological Activity Sparkline (YYYY-MM buckets) ---
  const sparkBox = document.getElementById("sparkline-box");
  const sparkBars = document.getElementById("sparkline-bars");
  const sparkHover = document.getElementById("sparkline-hover");
  const monthCounts = new Map();
  for (const p of PAGES) {{
    const ym = ((p.d || "").split(" to ")[0] || "").slice(0, 7);
    if (/^\d{{4}}-\d{{2}}$/.test(ym)) {{
      monthCounts.set(ym, (monthCounts.get(ym) || 0) + 1);
    }}
  }}
  const months = Array.from(monthCounts.keys()).sort();
  const maxTotal = Math.max(1, ...Array.from(monthCounts.values()));

  function buildSparkBars(hitCounts) {{
    if (!sparkBox || !sparkBars || !months.length) return;
    sparkBox.style.display = "block";
    const df = document.getElementById("dateFrom")?.value || "";
    const dt = document.getElementById("dateTo")?.value || "";
    const maxVal = hitCounts ? Math.max(1, ...Array.from(hitCounts.values())) : maxTotal;

    sparkBars.innerHTML = months.map(ym => {{
      const total = monthCounts.get(ym) || 0;
      const hit = hitCounts ? (hitCounts.get(ym) || 0) : 0;
      const val = hitCounts ? hit : total;
      const hPct = val > 0 ? Math.max(12, Math.round((val / maxVal) * 100)) : 6;
      const isSel = df === `${{ym}}-01` && dt.startsWith(ym);
      const cls = isSel ? "spark-bar is-selected" : (hitCounts && hit > 0 ? "spark-bar has-hits" : "spark-bar");
      const tip = hitCounts ? `${{ym}}: ${{hit}} match(es) (${{total}} pages)` : `${{ym}}: ${{total}} pages`;
      return `<div class="${{cls}}" data-ym="${{ym}}" data-tip="${{tip}}" style="height:${{hPct}}%"></div>`;
    }}).join("");

    sparkBars.querySelectorAll(".spark-bar").forEach(bar => {{
      bar.addEventListener("mouseenter", () => {{
        if (sparkHover) sparkHover.textContent = bar.dataset.tip;
      }});
      bar.addEventListener("mouseleave", () => {{
        if (sparkHover) sparkHover.textContent = "Click any month bar to filter";
      }});
      bar.addEventListener("click", () => {{
        const ym = bar.dataset.ym;
        const dFromEl = document.getElementById("dateFrom");
        const dToEl = document.getElementById("dateTo");
        if (!dFromEl || !dToEl) return;
        if (dFromEl.value === `${{ym}}-01` && dToEl.value.startsWith(ym)) {{
          dFromEl.value = "";
          dToEl.value = "";
        }} else {{
          const [y, m] = ym.split("-").map(Number);
          const lastDay = new Date(y, m, 0).getDate();
          dFromEl.value = `${{ym}}-01`;
          dToEl.value = `${{ym}}-${{String(lastDay).padStart(2, "0")}}`;
        }}
        runSearch();
      }});
    }});
  }}

  window.updateSparkline = function(hits) {{
    if (!hits) {{
      buildSparkBars(null);
      return;
    }}
    const hc = new Map();
    for (const item of hits) {{
      const ym = ((item.p.d || "").split(" to ")[0] || "").slice(0, 7);
      if (ym) hc.set(ym, (hc.get(ym) || 0) + 1);
    }}
    buildSparkBars(hc);
  }};
  buildSparkBars(null);

  // --- B. "On This Day" & Random Passage ("Serendipity") Card ---
  const serenBox = document.getElementById("serendipity-box");
  if (serenBox) {{
    const now = new Date();
    const mmdd = `-${{String(now.getMonth() + 1).padStart(2, "0")}}-${{String(now.getDate()).padStart(2, "0")}}`;
    const monthLabel = now.toLocaleDateString(undefined, {{ month: "long", day: "numeric" }});
    const onThisDay = PAGES.filter(p => (p.d || "").includes(mmdd) && (p.x || "").trim().length > 40);

    function pickRandomPage() {{
      const rich = PAGES.filter(p => (p.x || "").trim().length > 80);
      const pool = rich.length ? rich : PAGES;
      return pool[Math.floor(Math.random() * pool.length)];
    }}

    function renderSerendipity(mode = "auto") {{
      let p = null;
      let label = "";
      if (mode === "auto" && onThisDay.length > 0) {{
        p = onThisDay[Math.floor(Math.random() * onThisDay.length)];
        label = `On This Day (${{monthLabel}}) &bull; ${{onThisDay.length}} entry page(s) across the archive`;
      }} else {{
        p = pickRandomPage();
        label = `Codex Serendipity &bull; Random Passage`;
      }}
      if (!p) return;
      serenBox.style.display = "block";
      serenBox.innerHTML = `
        <div class="serendipity-top">
          <span class="serendipity-title">${{label}}</span>
          <button type="button" id="dice-btn" class="btn-dice">&#127922; Random Passage</button>
        </div>
        ${{renderPageCard(p, null, 0)}}
      `;
      const diceBtn = document.getElementById("dice-btn");
      if (diceBtn) diceBtn.addEventListener("click", () => renderSerendipity("random"));
    }}

    renderSerendipity("auto");
  }}
}})();

(function initCodexWorkstation() {{
  if (typeof PAGES === "undefined" || !PAGES.length) return;
  const PREFIX = document.body.dataset.baseUrl || "";

  // --- 1. Persistent Bookmarks / Favorites (localStorage) ---
  const STORAGE_KEY = "twelve_codex_bookmarks_v1";
  let starredSet = new Set();
  try {{
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    if (Array.isArray(raw)) starredSet = new Set(raw.map(Number).filter(Boolean));
  }} catch (_e) {{}}

  function saveStars() {{
    try {{
      localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(starredSet).sort((a, b) => a - b)));
    }} catch (_e) {{}}
  }}

  window.isPageStarred = function(g) {{
    return starredSet.has(Number(g));
  }};

  function syncStarButtons(g) {{
    const active = starredSet.has(Number(g));
    document.querySelectorAll(`[data-star-g="${{g}}"]`).forEach(btn => {{
      btn.classList.toggle("is-starred", active);
      btn.innerHTML = active ? "&#9733; Saved" : "&#9734; Save";
    }});
    const peekStar = document.getElementById("peek-star-btn");
    if (peekStar && Number(peekStar.dataset.g) === Number(g)) {{
      peekStar.classList.toggle("is-starred", active);
      peekStar.innerHTML = active ? "&#9733; Saved" : "&#9734; Save";
    }}
  }}

  function renderBookmarksDrawer() {{
    const drawer = document.getElementById("bookmarks-drawer");
    const summary = document.getElementById("bookmarks-summary");
    const list = document.getElementById("bookmarks-list");
    if (!drawer || !summary || !list) return;
    const items = Array.from(starredSet).map(g => PAGE_BY_G.get(g)).filter(Boolean);
    if (!items.length) {{
      drawer.style.display = "none";
      return;
    }}
    drawer.style.display = "block";
    summary.textContent = `Saved Passages (${{items.length}})`;
    list.innerHTML = items.map(p => {{
      const preview = (p.x || "").replace(new RegExp("\\s+", "g"), " ").trim().slice(0, 95);
      return `
        <div class="bm-item">
          <div style="min-width:0;">
            <div class="bm-meta">Page ${{p.g.toLocaleString()}} &bull; Vol ${{p.v}} (p. ${{p.l}}) &bull; ${{esc(p.d)}}</div>
            <div class="bm-snippet">${{esc(preview)}}${{preview.length >= 95 ? "..." : ""}}</div>
          </div>
          <div style="display:flex;gap:6px;flex-shrink:0;">
            <button type="button" class="btn-card-act" onclick="openPeekDrawer(${{p.g}})">Peek</button>
            <button type="button" class="btn-card-act is-starred" onclick="toggleStarPage(${{p.g}})">Remove</button>
          </div>
        </div>
      `;
    }}).join("");
  }}

  window.toggleStarPage = function(g) {{
    const numG = Number(g);
    if (starredSet.has(numG)) starredSet.delete(numG);
    else starredSet.add(numG);
    saveStars();
    syncStarButtons(numG);
    renderBookmarksDrawer();
  }};

  renderBookmarksDrawer();

  // --- 2. "Trending in Results" Entity Pulse ---
  const pulseBox = document.getElementById("entity-pulse-box");
  const STOP_WORDS = new Set([
    "The","And","For","That","This","With","From","Have","Were","Been","They","Their","What","When","Where","Which",
    "There","These","Those","Into","About","After","Before","Over","Under","Again","Further","Then","Once","Here",
    "Why","How","All","Any","Both","Each","Few","More","Most","Other","Some","Such","Only","Own","Same","Than",
    "Too","Very","Can","Will","Just","Should","Now","Volume","Page","Book","Remembrance","Monday","Tuesday",
    "Wednesday","Thursday","Friday","Saturday","Sunday","January","February","March","April","May","June","July",
    "August","September","October","November","December"
  ]);

  window.updateEntityPulse = function(hits, activeTerm) {{
    if (!pulseBox) return;
    if (!hits || hits.length < 2) {{
      pulseBox.style.display = "none";
      pulseBox.innerHTML = "";
      return;
    }}
    const counts = new Map();
    const activeLower = (activeTerm || "").toLowerCase();
    const capRe = new RegExp("\\b([A-Z][a-z]{{2,}}(?:\\s+[A-Z][a-z]{{2,}})?)\\b", "g");
    const sample = hits.slice(0, 250);
    for (const item of sample) {{
      const seenOnPage = new Set();
      const matches = (item.p.x || "").match(capRe) || [];
      for (const raw of matches) {{
        const clean = raw.trim();
        if (clean.length < 3 || STOP_WORDS.has(clean)) continue;
        if (activeLower && activeLower.includes(clean.toLowerCase())) continue;
        seenOnPage.add(clean);
      }}
      for (const ent of seenOnPage) {{
        counts.set(ent, (counts.get(ent) || 0) + 1);
      }}
    }}
    const top = Array.from(counts.entries())
      .filter(([_k, c]) => c >= 2)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10);

    if (!top.length) {{
      pulseBox.style.display = "none";
      pulseBox.innerHTML = "";
      return;
    }}
    pulseBox.style.display = "flex";
    pulseBox.innerHTML = `<span class="entity-pulse-lbl">Trending in Results:</span>` +
      top.map(([ent, c]) => `<button type="button" class="entity-pill" data-ent="${{esc(ent)}}">${{esc(ent)}}<span>${{c}}</span></button>`).join("");

    pulseBox.querySelectorAll(".entity-pill").forEach(btn => {{
      btn.addEventListener("click", () => {{
        const ent = btn.dataset.ent || "";
        const cur = qEl.value.trim();
        qEl.value = cur ? `${{cur}} ${{ent}}` : ent;
        runSearch();
      }});
    }});
  }};

  // --- 3. Quick-Peek Side Drawer (Prev / Next + Full Text) ---
  const backdrop = document.getElementById("peek-backdrop");
  const drawer = document.getElementById("peek-drawer");
  const peekTitle = document.getElementById("peek-title");
  const peekSub = document.getElementById("peek-sub");
  const peekPre = document.getElementById("peek-pre");
  const peekPos = document.getElementById("peek-pos");
  const prevBtn = document.getElementById("peek-prev-btn");
  const nextBtn = document.getElementById("peek-next-btn");
  const closeBtn = document.getElementById("peek-close-btn");
  const starBtn = document.getElementById("peek-star-btn");
  let currentPeekG = null;

  window.openPeekDrawer = function(g) {{
    const p = PAGE_BY_G.get(Number(g));
    if (!p || !drawer || !backdrop) return;
    currentPeekG = p.g;
    peekTitle.textContent = `Page ${{p.g.toLocaleString()}} of ${{p.t.toLocaleString()}} — Vol ${{p.v}} (p. ${{p.l}})`;
    const splitHref = `${{PREFIX}}${{encodeURI(p.f.replace("web_ready/numbered_pdfs/", "web_ready/searchable_pdfs/"))}}#page=${{p.sp}}`;
    const fullHref = p.vf ? `${{PREFIX}}${{encodeURI(p.vf)}}#page=${{p.l}}` : "";
    peekSub.innerHTML = `
      <span>${{esc(p.d)}}</span>
      <span>
        <a style="color:#8ab4f8;text-decoration:none;" href="${{splitHref}}" target="_blank">Split Part (p. ${{p.sp}})</a>
        ${{fullHref ? ` &bull; <a style="color:#81c995;text-decoration:none;" href="${{fullHref}}" target="_blank">Full Vol ${{p.v}}</a>` : ""}}
      </span>
    `;
    const term = (qEl.value || "").trim();
    const re = term.length >= 2 ? new RegExp('(' + escRe(term) + ')', 'gi') : null;
    peekPre.innerHTML = re ? esc(p.x).replace(re, '<mark>$1</mark>') : esc(p.x);
    peekPos.textContent = `${{p.g.toLocaleString()}} / ${{p.t.toLocaleString()}}`;
    if (prevBtn) prevBtn.disabled = !PAGE_BY_G.has(p.g - 1);
    if (nextBtn) nextBtn.disabled = !PAGE_BY_G.has(p.g + 1);
    if (starBtn) {{
      starBtn.dataset.g = String(p.g);
      syncStarButtons(p.g);
    }}
    backdrop.classList.add("open");
    drawer.classList.add("open");
    drawer.setAttribute("aria-hidden", "false");
    const bodyEl = document.getElementById("peek-body");
    if (bodyEl) bodyEl.scrollTop = 0;
  }};

  function closePeekDrawer() {{
    if (!drawer || !backdrop) return;
    backdrop.classList.remove("open");
    drawer.classList.remove("open");
    drawer.setAttribute("aria-hidden", "true");
    currentPeekG = null;
  }}

  if (backdrop) backdrop.addEventListener("click", closePeekDrawer);
  if (closeBtn) closeBtn.addEventListener("click", closePeekDrawer);
  if (prevBtn) prevBtn.addEventListener("click", () => {{
    if (currentPeekG && PAGE_BY_G.has(currentPeekG - 1)) openPeekDrawer(currentPeekG - 1);
  }});
  if (nextBtn) nextBtn.addEventListener("click", () => {{
    if (currentPeekG && PAGE_BY_G.has(currentPeekG + 1)) openPeekDrawer(currentPeekG + 1);
  }});
  if (starBtn) starBtn.addEventListener("click", () => {{
    if (currentPeekG) toggleStarPage(currentPeekG);
  }});

  // --- Copy Citation helper ---
  function formatCitation(p) {{
    return `Twelve — Vol ${{p.v}}, p. ${{p.l}} (Global p. ${{p.g.toLocaleString()}}, ${{p.d}})`;
  }}

  window.copyPageCitation = function(g, btnEl) {{
    const p = PAGE_BY_G.get(Number(g));
    if (!p) return;
    navigator.clipboard.writeText(formatCitation(p)).then(() => {{
      if (btnEl) {{
        const orig = btnEl.textContent;
        btnEl.textContent = "Copied!";
        setTimeout(() => {{ btnEl.textContent = orig; }}, 1200);
      }}
    }});
  }};

  const peekCiteBtn = document.getElementById("peek-cite-btn");
  if (peekCiteBtn) peekCiteBtn.addEventListener("click", () => {{
    if (currentPeekG) window.copyPageCitation(currentPeekG, peekCiteBtn);
  }});

  // --- Bookmarks Export / Import JSON ---
  const bmExportBtn = document.getElementById("bm-export-btn");
  const bmImportBtn = document.getElementById("bm-import-btn");
  const bmImportFile = document.getElementById("bm-import-file");

  if (bmExportBtn) bmExportBtn.addEventListener("click", () => {{
    const payload = JSON.stringify({{
      archive: "Twelve",
      exported_at: new Date().toISOString(),
      pages: Array.from(starredSet).sort((a, b) => a - b)
    }}, null, 2);
    const blob = new Blob([payload], {{ type: "application/json" }});
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "twelve-bookmarks.json";
    a.click();
    URL.revokeObjectURL(url);
  }});

  if (bmImportBtn && bmImportFile) {{
    bmImportBtn.addEventListener("click", () => bmImportFile.click());
    bmImportFile.addEventListener("change", (e) => {{
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {{
        try {{
          const parsed = JSON.parse(String(reader.result || "{{}}"));
          const arr = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.pages) ? parsed.pages : []);
          for (const num of arr) {{
            const n = Number(num);
            if (PAGE_BY_G.has(n)) starredSet.add(n);
          }}
          saveStars();
          renderBookmarksDrawer();
          if (currentPeekG) syncStarButtons(currentPeekG);
        }} catch (_err) {{
          alert("Invalid bookmarks JSON file.");
        }}
      }};
      reader.readAsText(file);
      bmImportFile.value = "";
    }});
  }}

  // --- In-Drawer "Fix OCR" Queue & Rule Generator ---
  const QUEUE_KEY = "twelve_ocr_fix_queue_v1";
  const fixToggleBtn = document.getElementById("peek-fix-toggle-btn");
  const fixPanel = document.getElementById("ocr-fix-panel");
  const fixBadEl = document.getElementById("ocr-fix-bad");
  const fixGoodEl = document.getElementById("ocr-fix-good");
  const fixAddQueueBtn = document.getElementById("ocr-fix-add-queue");
  const fixCopyCmdBtn = document.getElementById("ocr-fix-copy-cmd");
  const fixCopyJsonBtn = document.getElementById("ocr-fix-copy-json");
  const fixStatusEl = document.getElementById("ocr-fix-status");
  const queueBoxEl = document.getElementById("ocr-queue-box");
  const queueCountEl = document.getElementById("ocr-queue-count");
  const queueCopyBatchBtn = document.getElementById("ocr-queue-copy-batch");
  const queueClearBtn = document.getElementById("ocr-queue-clear");
  const queueListEl = document.getElementById("ocr-queue-list");

  let fixQueue = [];
  try {{
    const saved = JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]");
    if (Array.isArray(saved)) fixQueue = saved;
  }} catch (_e) {{}}

  function saveFixQueue() {{
    try {{
      localStorage.setItem(QUEUE_KEY, JSON.stringify(fixQueue));
    }} catch (_e) {{}}
  }}

  function showFixStatus(msg, ms = 2800) {{
    if (!fixStatusEl) return;
    fixStatusEl.textContent = msg;
    setTimeout(() => {{
      if (fixStatusEl.textContent === msg) fixStatusEl.textContent = "";
    }}, ms);
  }}

  function renderFixQueue() {{
    const n = fixQueue.length;
    if (fixToggleBtn) {{
      fixToggleBtn.textContent = n > 0 ? `Fix OCR (${{n}})` : "Fix OCR";
    }}
    if (!queueBoxEl || !queueCountEl || !queueCopyBatchBtn || !queueListEl) return;
    if (n === 0) {{
      queueBoxEl.style.display = "none";
      queueListEl.innerHTML = "";
      return;
    }}
    queueBoxEl.style.display = "flex";
    queueCountEl.textContent = `Queued Fixes (${{n}})`;
    queueCopyBatchBtn.textContent = `Copy Batch Command (${{n}})`;
    queueListEl.innerHTML = fixQueue.map((item, idx) => {{
      const shortBad = item.bad.replace(new RegExp("\\s+", "g"), " ");
      const shortGood = item.good.replace(new RegExp("\\s+", "g"), " ");
      const pgTag = item.g ? `p.${{item.g}}: ` : "";
      return `
        <div class="ocr-queue-item">
          <span class="ocr-queue-text" title="${{esc(item.bad)}} -> ${{esc(item.good)}}">${{pgTag}}"${{esc(shortBad)}}" &rarr; "${{esc(shortGood)}}"</span>
          <button type="button" class="btn-card-act" data-rm-qidx="${{idx}}" style="padding:1px 6px;font-size:0.66rem;">&times;</button>
        </div>
      `;
    }}).join("");

    queueListEl.querySelectorAll("[data-rm-qidx]").forEach(btn => {{
      btn.addEventListener("click", () => {{
        const i = Number(btn.dataset.rmQidx);
        if (!Number.isNaN(i)) {{
          fixQueue.splice(i, 1);
          saveFixQueue();
          renderFixQueue();
        }}
      }});
    }});
  }}

  renderFixQueue();

  function openFixPanelWithSelection() {{
    if (!fixPanel) return;
    const sel = (window.getSelection ? window.getSelection().toString() : "").trim();
    if (sel && fixBadEl && fixGoodEl) {{
      fixBadEl.value = sel;
      fixGoodEl.value = sel;
    }}
    fixPanel.classList.add("open");
    if (fixGoodEl) fixGoodEl.focus();
  }}

  if (fixToggleBtn && fixPanel) {{
    fixToggleBtn.addEventListener("click", () => {{
      if (fixPanel.classList.contains("open")) {{
        fixPanel.classList.remove("open");
      }} else {{
        openFixPanelWithSelection();
      }}
    }});
  }}

  if (peekPre) {{
    peekPre.addEventListener("mouseup", () => {{
      const sel = (window.getSelection ? window.getSelection().toString() : "").trim();
      if (sel && sel.length >= 2 && fixBadEl && fixGoodEl) {{
        fixBadEl.value = sel;
        fixGoodEl.value = sel;
      }}
    }});
  }}

  if (fixAddQueueBtn) fixAddQueueBtn.addEventListener("click", () => {{
    const bad = (fixBadEl?.value || "").trim();
    const good = (fixGoodEl?.value || "").trim();
    if (!bad || !good) return;
    if (bad === good) {{
      showFixStatus("Edit Corrected Text first so it differs from Original.");
      return;
    }}
    const existingIdx = fixQueue.findIndex(x => x.bad === bad);
    const entry = {{ bad, good, g: currentPeekG || null }};
    if (existingIdx >= 0) fixQueue[existingIdx] = entry;
    else fixQueue.push(entry);
    saveFixQueue();
    renderFixQueue();
    if (fixBadEl) fixBadEl.value = "";
    if (fixGoodEl) fixGoodEl.value = "";
    showFixStatus(`Queued! (${{fixQueue.length}} total ready for batch)`);
  }});

  function utf8ToBase64(str) {{
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }}

  if (queueCopyBatchBtn) queueCopyBatchBtn.addEventListener("click", () => {{
    if (!fixQueue.length) return;
    const pairs = fixQueue.map(x => [x.bad, x.good]);
    const b64 = utf8ToBase64(JSON.stringify(pairs));
    const cmd = `fix-ocr-batch '${{b64}}'`;
    navigator.clipboard.writeText(cmd).then(() => {{
      showFixStatus(`Copied batch command for ${{pairs.length}} fix(es)! Paste into Terminal.`, 3600);
    }});
  }});

  if (queueClearBtn) queueClearBtn.addEventListener("click", () => {{
    fixQueue = [];
    saveFixQueue();
    renderFixQueue();
    showFixStatus("Cleared fix queue.");
  }});

  function sqEscape(s) {{
    return "'" + String(s).replace(/'/g, "'\\''") + "'";
  }}

  function buildRegexPattern(badStr) {{
    const toks = badStr.trim().split(new RegExp("\\s+")).filter(Boolean);
    return toks.map(t => t.replace(new RegExp("([.*+?^${{}}()|[\\]\\\\])", "g"), "\\\\$1")).join("\\\\s+");
  }}

  if (fixCopyCmdBtn) fixCopyCmdBtn.addEventListener("click", () => {{
    const bad = (fixBadEl?.value || "").trim();
    const good = (fixGoodEl?.value || "").trim();
    if (!bad || !good) return;
    const cmd = `fix-ocr ${{sqEscape(bad)}} ${{sqEscape(good)}}`;
    navigator.clipboard.writeText(cmd).then(() => {{
      showFixStatus("Copied single fix-ocr command! Paste into Terminal.", 3000);
    }});
  }});

  if (fixCopyJsonBtn) fixCopyJsonBtn.addEventListener("click", () => {{
    const bad = (fixBadEl?.value || "").trim();
    const good = (fixGoodEl?.value || "").trim();
    if (!bad || !good) return;
    const jsonSnippet = JSON.stringify([buildRegexPattern(bad), good], null, 2);
    navigator.clipboard.writeText(jsonSnippet).then(() => {{
      showFixStatus("Copied JSON [pattern, replacement] pair!", 2500);
    }});
  }});
  document.addEventListener("keydown", (e) => {{
    if (!drawer || !drawer.classList.contains("open")) return;
    if (e.key === "Escape") closePeekDrawer();
    else if (e.key === "ArrowLeft" && currentPeekG && PAGE_BY_G.has(currentPeekG - 1)) openPeekDrawer(currentPeekG - 1);
    else if (e.key === "ArrowRight" && currentPeekG && PAGE_BY_G.has(currentPeekG + 1)) openPeekDrawer(currentPeekG + 1);
  }});
}})();

(function buildBrowseDrawer() {{
  const container = document.getElementById("browse-content");
  if (!container || typeof PAGES === "undefined") return;
  const vols = new Map();
  for (const p of PAGES) {{
    if (!vols.has(p.v)) vols.set(p.v, {{ vf: p.vf, parts: new Map(), maxPage: 0 }});
    const vObj = vols.get(p.v);
    if (p.vf && !vObj.vf) vObj.vf = p.vf;
    if (p.l > vObj.maxPage) vObj.maxPage = p.l;
    const normF = (p.f || "").replace("web_ready/numbered_pdfs/", "web_ready/searchable_pdfs/");
    if (normF && !vObj.parts.has(normF)) {{
      const label = normF.split("/").pop().replace(/^Twelve - Book of Remembrance Volume [I]+ - /, "").replace(/\.pdf$/i, "");
      vObj.parts.set(normF, label);
    }}
  }}
  const basePrefix = document.body.dataset.baseUrl || "";
  for (const [v, info] of [...vols.entries()].sort((a, b) => a[0] - b[0])) {{
    const card = document.createElement("div");
    card.style.cssText = "border-top:1px solid #21262d;padding-top:10px;";
    const fullHref = info.vf ? `${{basePrefix}}${{encodeURI(info.vf)}}` : "";
    let html = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
      <strong style="color:#e6edf3;">Volume ${{v}} <span style="color:#8b949e;font-weight:normal;">(${{info.maxPage.toLocaleString()}} pages)</span></strong>
      ${{fullHref ? `<a href="${{fullHref}}" target="_blank" style="color:#81c995;text-decoration:none;font-size:0.9rem;">Open Full Volume ${{v}} PDF &rarr;</a>` : ""}}
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:6px;">`;
    for (const [fPath, label] of info.parts.entries()) {{
      html += `<a href="${{basePrefix}}${{encodeURI(fPath)}}" target="_blank" style="color:#8ab4f8;text-decoration:none;font-size:0.85rem;padding:4px 8px;background:#0d1117;border:1px solid #21262d;border-radius:5px;">${{label}}</a>`;
    }}
    html += `</div>`;
    card.innerHTML = html;
    container.appendChild(card);
  }}
}})();


document.addEventListener("keydown", (e) => {{
  const qEl = document.getElementById("q");
  if (!qEl) return;
  if (e.key === "/" && document.activeElement !== qEl && !["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement?.tagName)) {{
    e.preventDefault();
    qEl.focus();
  }} else if (e.key === "Escape" && document.activeElement === qEl && qEl.value) {{
    qEl.value = "";
    qEl.dispatchEvent(new Event("input"));
  }}
}});


(function initDeepLinksShortcutsAndInsights() {{
  const qEl = document.getElementById("q");
  const volEl = document.getElementById("volFilter");
  const fromEl = document.getElementById("dateFrom");
  const toEl = document.getElementById("dateTo");
  const fuzzyEl = document.getElementById("fuzzy");
  const clearBtn = document.getElementById("clearFilters");
  const resEl = document.getElementById("results");
  const drawer = document.getElementById("peek-drawer");
  const closePeekBtn = document.getElementById("peek-close-btn");
  const copyLinkBtn = document.getElementById("peek-copy-link-btn");
  const fixToggleBtn = document.getElementById("peek-fix-toggle-btn");
  const sparkBox = document.getElementById("sparkline-box");
  const insightsStrip = document.getElementById("insights-strip");
  const volDistGroup = document.getElementById("vol-dist-group");
  const conceptChips = document.getElementById("concept-chips");
  if (!qEl) return;

  let activeCardIdx = -1;
  let activePeekPage = null;
  let suppressUrlWrite = false;

  // --- A. Deep-Link Query Parameters (?q=...&p=...&v=...&from=...&to=...) ---
  function readUrlParams() {{
    const raw = location.search && location.search.length > 1
      ? location.search.slice(1)
      : (location.hash.startsWith("#") ? location.hash.slice(1) : "");
    return new URLSearchParams(raw);
  }}

  function writeUrlState(pushHistory = false) {{
    if (suppressUrlWrite) return;
    const params = new URLSearchParams();
    if (qEl.value.trim()) params.set("q", qEl.value.trim());
    if (volEl && volEl.value) params.set("v", volEl.value);
    if (fromEl && fromEl.value) params.set("from", fromEl.value);
    if (toEl && toEl.value) params.set("to", toEl.value);
    if (fuzzyEl && !fuzzyEl.checked) params.set("fuzzy", "0");
    if (drawer && drawer.classList.contains("open") && activePeekPage) {{
      params.set("p", String(activePeekPage));
    }}
    const qs = params.toString();
    const target = qs ? `${{location.pathname}}?${{qs}}` : location.pathname;
    if (target === `${{location.pathname}}${{location.search}}`) return;
    if (pushHistory) history.pushState(null, "", target);
    else history.replaceState(null, "", target);
  }}

  function applyUrlState() {{
    const params = readUrlParams();
    suppressUrlWrite = true;
    try {{
      qEl.value = params.get("q") || "";
      if (volEl) volEl.value = params.get("v") || "";
      if (fromEl) fromEl.value = params.get("from") || "";
      if (toEl) toEl.value = params.get("to") || "";
      if (fuzzyEl) fuzzyEl.checked = params.get("fuzzy") !== "0";
      qEl.dispatchEvent(new Event("input"));

      const pParam = Number(params.get("p") || 0);
      if (pParam > 0 && typeof window.openPeekDrawer === "function") {{
        window.openPeekDrawer(pParam);
      }} else if (drawer && drawer.classList.contains("open") && closePeekBtn) {{
        closePeekBtn.click();
      }}
    }} finally {{
      suppressUrlWrite = false;
    }}
  }}

  // Wrap window.openPeekDrawer to track activePeekPage + sync ?p=
  if (typeof window.openPeekDrawer === "function") {{
    const origOpen = window.openPeekDrawer;
    window.openPeekDrawer = function(g) {{
      activePeekPage = Number(g) || null;
      origOpen.apply(this, arguments);
      highlightCardByPage(activePeekPage);
      writeUrlState(false);
    }};
  }}

  if (closePeekBtn) {{
    closePeekBtn.addEventListener("click", () => {{
      activePeekPage = null;
      writeUrlState(false);
    }});
  }}

  if (copyLinkBtn) {{
    copyLinkBtn.addEventListener("click", () => {{
      writeUrlState(false);
      navigator.clipboard.writeText(location.href).then(() => {{
        const prev = copyLinkBtn.textContent;
        copyLinkBtn.textContent = "Link Copied!";
        setTimeout(() => {{ copyLinkBtn.textContent = prev; }}, 1800);
      }});
    }});
  }}

  [qEl, volEl, fromEl, toEl, fuzzyEl].forEach((el) => {{
    if (!el) return;
    el.addEventListener("input", () => writeUrlState(false));
    el.addEventListener("change", () => writeUrlState(false));
  }});
  if (clearBtn) clearBtn.addEventListener("click", () => setTimeout(() => writeUrlState(false), 0));
  window.addEventListener("popstate", applyUrlState);
  window.addEventListener("hashchange", applyUrlState);

  // --- B. Vim-Style Result Navigation (j / k / f) ---
  function getResultCards() {{
    return resEl ? Array.from(resEl.querySelectorAll(".card")) : [];
  }}

  function extractCardPage(card) {{
    if (!card) return null;
    if (card.dataset && card.dataset.g) return Number(card.dataset.g);
    const btn = card.querySelector("[data-peek-g], [onclick*='openPeekDrawer']");
    if (btn && btn.dataset && btn.dataset.peekG) return Number(btn.dataset.peekG);
    const m = (btn?.getAttribute("onclick") || card.innerHTML).match(/openPeekDrawer\((\d+)\)/);
    return m ? Number(m[1]) : null;
  }}

  function highlightCardByPage(g) {{
    const cards = getResultCards();
    cards.forEach((c, i) => {{
      const cg = extractCardPage(c);
      if (g && cg === g) {{
        c.classList.add("is-active-card");
        activeCardIdx = i;
      }} else {{
        c.classList.remove("is-active-card");
      }}
    }});
  }}

  function stepResultCard(delta) {{
    const cards = getResultCards();
    if (!cards.length) return;
    activeCardIdx = Math.max(0, Math.min(cards.length - 1, activeCardIdx + delta));
    cards.forEach((c, i) => c.classList.toggle("is-active-card", i === activeCardIdx));
    const card = cards[activeCardIdx];
    card.scrollIntoView({{ block: "nearest", behavior: "smooth" }});
    const g = extractCardPage(card);
    if (g && typeof window.openPeekDrawer === "function") {{
      window.openPeekDrawer(g);
    }}
  }}

  document.addEventListener("keydown", (e) => {{
    const tag = document.activeElement?.tagName;
    const isTyping = ["INPUT", "TEXTAREA", "SELECT"].includes(tag);
    if (isTyping) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    if (e.key === "j") {{
      e.preventDefault();
      stepResultCard(1);
    }} else if (e.key === "k") {{
      e.preventDefault();
      stepResultCard(-1);
    }} else if (e.key === "f") {{
      if (drawer && drawer.classList.contains("open") && fixToggleBtn) {{
        e.preventDefault();
        fixToggleBtn.click();
      }}
    }} else if (e.key === "m") {{
      if (drawer && drawer.classList.contains("open") && fullPageBtn) {{
        e.preventDefault();
        fullPageBtn.click();
      }}
    }} else if (e.key === "s") {{
      if (drawer && drawer.classList.contains("open") && spreadBtn) {{
        e.preventDefault();
        spreadBtn.click();
      }}
    }} else if (e.key === "Escape" && drawer && drawer.classList.contains("open") && closePeekBtn) {{
      e.preventDefault();
      closePeekBtn.click();
    }}
  }});

  // --- C. Volume Distribution & Co-Occurring Concept Insights ---
  const STOPWORDS = new Set([
    "the","and","that","have","for","not","with","you","this","but","his","from","they",
    "say","her","she","will","one","all","would","there","their","what","out","about",
    "who","get","which","when","make","can","like","time","just","him","know","take",
    "into","year","your","some","could","them","see","other","than","then","now","look",
    "only","come","its","over","think","also","back","after","use","two","how","our",
    "work","first","well","way","even","new","want","because","any","these","give","most",
    "page","volume","notes","more","very","much","been","were","was","are","has","had","does"
  ]);

  function updateInsights() {{
    if (!insightsStrip || !volDistGroup || !conceptChips || typeof PAGES === "undefined") return;
    const rawTerm = qEl.value.trim();
    const curVol = volEl ? volEl.value : "";
    if (!rawTerm && !curVol) {{
      insightsStrip.style.display = "none";
      return;
    }}

    // Match active query tokens across PAGES to compute Volume breakdown + co-occurring terms
    const cleanTokens = rawTerm
      .toLowerCase()
      .replace(/["()]/g, " ")
      .split(new RegExp("\\s+"))
      .filter(t => t && t !== "or" && t !== "and" && !t.startsWith("-") && t.length >= 2);

    const volCounts = {{ I: 0, II: 0, III: 0 }};
    const freq = new Map();
    let matchedDocs = 0;

    for (let i = 0; i < PAGES.length; i++) {{
      const p = PAGES[i];
      const txt = p.x.toLowerCase();
      let hit = true;
      for (let j = 0; j < cleanTokens.length; j++) {{
        if (!txt.includes(cleanTokens[j])) {{ hit = false; break; }}
      }}
      if (!hit) continue;
      if (volCounts[p.v] !== undefined) volCounts[p.v]++;
      if (curVol && p.v !== curVol) continue;
      matchedDocs++;

      if (matchedDocs <= 400) {{
        const words = txt.match(/[a-z]{4,}/g) || [];
        const seen = new Set();
        for (let w = 0; w < words.length; w++) {{
          const tok = words[w];
          if (STOPWORDS.has(tok) || cleanTokens.includes(tok) || seen.has(tok)) continue;
          seen.add(tok);
          freq.set(tok, (freq.get(tok) || 0) + 1);
        }}
      }}
    }}

    const totalHits = volCounts.I + volCounts.II + volCounts.III;
    if (!totalHits) {{
      insightsStrip.style.display = "none";
      return;
    }}

    if (sparkBox) sparkBox.style.display = "block";
    insightsStrip.style.display = "flex";

    volDistGroup.innerHTML = ["I", "II", "III"].map(v => {{
      const c = volCounts[v];
      const pct = Math.round((c / totalHits) * 100);
      const isAct = curVol === v ? " active" : "";
      return `<button type="button" class="vol-pill${{isAct}}" data-insight-vol="${{v}}">Vol ${{v}}: ${{c}} (${{pct}}%)</button>`;
    }}).join("");

    volDistGroup.querySelectorAll("[data-insight-vol]").forEach(btn => {{
      btn.addEventListener("click", () => {{
        if (!volEl) return;
        const v = btn.dataset.insightVol;
        volEl.value = volEl.value === v ? "" : v;
        volEl.dispatchEvent(new Event("change"));
      }});
    }});

    const topTerms = Array.from(freq.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);

    if (topTerms.length) {{
      conceptChips.innerHTML = `<span style="color:var(--muted);">Related:</span>` + topTerms.map(([w, cnt]) =>
        `<button type="button" class="concept-chip" data-insight-term="${{w}}">+ ${{w}} (${{cnt}})</button>`
      ).join("");
      conceptChips.querySelectorAll("[data-insight-term]").forEach(btn => {{
        btn.addEventListener("click", () => {{
          const w = btn.dataset.insightTerm;
          qEl.value = qEl.value.trim() ? `${{qEl.value.trim()}} ${{w}}` : w;
          qEl.dispatchEvent(new Event("input"));
        }});
      }});
    }} else {{
      conceptChips.innerHTML = "";
    }}
  }}

  [qEl, volEl, fromEl, toEl].forEach(el => {{
    if (!el) return;
    el.addEventListener("input", () => setTimeout(updateInsights, 0));
    el.addEventListener("change", () => setTimeout(updateInsights, 0));
  }});
  if (clearBtn) clearBtn.addEventListener("click", () => setTimeout(updateInsights, 0));

  // --- D. Persistent Per-Volume Reader Mode (localStorage) ---
  const READER_KEY = "twelve_reader_progress_v1";
  const resumeBar = document.getElementById("reader-resume-bar");
  const peekBody = document.querySelector("#peek-drawer .peek-body") || document.getElementById("peek-text");

  function loadReaderState() {{
    try {{
      const raw = JSON.parse(localStorage.getItem(READER_KEY) || "{{}}");
      return (raw && typeof raw === "object") ? raw : {{}};
    }} catch (_e) {{
      return {{}};
    }}
  }}

  function saveReaderPage(g, scrollTop = 0) {{
    if (typeof PAGE_BY_G === "undefined") return;
    const p = PAGE_BY_G.get(Number(g));
    if (!p) return;
    const st = loadReaderState();
    st.last = {{ g: p.g, v: p.v, l: p.l, d: p.d, scroll: scrollTop, ts: Date.now() }};
    st.vols = st.vols || {{}};
    st.vols[p.v] = {{ g: p.g, v: p.v, l: p.l, d: p.d, scroll: scrollTop, ts: Date.now() }};
    try {{
      localStorage.setItem(READER_KEY, JSON.stringify(st));
    }} catch (_e) {{}}
    renderResumeBar();
  }}

  function firstPageOfVolume(vol) {{
    if (typeof PAGES === "undefined") return 1;
    const found = PAGES.find(p => p.v === vol);
    return found ? found.g : 1;
  }}

  function renderResumeBar() {{
    if (!resumeBar || typeof PAGES === "undefined" || !PAGES.length) return;
    const st = loadReaderState();
    const vols = st.vols || {{}};
    const volOrder = ["I", "II", "III"];

    const buttonsHtml = volOrder.map(v => {{
      const saved = vols[v];
      if (saved && saved.g) {{
        const pct = Math.min(100, Math.max(1, Math.round((saved.l / (PAGES.filter(x => x.v === v).length || 1)) * 100)));
        return `<button type="button" class="btn-card-act is-starred" data-resume-g="${{saved.g}}" data-resume-scroll="${{saved.scroll || 0}}">Resume Vol ${{v}} &mdash; p. ${{saved.l}} (${{pct}}%)</button>`;
      }}
      const startG = firstPageOfVolume(v);
      return `<button type="button" class="btn-card-act" data-resume-g="${{startG}}" data-resume-scroll="0">Start Vol ${{v}} (p. 1)</button>`;
    }}).join("");

    const lastLabel = st.last && st.last.g
      ? `Last read: <strong style="color:var(--gold-soft);">Vol ${{st.last.v}} p. ${{st.last.l}}</strong> (Global #${{st.last.g.toLocaleString()}})`
      : `Reader Mode: Pick a volume to begin reading`;

    resumeBar.style.display = "flex";
    resumeBar.innerHTML = `
      <span>${{lastLabel}}</span>
      <div class="reader-vol-btns">${{buttonsHtml}}</div>
    `;

    resumeBar.querySelectorAll("[data-resume-g]").forEach(btn => {{
      btn.addEventListener("click", () => {{
        const g = Number(btn.dataset.resumeG);
        const sc = Number(btn.dataset.resumeScroll || 0);
        if (typeof window.openPeekDrawer === "function") {{
          window.openPeekDrawer(g);
          if (peekBody && sc > 0) {{
            setTimeout(() => {{ peekBody.scrollTop = sc; }}, 30);
          }}
        }}
      }});
    }});
  }}

  if (typeof window.openPeekDrawer === "function") {{
    const prevOpen = window.openPeekDrawer;
    window.openPeekDrawer = function(g) {{
      prevOpen.apply(this, arguments);
      saveReaderPage(g, 0);
    }};
  }}

  if (peekBody) {{
    let scrollTimer = null;
    peekBody.addEventListener("scroll", () => {{
      if (!activePeekPage) return;
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => {{
        saveReaderPage(activePeekPage, peekBody.scrollTop || 0);
      }}, 250);
    }});
  }}

  // --- E. Inline PDF.js Scan Reader (with automatic progress tracking) ---
  const VIEW_MODE_KEY = "twelve_peek_view_mode_v1";
  const FULLPAGE_KEY = "twelve_peek_fullpage_v1";
  const SPREAD_KEY = "twelve_peek_spread_v1";
  const viewModeBtn = document.getElementById("peek-view-mode-btn");
  const spreadBtn = document.getElementById("peek-spread-btn");
  const fullPageBtn = document.getElementById("peek-fullpage-btn");
  const pdfCanvasRow = document.getElementById("pdf-canvas-row");
  const pdfCanvas2El = document.getElementById("peek-pdf-canvas-2");
  const ocrSpreadWrap = document.getElementById("ocr-spread-wrap");
  const peekPre2El = document.getElementById("peek-pre-2");

  let isFullPage = false;
  let isSpread = false;
  try {{
    isFullPage = localStorage.getItem(FULLPAGE_KEY) === "1";
    isSpread = localStorage.getItem(SPREAD_KEY) === "1";
  }} catch (_e) {{}}

  if (spreadBtn) {{
    spreadBtn.addEventListener("click", () => {{
      isSpread = !isSpread;
      try {{ localStorage.setItem(SPREAD_KEY, isSpread ? "1" : "0"); }} catch (_e) {{}}
      applyViewModeLayout();
      if (activePeekPage) {{
        renderCompanionOcrPage(activePeekPage);
        renderPdfScanForPage(activePeekPage);
      }}
    }});
  }}

  if (fullPageBtn) {{
    fullPageBtn.addEventListener("click", () => {{
      isFullPage = !isFullPage;
      try {{ localStorage.setItem(FULLPAGE_KEY, isFullPage ? "1" : "0"); }} catch (_e) {{}}
      applyViewModeLayout();
      if (activePeekPage) renderPdfScanForPage(activePeekPage);
    }});
  }}
  const peekBodyEl = document.getElementById("peek-body");
  const peekPreEl = document.getElementById("peek-pre");
  const pdfPaneEl = document.getElementById("peek-pdf-pane");
  const pdfCanvasEl = document.getElementById("peek-pdf-canvas");
  const pdfStatusEl = document.getElementById("peek-pdf-status");
  const zoomOutBtn = document.getElementById("pdf-zoom-out");
  const zoomResetBtn = document.getElementById("pdf-zoom-reset");
  const zoomInBtn = document.getElementById("pdf-zoom-in");

  let viewMode = "ocr";
  try {{
    const savedMode = localStorage.getItem(VIEW_MODE_KEY);
    if (["ocr", "pdf", "split"].includes(savedMode)) viewMode = savedMode;
  }} catch (_e) {{}}

  let pdfScale = 1.35;
  let pdfLibPromise = null;
  const pdfDocCache = new Map();
  let renderSeq = 0;

  function loadScriptSeq(urls, idx = 0) {{
    return new Promise((resolve, reject) => {{
      if (idx >= urls.length) return reject(new Error("All PDF.js sources failed"));
      const s = document.createElement("script");
      s.src = urls[idx].lib;
      s.onload = () => {{
        if (window.pdfjsLib) {{
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = urls[idx].worker;
          resolve(window.pdfjsLib);
        }} else {{
          loadScriptSeq(urls, idx + 1).then(resolve, reject);
        }}
      }};
      s.onerror = () => loadScriptSeq(urls, idx + 1).then(resolve, reject);
      document.head.appendChild(s);
    }});
  }}

  function ensurePdfJs() {{
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (pdfLibPromise) return pdfLibPromise;
    pdfLibPromise = loadScriptSeq([
      {{
        lib: "./vendor/pdfjs/pdf.min.js",
        worker: "./vendor/pdfjs/pdf.worker.min.js"
      }},
      {{
        lib: "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js",
        worker: "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js"
      }}
    ]);
    return pdfLibPromise;
  }}

  function applyViewModeLayout() {{
    if (!viewModeBtn || !peekBodyEl || !peekPreEl || !pdfPaneEl) return;
    const labels = {{ ocr: "View: OCR", pdf: "View: PDF Scan", split: "View: Split" }};
    viewModeBtn.textContent = labels[viewMode] || "View: OCR";
    viewModeBtn.classList.toggle("is-starred", viewMode !== "ocr");

    const effectiveSpread = isSpread && viewMode !== "split";
    if (drawer) {{
      drawer.classList.toggle("is-fullpage", isFullPage);
      drawer.classList.toggle("is-wide", !isFullPage && (viewMode === "split" || effectiveSpread));
    }}
    if (spreadBtn) {{
      spreadBtn.textContent = isSpread ? "2-Page Spread" : "1-Page";
      spreadBtn.classList.toggle("is-starred", isSpread);
    }}
    if (fullPageBtn) {{
      fullPageBtn.textContent = isFullPage ? "Exit Full Page" : "Full Page";
      fullPageBtn.classList.toggle("is-starred", isFullPage);
    }}
    peekBodyEl.classList.toggle("is-split", viewMode === "split");
    if (pdfCanvasRow) pdfCanvasRow.classList.toggle("is-spread", effectiveSpread);
    if (ocrSpreadWrap) ocrSpreadWrap.classList.toggle("is-spread", effectiveSpread);

    if (viewMode === "ocr") {{
      pdfPaneEl.classList.remove("open");
      if (ocrSpreadWrap) ocrSpreadWrap.style.display = "grid";
      peekPreEl.style.display = "block";
      if (peekPre2El) peekPre2El.style.display = effectiveSpread ? "block" : "none";
      if (pdfCanvas2El) pdfCanvas2El.style.display = "none";
    }} else if (viewMode === "pdf") {{
      pdfPaneEl.classList.add("open");
      if (ocrSpreadWrap) ocrSpreadWrap.style.display = "none";
      if (pdfCanvas2El) pdfCanvas2El.style.display = effectiveSpread ? "block" : "none";
    }} else {{
      pdfPaneEl.classList.add("open");
      if (ocrSpreadWrap) ocrSpreadWrap.style.display = "grid";
      peekPreEl.style.display = "block";
      if (peekPre2El) peekPre2El.style.display = "none";
      if (pdfCanvas2El) pdfCanvas2El.style.display = "none";
    }}
  }}

  function renderCompanionOcrPage(g) {{
    if (!peekPre2El || typeof PAGE_BY_G === "undefined") return;
    const p2 = PAGE_BY_G.get(Number(g) + 1);
    if (!p2) {{
      peekPre2El.textContent = "[End of archive]";
      return;
    }}
    const term = (qEl.value || "").trim();
    const escHtml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const header = `— Vol ${{p2.v}} p. ${{p2.l}} (Global #${{p2.g.toLocaleString()}}) —\n\n`;
    if (term.length >= 2) {{
      const safeRe = typeof escRe === "function" ? escRe(term) : term.replace(/[.*+?^${{}}()|[\]\\\\]/g, "\\\\$&");
      peekPre2El.innerHTML = escHtml(header) + escHtml(p2.x).replace(new RegExp("(" + safeRe + ")", "gi"), "<mark>$1</mark>");
    }} else {{
      peekPre2El.textContent = header + p2.x;
    }}
  }}

  async function drawSinglePdfPage(pdfjs, p, canvasEl, scaleVal, seq) {{
    const prefix = document.body.dataset.baseUrl || "";
    const relPath = p.f.replace("web_ready/numbered_pdfs/", "web_ready/searchable_pdfs/");
    const pdfUrl = `${{prefix}}${{encodeURI(relPath)}}`;
    const targetPageNum = Number(p.sp) || 1;

    let docPromise = pdfDocCache.get(pdfUrl);
    if (!docPromise) {{
      docPromise = pdfjs.getDocument({{ url: pdfUrl, disableAutoFetch: true, disableStream: false }}).promise;
      pdfDocCache.set(pdfUrl, docPromise);
    }}
    const pdfDoc = await docPromise;
    if (seq !== renderSeq) return null;

    const page = await pdfDoc.getPage(Math.min(Math.max(1, targetPageNum), pdfDoc.numPages));
    if (seq !== renderSeq) return null;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const viewport = page.getViewport({{ scale: scaleVal * dpr }});
    const ctx = canvasEl.getContext("2d");
    canvasEl.width = Math.floor(viewport.width);
    canvasEl.height = Math.floor(viewport.height);
    canvasEl.style.width = `${{Math.floor(viewport.width / dpr)}}px`;

    await page.render({{ canvasContext: ctx, viewport }}).promise;
    return {{ pdfUrl, targetPageNum, numPages: pdfDoc.numPages }};
  }}

  async function renderPdfScanForPage(g) {{
    if (viewMode === "ocr" || !pdfCanvasEl || !pdfStatusEl || typeof PAGE_BY_G === "undefined") return;
    const p1 = PAGE_BY_G.get(Number(g));
    if (!p1) return;

    const effectiveSpread = isSpread && viewMode !== "split";
    const p2 = effectiveSpread ? PAGE_BY_G.get(Number(g) + 1) : null;
    const seq = ++renderSeq;
    const effectiveScale = effectiveSpread ? +(pdfScale * 0.85).toFixed(2) : pdfScale;

    pdfStatusEl.textContent = p2
      ? `Loading Vol ${{p1.v}} pp. ${{p1.l}}–${{p2.l}}...`
      : `Loading Vol ${{p1.v}} p. ${{p1.l}}...`;

    try {{
      const pdfjs = await ensurePdfJs();
      if (seq !== renderSeq) return;

      const res1 = await drawSinglePdfPage(pdfjs, p1, pdfCanvasEl, effectiveScale, seq);
      if (!res1 || seq !== renderSeq) return;

      if (p2 && pdfCanvas2El) {{
        pdfCanvas2El.style.display = "block";
        await drawSinglePdfPage(pdfjs, p2, pdfCanvas2El, effectiveScale, seq);
        if (seq !== renderSeq) return;
        pdfStatusEl.textContent = `Vol ${{p1.v}} p. ${{p1.l}} + Vol ${{p2.v}} p. ${{p2.l}} (2-Page Spread)`;
      }} else {{
        if (pdfCanvas2El) pdfCanvas2El.style.display = "none";
        pdfStatusEl.textContent = `Vol ${{p1.v}} p. ${{p1.l}} (Part p. ${{res1.targetPageNum}}/${{res1.numPages}})`;
      }}
      if (zoomResetBtn) zoomResetBtn.textContent = `${{Math.round((pdfScale / 1.35) * 100)}}%`;
    }} catch (err) {{
      if (seq !== renderSeq) return;
      const prefix = document.body.dataset.baseUrl || "";
      const relPath = p1.f.replace("web_ready/numbered_pdfs/", "web_ready/searchable_pdfs/");
      const pdfUrl = `${{prefix}}${{encodeURI(relPath)}}`;
      pdfDocCache.delete(pdfUrl);
      pdfStatusEl.innerHTML = `Could not render inline PDF (<a style="color:#8ab4f8;" href="${{pdfUrl}}#page=${{p1.sp || 1}}" target="_blank">open PDF directly</a>)`;
    }}
  }}

  if (viewModeBtn) {{
    viewModeBtn.addEventListener("click", () => {{
      const order = ["ocr", "pdf", "split"];
      viewMode = order[(order.indexOf(viewMode) + 1) % order.length];
      try {{ localStorage.setItem(VIEW_MODE_KEY, viewMode); }} catch (_e) {{}}
      applyViewModeLayout();
      if (activePeekPage) renderPdfScanForPage(activePeekPage);
    }});
  }}

  if (zoomInBtn) zoomInBtn.addEventListener("click", () => {{
    pdfScale = Math.min(3.0, +(pdfScale + 0.2).toFixed(2));
    if (activePeekPage) renderPdfScanForPage(activePeekPage);
  }});
  if (zoomOutBtn) zoomOutBtn.addEventListener("click", () => {{
    pdfScale = Math.max(0.6, +(pdfScale - 0.2).toFixed(2));
    if (activePeekPage) renderPdfScanForPage(activePeekPage);
  }});
  if (zoomResetBtn) zoomResetBtn.addEventListener("click", () => {{
    pdfScale = 1.35;
    if (activePeekPage) renderPdfScanForPage(activePeekPage);
  }});

  if (typeof window.openPeekDrawer === "function") {{
    const prevOpenForPdf = window.openPeekDrawer;
    window.openPeekDrawer = function(g) {{
      prevOpenForPdf.apply(this, arguments);
      applyViewModeLayout();
      renderCompanionOcrPage(g);
      renderPdfScanForPage(g);
    }};
  }}

  const peekPrevBtn = document.getElementById("peek-prev-btn");
  const peekNextBtn = document.getElementById("peek-next-btn");

  function stepPeekPage(direction) {{
    if (!activePeekPage || typeof PAGES === "undefined" || !PAGES.length) return false;
    const step = (isSpread && viewMode !== "split") ? 2 : 1;
    if (direction < 0) {{
      if (activePeekPage <= 1) return true;
      const target = Math.max(1, activePeekPage - step);
      window.openPeekDrawer(target);
      return true;
    }} else {{
      if (activePeekPage >= PAGES.length) return true;
      const target = Math.min(PAGES.length, activePeekPage + step);
      window.openPeekDrawer(target);
      return true;
    }}
  }}

  if (peekPrevBtn) {{
    peekPrevBtn.addEventListener("click", (e) => {{
      if (isSpread && viewMode !== "split" && activePeekPage) {{
        e.stopImmediatePropagation();
        e.preventDefault();
        stepPeekPage(-1);
      }}
    }}, true);
  }}
  if (peekNextBtn) {{
    peekNextBtn.addEventListener("click", (e) => {{
      if (isSpread && viewMode !== "split" && activePeekPage) {{
        e.stopImmediatePropagation();
        e.preventDefault();
        stepPeekPage(1);
      }}
    }}, true);
  }}

  document.addEventListener("keydown", (e) => {{
    const tag = document.activeElement?.tagName;
    if (["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (!drawer || !drawer.classList.contains("open")) return;
    if (isSpread && viewMode !== "split") {{
      if (e.key === "ArrowLeft") {{
        e.stopImmediatePropagation();
        e.preventDefault();
        stepPeekPage(-1);
      }} else if (e.key === "ArrowRight") {{
        e.stopImmediatePropagation();
        e.preventDefault();
        stepPeekPage(1);
      }}
    }}
  }}, true);

  // --- F. Direct Jump-to-Page & Mobile Touch Swipe Navigation ---
  const jumpVolEl = document.getElementById("peek-jump-vol");
  const jumpNumEl = document.getElementById("peek-jump-num");
  const jumpGoBtn = document.getElementById("peek-jump-go");

  function syncJumpControls(g) {{
    if (!jumpVolEl || !jumpNumEl || typeof PAGE_BY_G === "undefined") return;
    const p = PAGE_BY_G.get(Number(g));
    if (!p) return;
    jumpVolEl.value = p.v || "I";
    jumpNumEl.value = String(p.l || p.g);
  }}

  function executeJumpToPage() {{
    if (!jumpVolEl || !jumpNumEl || typeof PAGES === "undefined" || !PAGES.length) return;
    const rawNum = Number(jumpNumEl.value);
    if (!rawNum || rawNum < 1) return;
    const targetVol = jumpVolEl.value;

    let targetPage = null;
    if (targetVol === "G") {{
      targetPage = PAGE_BY_G.get(Math.min(Math.max(1, Math.floor(rawNum)), PAGES.length));
    }} else {{
      const volPages = PAGES.filter(p => p.v === targetVol);
      if (volPages.length) {{
        const clampedLocal = Math.min(Math.max(1, Math.floor(rawNum)), volPages.length);
        targetPage = volPages.find(p => p.l === clampedLocal) || volPages[clampedLocal - 1];
      }}
    }}
    if (targetPage && typeof window.openPeekDrawer === "function") {{
      window.openPeekDrawer(targetPage.g);
      jumpNumEl.blur();
    }}
  }}

  if (jumpGoBtn) jumpGoBtn.addEventListener("click", executeJumpToPage);
  if (jumpNumEl) {{
    jumpNumEl.addEventListener("keydown", (e) => {{
      if (e.key === "Enter") {{
        e.preventDefault();
        executeJumpToPage();
      }}
    }});
  }}
  if (jumpVolEl) {{
    jumpVolEl.addEventListener("change", () => {{
      if (!jumpNumEl || typeof PAGES === "undefined") return;
      if (jumpVolEl.value === "G" && activePeekPage) {{
        jumpNumEl.value = String(activePeekPage);
      }} else {{
        jumpNumEl.value = "1";
      }}
    }});
  }}

  if (typeof window.openPeekDrawer === "function") {{
    const prevOpenForJump = window.openPeekDrawer;
    window.openPeekDrawer = function(g) {{
      prevOpenForJump.apply(this, arguments);
      syncJumpControls(g);
    }};
  }}

  // Touch swipe left/right on #peek-body to turn pages
  if (peekBodyEl) {{
    let touchStartX = 0;
    let touchStartY = 0;
    let touchStartTime = 0;

    peekBodyEl.addEventListener("touchstart", (e) => {{
      if (!e.touches || e.touches.length !== 1) return;
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
      touchStartTime = Date.now();
    }}, {{ passive: true }});

    peekBodyEl.addEventListener("touchend", (e) => {{
      if (!e.changedTouches || e.changedTouches.length !== 1) return;
      if (!drawer || !drawer.classList.contains("open")) return;
      const sel = window.getSelection && window.getSelection().toString();
      if (sel && sel.trim().length > 0) return;

      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      const dt = Date.now() - touchStartTime;

      if (dt < 650 && Math.abs(dx) >= 65 && Math.abs(dx) > Math.abs(dy) * 1.8) {{
        if (dx < 0 && peekNextBtn && !peekNextBtn.disabled) {{
          peekNextBtn.click();
        }} else if (dx > 0 && peekPrevBtn && !peekPrevBtn.disabled) {{
          peekPrevBtn.click();
        }}
      }}
    }}, {{ passive: true }});
  }}

  applyViewModeLayout();
  renderResumeBar();
  applyUrlState();
  updateInsights();

  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {{
    navigator.serviceWorker.register("./sw.js").catch(() => {{}});
  }}
}})();

</script>
</body>
</html>"""
    target_path = out_path or HTML_PATH
    os.makedirs(os.path.dirname(target_path), exist_ok=True)
    with open(target_path, "w", encoding="utf-8") as f:
        f.write(html)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=0, help="Max new pages to OCR in this run (0 = all)")
    ap.add_argument("--scale", type=float, default=2.8, help="Render scale (2.8 ~= 200 DPI)")
    ap.add_argument("--reclean", action="store_true", help="Re-apply ocr_fixes.json to all cached pages without re-OCRing")
    ap.add_argument("--base-url", default="", help="Optional public base URL for PDF links")
    ap.add_argument("--out", default="", help="Optional custom output path for generated HTML")
    args = ap.parse_args()

    os.makedirs(LOCAL_CACHE_DIR, exist_ok=True)
    if not os.path.exists(WORK_DB_PATH) and os.path.exists(FINAL_DB_PATH):
        shutil.copy2(FINAL_DB_PATH, WORK_DB_PATH)

    conn = sqlite3.connect(WORK_DB_PATH)
    init_db(conn)
    custom_words, rules = load_fixes()

    if args.reclean:
        n = reclean_all(conn, rules)
        export_search_html(conn, base_url=args.base_url, out_path=args.out or None)
        conn.close()
        shutil.copy2(WORK_DB_PATH, FINAL_DB_PATH)
        print(f"Re-cleaned {n:,} cached pages with ocr_fixes.json and updated search.html.")
        return

    split_lookup = build_split_lookup()
    existing = {
        row[0]: row[1]
        for row in conn.execute(
            "SELECT global_page, stream_sha256 FROM pages WHERE boxes_json IS NOT NULL AND boxes_json != ''"
        ).fetchall()
    }

    py_readers = {vol: PdfReader(os.path.join(ORIG_DIR, fn)) for vol, fn in VOLUMES}
    grand_total = sum(len(r.pages) for r in py_readers.values())

    processed = 0
    skipped = 0
    t0 = time.time()
    global_page = 1

    for vol, fn in VOLUMES:
        pdf_path = os.path.join(ORIG_DIR, fn)
        py_reader = py_readers[vol]
        q_doc = Quartz.PDFDocument.alloc().initWithURL_(NSURL.fileURLWithPath_(pdf_path))

        for local_idx in range(len(py_reader.pages)):
            local_page = local_idx + 1
            sha = page_hash(py_reader.pages[local_idx])

            if existing.get(global_page) == sha:
                skipped += 1
                global_page += 1
                continue

            raw_text, boxes = ocr_quartz_page(q_doc.pageAtIndex_(local_idx), custom_words, rules=rules, scale=args.scale)
            cleaned = clean_text(raw_text, rules)
            boxes_str = json.dumps(boxes, separators=(",", ":"))
            split_file, date_range, _ = split_lookup.get((vol, local_page), ("", "", 1))

            conn.execute("DELETE FROM pages WHERE global_page = ?", (global_page,))
            conn.execute("DELETE FROM pages_fts WHERE global_page = ?", (global_page,))
            conn.execute("""
                INSERT INTO pages (global_page, volume, local_page, grand_total, split_file, date_range, stream_sha256, raw_ocr_text, ocr_text, boxes_json, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (global_page, vol, local_page, grand_total, split_file, date_range, sha, raw_text, cleaned, boxes_str, time.time()))
            conn.execute("INSERT INTO pages_fts (global_page, ocr_text) VALUES (?, ?)", (global_page, cleaned))
            conn.commit()

            processed += 1
            if processed % 10 == 0 or processed == 1:
                rate = processed / max(0.01, time.time() - t0)
                print(f"[{processed} new | {skipped} cached] Global {global_page:,}/{grand_total:,} (Vol {vol} p.{local_page}) — {rate:.2f} pages/sec")

            global_page += 1
            if args.limit and processed >= args.limit:
                break
        if args.limit and processed >= args.limit:
            break

    reclean_all(conn, rules)
    export_search_html(conn, base_url=args.base_url, out_path=args.out or None)
    total_indexed = conn.execute("SELECT COUNT(*) FROM pages").fetchone()[0]
    conn.close()
    shutil.copy2(WORK_DB_PATH, FINAL_DB_PATH)
    print(f"\nDone: {processed} newly OCR'd, {skipped} skipped from cache. Total indexed in DB & search.html: {total_indexed:,} pages.")

if __name__ == "__main__":
    main()
