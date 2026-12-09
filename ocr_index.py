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

def compute_related_pages(records, top_k=4, min_sim=0.14):
    """Pure-stdlib TF-IDF cosine similarity via inverted index to link thematic echoes."""
    import math
    from collections import Counter, defaultdict

    n_docs = len(records)
    if n_docs < 2:
        return

    stop = {
        "the", "and", "that", "have", "for", "not", "with", "you", "this", "but",
        "his", "from", "they", "say", "her", "she", "will", "one", "all", "would",
        "there", "their", "what", "out", "about", "who", "get", "which", "when",
        "make", "can", "like", "time", "just", "him", "know", "take", "into", "year",
        "your", "good", "some", "could", "them", "see", "other", "than", "then",
        "now", "look", "only", "come", "its", "over", "think", "also", "back", "after",
        "use", "two", "how", "our", "work", "first", "well", "way", "even", "new",
        "want", "because", "any", "these", "give", "day", "most", "was", "were", "are",
        "been", "being", "has", "had", "did", "does", "doing", "very", "more", "such",
    }
    tok_re = re.compile(r"[a-z]{3,}")
    max_df = max(5, int(n_docs * 0.22))

    doc_tfs = []
    df = Counter()
    for rec in records:
        toks = [t for t in tok_re.findall((rec.get("x") or "").lower()) if t not in stop]
        counts = Counter(toks)
        doc_tfs.append(counts)
        for term in counts:
            df[term] += 1

    idf = {
        term: math.log((n_docs + 1.0) / (freq + 1.0)) + 1.0
        for term, freq in df.items()
        if 2 <= freq <= max_df
    }

    postings = defaultdict(list)
    doc_vecs = []
    for idx, counts in enumerate(doc_tfs):
        vec = {}
        norm_sq = 0.0
        for term, tf in counts.items():
            w_idf = idf.get(term)
            if w_idf is None:
                continue
            w = (1.0 + math.log(tf)) * w_idf
            vec[term] = w
            norm_sq += w * w
        if norm_sq > 0.0:
            inv_norm = 1.0 / math.sqrt(norm_sq)
            for term in vec:
                w_norm = vec[term] * inv_norm
                vec[term] = w_norm
                postings[term].append((idx, w_norm))
        doc_vecs.append(vec)

    for idx, vec in enumerate(doc_vecs):
        if not vec:
            continue
        scores = defaultdict(float)
        term_contribs = defaultdict(list)
        g_self = records[idx]["g"]
        for term, w_q in vec.items():
            for other_idx, w_d in postings[term]:
                if other_idx != idx:
                    prod = w_q * w_d
                    scores[other_idx] += prod
                    term_contribs[other_idx].append((prod, term))
        # Prefer non-adjacent pages (|g1 - g2| > 2) to surface cross-archive motifs
        ranked = sorted(
            (
                (sim, other_idx, records[other_idx]["g"])
                for other_idx, sim in scores.items()
                if sim >= min_sim and abs(records[other_idx]["g"] - g_self) > 2
            ),
            reverse=True,
        )
        if ranked:
            rel_entries = []
            for _, other_idx, other_g in ranked[:top_k]:
                top_terms = [
                    t for _, t in sorted(term_contribs[other_idx], reverse=True)[:2]
                ]
                rel_entries.append([other_g, top_terms])
            records[idx]["rel"] = rel_entries


