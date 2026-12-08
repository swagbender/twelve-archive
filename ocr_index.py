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
  </div>
</section>

<div class="meta" id="stats">Indexed {len(records):,} pages. Press / to search or expand the codex below.</div>

<section id="serendipity-box" class="serendipity-shell" style="display:none;"></section>

  <details id="browse-drawer">
    <summary>Browse Volumes &amp; Split Parts (3 Volumes &bull; 36 Parts)</summary>
    <div id="browse-content" style="margin-top:12px;display:grid;gap:14px;"></div>
  </details>

  <div id="results"></div>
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
  const toggleBtn = snip.truncated
    ? `<button type="button" class="toggle-btn" data-expanded="0" onclick="toggleFullText(this)" style="margin-top:8px;background:rgba(212,175,55,0.12);border:1px solid rgba(212,175,55,0.32);color:#e7c96b;font-family:'JetBrains Mono',monospace;font-size:0.72rem;padding:4px 9px;border-radius:6px;cursor:pointer;">Show full page text</button>`
    : "";
  return `
    <div class="card" style="animation-delay:${{delay}}ms;">
      <div class="hdr">Page ${{p.g.toLocaleString()}} of ${{p.t.toLocaleString()}} — Volume ${{p.v}} (Vol. p. ${{p.l}})</div>
      <div class="sub">${{esc(p.d)}} &bull; <a style="color:#8ab4f8" href="{prefix}${{encodeURI(p.f.replace("web_ready/numbered_pdfs/", "web_ready/searchable_pdfs/"))}}#page=${{p.sp}}" target="_blank">Split Part (p. ${{p.sp}})</a>${{p.vf ? ` &bull; <a style="color:#81c995" href="{prefix}${{encodeURI(p.vf)}}#page=${{p.l}}" target="_blank">Full Vol ${{p.v}} (p. ${{p.l}})</a>` : ""}}</div>
      <pre data-g="${{p.g}}">${{shownHtml}}</pre>
      ${{toggleBtn}}
    </div>
  `;
}}

function escRe(s) {{
  return String(s).replace(new RegExp("[^a-zA-Z0-9_]", "g"), "\\$&");
}}

function runSearch() {{
  const term = qEl.value.trim();
  const _vf = document.getElementById("volFilter")?.value || "";
  const _df = document.getElementById("dateFrom")?.value || "";
  const _dt = document.getElementById("dateTo")?.value || "";
  const hasFilter = Boolean(_vf || _df || _dt);
  const serenBox = document.getElementById("serendipity-box");

  if (term.length < 2 && !hasFilter) {{
    resEl.innerHTML = '';
    statsEl.textContent = `Indexed ${{PAGES.length.toLocaleString()}} pages.`;
    if (serenBox) serenBox.style.display = 'block';
    if (window.updateSparkline) window.updateSparkline(null);
    return;
  }}
  if (serenBox) serenBox.style.display = 'none';

  const exactRe = term.length >= 2 ? new RegExp('(' + escRe(term) + ')', 'gi') : null;
  const tokens = term.length >= 2 ? term.toLowerCase().split(new RegExp("\\s+")).filter(t => t.length >= 4) : [];
  const useFuzzy = fuzzyEl.checked && tokens.length > 0;

  const hits = [];
  for (const p of PAGES) {{
    if (!matchesFilters(p, _vf, _df, _dt)) continue;
    if (!exactRe) {{
      hits.push({{ p, re: null }});
      continue;
    }}
    if (exactRe.test(p.x)) {{
      exactRe.lastIndex = 0;
      hits.push({{ p, re: exactRe }});
      continue;
    }}
    if (useFuzzy) {{
      const words = p.x.toLowerCase().match(new RegExp("[a-z0-9']{{3,}}", "g")) || [];
      const matchedWords = new Set();
      let allMatched = true;
      for (const tok of tokens) {{
        const maxD = tok.length >= 6 ? 2 : 1;
        let found = false;
        for (const w of words) {{
          if (w.startsWith(tok) || editDist(tok, w) <= maxD) {{
            matchedWords.add(w);
            found = true;
          }}
        }}
        if (!found) {{ allMatched = false; break; }}
      }}
      if (allMatched && matchedWords.size > 0) {{
        const alt = Array.from(matchedWords).map(w => escRe(w)).join('|');
        hits.push({{ p, re: new RegExp('\\b(' + alt + ')\\b', 'gi') }});
      }}
    }}
  }}

  if (window.updateSparkline) window.updateSparkline(hits);
  statsEl.textContent = `${{hits.length.toLocaleString()}} matching page(s) out of ${{PAGES.length.toLocaleString()}} indexed.`;
  const qTerms = term.split(new RegExp("\\s+")).filter(Boolean);
  resEl.innerHTML = hits.slice(0, 100).map(({{ p, re }}, idx) => renderPageCard(p, re, idx, qTerms)).join('');
}}
qEl.addEventListener('input', runSearch);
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


(function initUrlHashSyncAndPwa() {{
  const qEl = document.getElementById("q");
  const volEl = document.getElementById("volFilter");
  const fromEl = document.getElementById("dateFrom");
  const toEl = document.getElementById("dateTo");
  const fuzzyEl = document.getElementById("fuzzy");
  const clearBtn = document.getElementById("clearFilters");
  if (!qEl) return;

  function applyHash() {{
    const raw = location.hash.startsWith("#") ? location.hash.slice(1) : "";
    if (!raw) return;
    const params = new URLSearchParams(raw);
    if (params.has("q")) qEl.value = params.get("q");
    if (volEl && params.has("v")) volEl.value = params.get("v");
    if (fromEl && params.has("from")) fromEl.value = params.get("from");
    if (toEl && params.has("to")) toEl.value = params.get("to");
    if (fuzzyEl && params.has("fuzzy")) fuzzyEl.checked = params.get("fuzzy") !== "0";
    qEl.dispatchEvent(new Event("input"));
  }}

  function writeHash() {{
    const params = new URLSearchParams();
    if (qEl.value.trim()) params.set("q", qEl.value.trim());
    if (volEl && volEl.value) params.set("v", volEl.value);
    if (fromEl && fromEl.value) params.set("from", fromEl.value);
    if (toEl && toEl.value) params.set("to", toEl.value);
    if (fuzzyEl && !fuzzyEl.checked) params.set("fuzzy", "0");
    const next = params.toString();
    const target = next ? `#${{next}}` : location.pathname + location.search;
    history.replaceState(null, "", target);
  }}

  [qEl, volEl, fromEl, toEl, fuzzyEl].forEach((el) => {{
    if (!el) return;
    el.addEventListener("input", writeHash);
    el.addEventListener("change", writeHash);
  }});
  if (clearBtn) clearBtn.addEventListener("click", () => setTimeout(writeHash, 0));
  window.addEventListener("hashchange", applyHash);
  applyHash();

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