def export_search_html(conn, base_url="", out_path=None, write_data=True):
    prefix = base_url.rstrip("/") + "/" if base_url else ""
    if write_data:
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
        compute_related_pages(records)
        page_count = len(records)
    else:
        records = []
        page_count = conn.execute("SELECT COUNT(*) FROM pages").fetchone()[0]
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
<title>TWELVE — Book of Remembrance ({page_count:,} Pages)</title>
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
  .peek-drawer.is-zen .peek-head,
  .peek-drawer.is-zen .peek-sub,
  .peek-drawer.is-zen .peek-foot,
  .peek-drawer.is-zen .ocr-fix-panel {{
    display: none !important;
  }}
  .peek-sub.is-collapsed {{
    display: none !important;
  }}
  .peek-more-menu {{
    display: none;
    position: absolute;
    right: 0;
    top: calc(100% + 6px);
    z-index: 2147483645;
    min-width: 190px;
    padding: 6px;
    border-radius: 10px;
    background: rgba(18, 22, 29, 0.98);
    border: 1px solid rgba(212, 175, 55, 0.35);
    box-shadow: 0 12px 30px rgba(0, 0, 0, 0.55);
    flex-direction: column;
    gap: 4px;
  }}
  .peek-more-menu.open {{
    display: flex;
  }}
  .peek-more-menu .btn-card-act {{
    width: 100%;
    text-align: left;
    justify-content: flex-start;
    border-color: transparent;
    background: transparent;
  }}
  .peek-more-menu .btn-card-act:hover {{
    background: rgba(255, 255, 255, 0.07);
    border-color: rgba(255, 255, 255, 0.12);
  }}
  .peek-drawer.is-zen .peek-body {{
    padding-top: 22px;
    padding-bottom: 28px;
  }}
  .zen-exit-pill {{
    position: fixed;
    top: 12px;
    right: 16px;
    z-index: 2147483646;
    display: none;
    padding: 5px 11px;
    border-radius: 999px;
    background: rgba(22, 27, 34, 0.88);
    border: 1px solid rgba(212, 175, 55, 0.45);
    color: #f5d77f;
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.7rem;
    cursor: pointer;
    backdrop-filter: blur(6px);
    box-shadow: 0 4px 14px rgba(0,0,0,0.5);
  }}
  .zen-exit-pill:hover {{
    background: rgba(34, 41, 52, 0.96);
  }}
  .shortcut-modal-backdrop {{
    position: fixed;
    inset: 0;
    z-index: 2147483647;
    background: rgba(0, 0, 0, 0.72);
    display: none;
    align-items: center;
    justify-content: center;
    padding: 16px;
  }}
  .shortcut-modal-backdrop.open {{
    display: flex;
  }}
  .shortcut-modal {{
    width: min(460px, 94vw);
    background: #161b22;
    border: 1px solid rgba(212, 175, 55, 0.35);
    border-radius: 10px;
    padding: 16px 18px;
    box-shadow: 0 18px 48px rgba(0,0,0,0.75);
    color: #e6edf3;
  }}
  .shortcut-grid {{
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 8px 14px;
    align-items: center;
    margin-top: 12px;
    font-size: 0.8rem;
  }}
  .shortcut-kbd {{
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.72rem;
    padding: 2px 7px;
    border-radius: 5px;
    background: rgba(255,255,255,0.08);
    border: 1px solid rgba(255,255,255,0.18);
    color: #f5d77f;
    text-align: center;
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
    <span class="pill">{page_count:,} Indexed Pages</span>
    <span class="pill">2021 &ndash; 2026</span>
  </div>
</header>

<section class="search-shell">
  <div class="search-input-wrap">
    <input id="q" type="search" placeholder="Search handwritten entries, dates (e.g. 5/2/21), names, or phrases...">
      <button type="button" id="main-dict-btn" class="btn-card-act" title="Dictionary & Etymology Lookup (d) — or click any word">Dictionary (d)</button>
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

<div class="meta" id="stats">Indexed {page_count:,} pages. Press / to search or expand the codex below.</div>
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
    <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;position:relative;">
      <button type="button" id="peek-view-mode-btn" class="btn-card-act" title="Toggle OCR Text, PDF Scan, or Side-by-Side Split View">View: OCR</button>
      <button type="button" id="peek-meta-toggle-btn" class="btn-card-act" title="Show/hide page dates, volume links, and scripture refs (shortcut: i)">Info</button>
      <div class="peek-more-wrap" style="position:relative;display:inline-block;">
        <button type="button" id="peek-more-btn" class="btn-card-act" aria-expanded="false" title="Reader layout, tools, and shortcuts">&#8943; Tools</button>
        <div id="peek-more-menu" class="peek-more-menu" role="menu">
          <button type="button" id="peek-spread-btn" class="btn-card-act" title="Toggle 1-page or 2-page notebook spread (shortcut: s)">1-Page</button>
          <button type="button" id="peek-fullpage-btn" class="btn-card-act" title="Expand reader to full page (shortcut: m)">Full Page</button>
          <button type="button" id="peek-reflow-btn" class="btn-card-act" title="Reflow ragged OCR line breaks into smooth paragraphs (shortcut: r)">Reflow</button>
          <button type="button" id="peek-zen-btn" class="btn-card-act" title="Hide toolbars for distraction-free reading (shortcut: z)">Zen</button>
          <button type="button" id="peek-scripture-reader-btn" class="btn-card-act" title="Bible & Quran Reader (b)">Scripture (b)</button>
          <button type="button" id="peek-dict-btn" class="btn-card-act" title="Dictionary & Etymology Lookup (d)">Dictionary (d)</button>
          <button type="button" id="peek-notes-toggle-btn" class="btn-card-act" title="Toggle margin notes for this page (shortcut: n)">Notes (n)</button>
          <button type="button" id="peek-set-place-btn" class="btn-card-act" title="Set your saved reading position to this page">Set Place</button>
          <button type="button" id="peek-copy-link-btn" class="btn-card-act" title="Copy deep link to this page">Copy Link</button>
          <button type="button" id="peek-cite-btn" class="btn-card-act">Cite</button>
          <button type="button" id="peek-fix-toggle-btn" class="btn-card-act">Fix OCR</button>
          <button type="button" id="peek-clear-hl-btn" class="btn-card-act" style="display:none;" title="Clear search highlights on page (shortcut: h)">Clear Highlights</button>
          <button type="button" id="peek-shortcuts-btn" class="btn-card-act" title="Keyboard shortcuts (shortcut: ?)">Shortcuts (?)</button>
        </div>
      </div>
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
  <div id="page-notes-panel" class="ocr-fix-panel">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
      <span style="font-family:'JetBrains Mono',monospace;font-size:0.72rem;color:var(--gold-soft);">Margin Notes for <strong id="page-notes-label">this page</strong></span>
      <span id="page-notes-status" style="font-family:'JetBrains Mono',monospace;font-size:0.7rem;color:#81c995;"></span>
    </div>
    <textarea id="page-notes-textarea" rows="3" placeholder="Jot transcription notes, date estimates, symbols, or cross-references for this page..."></textarea>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
      <button type="button" id="page-notes-export-md" class="btn-card-act is-starred">Export All Notes (.md)</button>
      <button type="button" id="page-notes-export-json" class="btn-card-act">Export (.json)</button>
      <button type="button" id="page-notes-clear" class="btn-card-act">Clear Page Note</button>
      <span id="page-notes-count" style="font-family:'JetBrains Mono',monospace;font-size:0.7rem;color:var(--muted);margin-left:auto;"></span>
    </div>
  </div>
  <div id="peek-body" class="peek-body">
    <div id="peek-pdf-pane" class="pdf-pane">
      <div class="pdf-toolbar">
        <span id="peek-pdf-status">Loading PDF scan...</span>
        <div style="display:flex;gap:5px;">
          <button type="button" id="pdf-zoom-out" class="btn-card-act" title="Zoom out">&minus;</button>
          <button type="button" id="pdf-zoom-reset" class="btn-card-act" title="Reset zoom">100%</button>
          <button type="button" id="pdf-fit-width" class="btn-card-act" title="Fit PDF page width to pane (shortcut: w)">Fit Width</button>
          <button type="button" id="peek-scan-filter-btn" class="btn-card-act" title="Cycle scan filter: Normal / Dark / Crisp (shortcut: i)">Scan: Normal</button>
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
<script src="pages_data.js"></script>
<script src="app.js"></script>
</body>
</html>"""
    target_path = out_path or HTML_PATH
    out_dir = os.path.dirname(target_path) or "."
    os.makedirs(out_dir, exist_ok=True)
    with open(target_path, "w", encoding="utf-8") as f:
        f.write(html)
    app_src = os.path.join(os.path.dirname(os.path.abspath(__file__)), "app.js")
    app_dst = os.path.join(os.path.abspath(out_dir), "app.js")
    if os.path.exists(app_src) and app_dst != app_src:
        shutil.copy2(app_src, app_dst)
    if write_data:
        with open(os.path.join(out_dir, "pages_data.js"), "w", encoding="utf-8") as df:
            df.write(f"const PAGES = {json.dumps(records)};\n")

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=0, help="Max new pages to OCR in this run (0 = all)")
    ap.add_argument("--scale", type=float, default=2.8, help="Render scale (2.8 ~= 200 DPI)")
    ap.add_argument("--reclean", action="store_true", help="Re-apply ocr_fixes.json to all cached pages without re-OCRing")
    ap.add_argument("--base-url", default="", help="Optional public base URL for PDF links")
    ap.add_argument("--out", default="", help="Optional custom output path for generated HTML")
    ap.add_argument("--ui-only", action="store_true", help="Rebuild HTML/JS shell only without rewriting pages_data.js or recomputing TF-IDF")
    args = ap.parse_args()

    os.makedirs(LOCAL_CACHE_DIR, exist_ok=True)
    if not os.path.exists(WORK_DB_PATH) and os.path.exists(FINAL_DB_PATH):
        shutil.copy2(FINAL_DB_PATH, WORK_DB_PATH)

    conn = sqlite3.connect(WORK_DB_PATH)
    init_db(conn)
    custom_words, rules = load_fixes()

    if args.ui_only:
        export_search_html(conn, base_url=args.base_url, out_path=args.out or None, write_data=False)
        conn.close()
        print("Updated UI shell (HTML + app.js) in sub-second mode.")
        return

    if args.reclean:
        fixes_bytes = open(FIXES_PATH, "rb").read() if os.path.exists(FIXES_PATH) else b""
        db_sig = conn.execute("SELECT COUNT(*), COALESCE(MAX(updated_at), 0) FROM pages").fetchone()
        state_hash = hashlib.sha256(fixes_bytes + f"|{db_sig[0]}|{db_sig[1]}".encode()).hexdigest()
        stamp_path = os.path.join(LOCAL_CACHE_DIR, "reclean_state.sha256")
        data_out = os.path.join(os.path.dirname(args.out or HTML_PATH) or ".", "pages_data.js")
        prev_hash = open(stamp_path).read().strip() if os.path.exists(stamp_path) else ""

        if prev_hash == state_hash and os.path.exists(data_out):
            export_search_html(conn, base_url=args.base_url, out_path=args.out or None, write_data=False)
            conn.close()
            print(f"ocr_fixes.json & DB unchanged ({db_sig[0]:,} pages) — skipped reclean/TF-IDF and updated UI in <0.2s.")
            return

        n = reclean_all(conn, rules)
        export_search_html(conn, base_url=args.base_url, out_path=args.out or None, write_data=True)
        conn.close()
        shutil.copy2(WORK_DB_PATH, FINAL_DB_PATH)
        with open(stamp_path, "w") as sf:
            sf.write(state_hash)
        print(f"Re-cleaned {n:,} cached pages with ocr_fixes.json and updated search.html + pages_data.js.")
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
