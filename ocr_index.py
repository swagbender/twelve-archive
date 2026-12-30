#!/usr/bin/env python3
import hashlib
import argparse, glob, hashlib, json, os, re, shutil, sqlite3, time
import Quartz, Vision
from Foundation import NSURL
from pypdf import PdfReader

ROOT = os.path.dirname(os.path.abspath(__file__))
ORIG_DIR = os.path.join(ROOT, "Originals")
SPLIT_DIR = os.path.join(ROOT, "web_ready", "searchable_pdfs")
LOCAL_CACHE_DIR = os.path.expanduser("~/.cache/twelve")
WORK_DB_PATH = os.path.join(LOCAL_CACHE_DIR, "twelve_search.db")
FINAL_DB_PATH = os.path.join(ROOT, "twelve_search.db")
HTML_PATH = os.path.join(ROOT, "index.html")
FIXES_PATH = os.path.join(ROOT, "data", "ocr_fixes.json")
VLM_OVERRIDES_PATH = os.path.join(ROOT, "data", "vlm_overrides.json")

VOLUMES = [
    ("I",   "Twelve - Book of Remembrance Volume I.pdf"),
    ("II",  "Twelve - Book of Remembrance Volume II.pdf"),
    ("III", "Twelve - Book of Remembrance Volume III.pdf"),
]

PATTERN = re.compile(
    r"Volume\s+([IVXLCDM]+)\s*-\s*Part\s+(\d+)-(\d+)\s*\((\d{4}-\d{2}-\d{2})\s+to\s+(\d{4}-\d{2}-\d{2})\)\.pdf$"
)


def _app_js_version_tag():
    p = os.path.join(os.path.dirname(os.path.abspath(__file__)), "app.js")
    try:
        return hashlib.sha256(open(p, "rb").read()).hexdigest()[:8]
    except OSError:
        return "1"


def _pages_data_version_tag():
    base = os.path.dirname(os.path.abspath(__file__))
    for rel in ("pages_data.js", os.path.join("docs", "pages_data.js")):
        p = os.path.join(base, rel)
        if os.path.exists(p):
            try:
                return hashlib.sha256(open(p, "rb").read()).hexdigest()[:8]
            except OSError:
                pass
    return "1"


def _build_version_info():
    """Return (short_label, full_detail) derived from git commit count/hash and app.js SHA."""
    import subprocess
    from datetime import datetime
    root = os.path.dirname(os.path.abspath(__file__))
    bundle_sha = _app_js_version_tag()
    try:
        date_str = subprocess.check_output(
            ["git", "log", "-1", "--format=%cs"], cwd=os.path.dirname(os.path.abspath(__file__)), text=True
        ).strip() or datetime.now().strftime("%Y-%m-%d")
    except Exception:
        date_str = datetime.now().strftime("%Y-%m-%d")
    try:
        count = subprocess.check_output(
            ["git", "-C", root, "rev-list", "--count", "HEAD"],
            stderr=subprocess.DEVNULL, text=True
        ).strip()
        sha = subprocess.check_output(
            ["git", "-C", root, "rev-parse", "--short", "HEAD"],
            stderr=subprocess.DEVNULL, text=True
        ).strip()
        dirty = bool(subprocess.check_output(
            ["git", "-C", root, "status", "--porcelain"],
            stderr=subprocess.DEVNULL, text=True
        ).strip())
        num = int(count) + (1 if dirty else 0)
        suffix = "+" if dirty else ""
        short_label = f"v2.{num} &middot; {sha}{suffix}"
        full_detail = f"Build v2.{num} &bull; Commit {sha}{suffix} &bull; Bundle {bundle_sha} &bull; {date_str}"
        return short_label, full_detail
    except Exception:
        return f"v2 &middot; {bundle_sha}", f"Bundle {bundle_sha} &bull; {date_str}"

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

def normalize_vlm_symbols(s: str) -> str:
    s = re.sub(r"\$?\s*\\(?:right|longright)?arrow\s*\$?|\$?\s*\\to\s*\$?", "→", s)
    s = re.sub(r"\$?\s*\\(?:left|longleft)?arrow\s*\$?", "←", s)
    s = re.sub(r"\$?\s*\\(?:leftright|longleftright)arrow\s*\$?", "↔", s)
    return s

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
    vlm_overrides = {}
    if os.path.exists(VLM_OVERRIDES_PATH):
        try:
            vlm_overrides = json.loads(open(VLM_OVERRIDES_PATH, "r", encoding="utf-8").read())
        except Exception as e:
            raise RuntimeError(f"Refusing reclean_all: failed to parse {VLM_OVERRIDES_PATH}: {e}")
    if len(vlm_overrides) < 9600 and os.environ.get("ALLOW_PARTIAL_VLM") != "1":
        raise RuntimeError(
            f"Refusing reclean_all: {VLM_OVERRIDES_PATH} has only {len(vlm_overrides):,} entries "
            "(expected >= 9,600; set ALLOW_PARTIAL_VLM=1 to override)."
        )
    if False:
        try:
            pass
        except Exception:
            vlm_overrides = {}
    rows = conn.execute("SELECT global_page, raw_ocr_text, boxes_json FROM pages").fetchall()
    conn.execute("DELETE FROM pages_fts")
    for gp, raw, boxes_raw in rows:
        if str(gp) in vlm_overrides and str(vlm_overrides[str(gp)]).strip():
            cleaned = normalize_vlm_symbols(str(vlm_overrides[str(gp)]).strip())
        else:
            cleaned = clean_text(raw, rules)
        new_boxes_str = boxes_raw
        if boxes_raw:
            try:
                boxes = json.loads(boxes_raw)
                for b in boxes:
                    if isinstance(b, list) and len(b) == 5 and b[4]:
                        b[4] = clean_text(b[4], rules)
                new_boxes_str = json.dumps(boxes, separators=(",", ":"))
            except Exception:
                pass
        conn.execute(
            "UPDATE pages SET ocr_text = ?, boxes_json = ? WHERE global_page = ?",
            (cleaned, new_boxes_str, gp),
        )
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
    html = f"""<!-- GENERATED BY ocr_index.py — edit ocr_index.py, not index.html directly -->
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow, noarchive">
<meta name="theme-color" content="#08090d">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="icon.svg">
<title>TWELVE — Book of Remembrance ({page_count:,} Pages)</title>
<meta name="description" content="Twelve — Book of Remembrance (2021–2026): a continuous handwritten codex and searchable digital archive spanning {page_count:,} indexed pages across Volumes I–III.">
<meta property="og:site_name" content="Twelve — Book of Remembrance">
<meta property="og:title" content="TWELVE — Book of Remembrance ({page_count:,} Pages)">
<meta property="og:description" content="A continuous handwritten codex and searchable digital archive (2021–2026) pairing manuscript scans with full-text search and scripture cross-references.">
<meta property="og:type" content="book">
<meta property="og:url" content="https://swagbender.github.io/twelve-archive/">
<meta property="og:image" content="https://swagbender.github.io/twelve-archive/og-preview.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="TWELVE — Book of Remembrance">
<meta name="twitter:description" content="Continuous handwritten codex and searchable digital archive across {page_count:,} pages.">
<meta name="twitter:image" content="https://swagbender.github.io/twelve-archive/og-preview.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,400&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet" media="print" onload="this.media='all'">
<noscript><link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,400&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet"></noscript>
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
  @media (max-width: 680px), (pointer: coarse) {{ .kbd-hint {{ display: none !important; }} }}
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
    padding: 0.85rem 1.2rem;
    border-bottom: 1px solid rgba(212, 175, 55, 0.2);
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 8px 12px;
  }}
  .peek-head > div:first-child {{
    flex: 1 1 380px !important;
    min-width: 0;
  }}
  #peek-scribe-badge {{
    flex-shrink: 0;
  }}
  .peek-title {{
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.85rem;
    color: var(--gold-soft);
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }}
  @media (max-width: 1220px) {{
    .peek-head > div:first-child {{
      flex-basis: 100%;
    }}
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
    font-size: calc(0.96rem * var(--reader-text-scale, 1));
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
  body:not(.is-admin) #peek-fix-toggle-btn,
  body:not(.is-admin) #ocr-fix-panel:not(.open),
  body:not(.is-admin) [data-sel-act="fix"],
  body:not(.is-admin) .scribe-only {{
    display: none !important;
  }}
  .ocr-fix-panel.open {{
    display: flex !important;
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
  #page-notes-panel textarea {{
    font-size: 16px !important;
    line-height: 1.5;
    -webkit-text-size-adjust: 100%;
    touch-action: manipulation;
  }}
  #page-notes-close {{
    margin-left: auto;
    min-height: 34px;
    padding: 5px 12px;
    font-size: 0.8rem;
    cursor: pointer;
    touch-action: manipulation;
    position: relative;
    z-index: 5;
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
    margin: 14px auto 12px;
    padding: 13px 16px;
    border-radius: 12px;
    border: 1px solid rgba(212, 175, 55, 0.42);
    background: linear-gradient(135deg, rgba(212, 175, 55, 0.13), rgba(212, 175, 55, 0.04));
    box-shadow: 0 4px 18px rgba(0, 0, 0, 0.22);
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
  .peek-drawer.is-zen .ocr-fix-panel:not(#resonance-panel):not(#ocr-fix-panel) {{
    display: none !important;
  }}
  .peek-drawer.is-zen #resonance-panel.open {{
    display: block !important;
    position: relative;
    z-index: 50;
  }}
  .peek-sub.is-collapsed {{
    display: none !important;
  }}
  .peek-mode-badge {{
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.64rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    padding: 2px 7px;
    border-radius: 999px;
    background: rgba(138, 180, 248, 0.14);
    border: 1px solid rgba(138, 180, 248, 0.35);
    color: #9ec5fe;
    white-space: nowrap;
  }}
  .peek-drawer.is-reader-mode .peek-mode-badge {{
    background: rgba(212, 175, 55, 0.16);
    border-color: rgba(212, 175, 55, 0.42);
    color: #f3d98b;
  }}
  html:has(#peek-drawer.open),
  body:has(#peek-drawer.open) {{
    overflow: hidden !important;
  }}
  .peek-drawer,
  .peek-body {{
    overscroll-behavior: contain;
  }}
  .peek-drawer.is-scroll-mode .peek-body {{
    display: flex !important;
    flex-direction: column !important;
    overflow-y: auto;
  }}
  .peek-drawer.is-scroll-mode #peek-pdf-pane,
  .peek-drawer.is-scroll-mode #peek-ocr-spread,
  .peek-drawer.is-scroll-mode #peek-pre,
  .peek-drawer.is-scroll-mode #peek-pre-2 {{
    display: none !important;
  }}
  .peek-drawer.is-scroll-mode #twelve-scroll-stream {{
    display: flex !important;
  }}
  .peek-drawer.is-quick-peek #peek-spread-btn,
  .peek-drawer.is-quick-peek #peek-scroll-btn,
  .peek-drawer.is-quick-peek #peek-fullpage-btn,
  .peek-drawer.is-quick-peek #peek-reflow-btn,
  .peek-drawer.is-quick-peek #peek-zen-btn,
  .peek-drawer.is-quick-peek #peek-notes-toggle-btn,
  .peek-drawer.is-quick-peek #peek-set-place-btn,
  .peek-drawer.is-quick-peek #peek-fix-toggle-btn,
  .peek-drawer.is-quick-peek #peek-star-btn,
  .peek-drawer.is-quick-peek #peek-saved-wrap,
  .peek-drawer.is-quick-peek #page-notes-panel,
  .peek-drawer.is-quick-peek #ocr-fix-panel {{
    display: none !important;
  }}
  .peek-drawer.is-reader-mode #peek-open-reader-btn {{
    display: none !important;
  }}
  /* Quick-Peek: non-fullscreen drawer so the search page stays visible */
  .peek-drawer.is-quick-peek {{
    width: min(560px, 46vw) !important;
    max-width: 46vw !important;
    height: 100vh !important;
    top: 0 !important;
    right: 0 !important;
    bottom: 0 !important;
    left: auto !important;
  }}
  .peek-drawer.is-quick-peek .peek-head {{
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
    padding: 0.75rem 1rem;
    flex: 0 0 auto !important;
  }}
  .peek-drawer.is-quick-peek .peek-head > div:first-child {{
    flex: 0 0 auto !important;
    width: 100% !important;
  }}
  .peek-drawer.is-quick-peek .peek-title {{
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }}
  .peek-drawer.is-quick-peek .peek-body.is-split {{
    display: flex !important;
    flex-direction: column !important;
    gap: 14px !important;
  }}
  .peek-drawer.is-quick-peek .peek-body.is-split > * {{
    position: static !important;
    grid-area: auto !important;
    width: 100% !important;
    max-width: 100% !important;
    height: auto !important;
    max-height: none !important;
    overflow: visible !important;
    flex: 0 0 auto !important;
  }}
  .peek-drawer.is-quick-peek #peek-pdf-pane {{
    height: auto !important;
    max-height: none !important;
    min-height: 0 !important;
    overflow-x: auto !important;
    overflow-y: visible !important;
  }}
  .peek-drawer.is-quick-peek .pdf-canvas-row {{
    justify-content: center !important;
    width: 100% !important;
  }}
  .peek-drawer.is-quick-peek #peek-pdf-canvas {{
    width: 100%;
    max-width: 100%;
    height: auto !important;
    margin: 0 auto !important;
  }}
  .peek-drawer.is-quick-peek #peek-pdf-canvas-2 {{
    display: none !important;
  }}
  .peek-drawer.is-quick-peek .peek-head {{
    order: 0;
  }}
  .peek-drawer.is-quick-peek .peek-sub {{
    order: 1;
  }}
  .peek-drawer.is-quick-peek .peek-body {{
    order: 2;
  }}
  .peek-drawer.is-quick-peek .pdf-toolbar {{
    order: 3;
    position: static !important;
    left: auto !important;
    bottom: auto !important;
    transform: none !important;
    width: 100% !important;
    max-width: 100% !important;
    flex-shrink: 0 !important;
    border-radius: 0 !important;
    border-left: none !important;
    border-right: none !important;
    border-bottom: none !important;
    border-top: 1px solid rgba(212, 175, 55, 0.2) !important;
    background: rgba(14, 17, 24, 0.98) !important;
    padding: 6px 12px !important;
    opacity: 1 !important;
    pointer-events: auto !important;
    box-shadow: none !important;
    justify-content: space-between !important;
  }}
  .peek-drawer.is-quick-peek .peek-foot {{
    order: 4;
  }}
  .peek-drawer.is-quick-peek #peek-jump-vol,
  .peek-drawer.is-quick-peek #peek-jump-num,
  .peek-drawer.is-quick-peek #peek-jump-go {{
    display: none !important;
  }}
  body.has-quick-peek .peek-backdrop {{
    background: transparent !important;
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
    pointer-events: none !important;
  }}
  @media (max-width: 900px) {{
    .peek-drawer.is-quick-peek {{
      width: 100vw !important;
      max-width: 100vw !important;
      height: 86vh !important;
      max-height: 86dvh !important;
      top: auto !important;
      bottom: 0 !important;
      left: 0 !important;
      right: 0 !important;
      border-left: none !important;
      border-top: 1px solid rgba(212, 175, 55, 0.42) !important;
      border-radius: 16px 16px 0 0 !important;
      box-shadow: 0 -14px 40px rgba(0, 0, 0, 0.75) !important;
      transform: translateY(100%);
    }}
    .peek-drawer.is-quick-peek.open {{
      transform: translateY(0);
    }}
    body.has-quick-peek .peek-backdrop {{
      background: rgba(4, 5, 8, 0.35) !important;
      pointer-events: auto !important;
    }}
  }}
  @media (max-width: 640px) {{
    .peek-head {{
      padding: 0.65rem 0.85rem;
      flex-wrap: wrap;
      gap: 6px;
      flex: 0 0 auto !important;
      height: auto !important;
      min-height: 0 !important;
      justify-content: flex-start !important;
    }}
    .peek-head > *,
    .peek-drawer.is-quick-peek .peek-head > * {{
      flex-wrap: wrap !important;
      max-width: 100% !important;
      min-width: 0 !important;
    }}
    .peek-title {{
      font-size: 0.78rem;
      width: 100%;
    }}
    .peek-drawer.is-quick-peek .peek-title {{
      white-space: normal !important;
      overflow: visible !important;
      text-overflow: clip !important;
    }}
    .peek-more-menu,
    .peek-saved-menu,
    #peek-hl-menu {{
      position: fixed !important;
      left: 12px !important;
      right: 12px !important;
      width: auto !important;
      max-width: calc(100vw - 24px) !important;
      max-height: 70vh !important;
      overflow-y: auto !important;
      box-sizing: border-box !important;
    }}
    .peek-drawer.is-quick-peek .peek-head {{
      padding: 0.45rem 0.7rem !important;
      gap: 4px !important;
    }}
    .peek-drawer.is-quick-peek .peek-head .btn-card-act {{
      padding: 3px 7px !important;
      font-size: 0.68rem !important;
      line-height: 1.25 !important;
    }}
    .peek-drawer.is-quick-peek .peek-sub {{
      padding: 0.35rem 0.7rem !important;
      gap: 4px !important;
      font-size: 0.68rem !important;
    }}
    .peek-drawer.is-quick-peek .peek-body {{
      flex: 1 1 auto !important;
      min-height: 0 !important;
      padding: 0.75rem 0.85rem !important;
    }}
    .peek-drawer.is-quick-peek .peek-foot {{
      padding: 0.4rem 0.7rem !important;
    }}
    .peek-head {{
      position: relative !important;
      padding: 0.4rem 0.6rem !important;
      gap: 3px !important;
    }}
    .peek-head > div:first-child {{
      padding-right: 0 !important;
      gap: 5px !important;
    }}
    .peek-head #peek-close-btn {{
      position: absolute !important;
      top: 0.4rem !important;
      right: 0.6rem !important;
      margin: 0 !important;
      z-index: 5 !important;
    }}
    .peek-head .btn-card-act {{
      display: inline-flex !important;
      align-items: center !important;
      justify-content: center !important;
      height: 24px !important;
      min-height: 24px !important;
      box-sizing: border-box !important;
      padding: 0 7px !important;
      font-size: 0.65rem !important;
      line-height: 1 !important;
      vertical-align: middle !important;
      margin: 0 !important;
    }}
    .peek-head > div:nth-child(2) {{
      align-items: center !important;
    }}
    .peek-head > div:nth-child(2) > div {{
      display: inline-flex !important;
      align-items: center !important;
      line-height: 1 !important;
    }}
    .peek-head > div:nth-child(2) {{
      position: static !important;
      gap: 4px !important;
    }}
    #peek-scripture-bar {{
      font-size: 0.66rem !important;
      padding: 0.3rem 0.6rem !important;
      gap: 4px !important;
    }}
    #peek-scripture-bar .btn-card-act {{
      font-size: 0.64rem !important;
      padding: 2px 6px !important;
    }}
  }}
  /* --- Logical Tools Menu Ordering --- */
  .peek-more-menu.open {{
    display: flex;
    flex-direction: column;
  }}
  #peek-more-menu #peek-spread-btn {{ order: 10; }}
  #peek-more-menu #peek-flip-anim-btn {{ order: 11; }}
  #pdf-canvas-row {{
    position: relative;
    perspective: 1400px;
    perspective-origin: center center;
  }}
  #pdf-canvas-row {{
    overflow-x: clip;
    -webkit-perspective: 1400px;
  }}
  .twelve-page-turn-leaf {{
    position: absolute;
    pointer-events: none;
    z-index: 40;
    transform-style: preserve-3d;
    -webkit-transform-style: preserve-3d;
    will-change: transform;
  }}
  .twelve-page-turn-face {{
    position: absolute;
    inset: 0;
    backface-visibility: hidden;
    -webkit-backface-visibility: hidden;
    overflow: hidden;
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.28);
  }}
  .twelve-page-turn-front {{
    transform: rotateY(0deg) translateZ(1px);
    -webkit-transform: rotateY(0deg) translateZ(1px);
    background: #faf7f0;
  }}
  .twelve-page-turn-back {{
    transform: rotateY(180deg) translateZ(1px);
    -webkit-transform: rotateY(180deg) translateZ(1px);
    background: linear-gradient(90deg, #ede6d6 0%, #f7f3ea 28%, #efe9dc 100%);
    border-left: 1px solid rgba(0, 0, 0, 0.08);
  }}
  .twelve-page-turn-front::after,
  .twelve-page-turn-back::after {{
    content: "";
    position: absolute;
    inset: 0;
    pointer-events: none;
  }}
  .twelve-page-turn-leaf.is-next {{
    transform-origin: left center;
    animation: twelveLeafFlipNext 520ms cubic-bezier(0.32, 0.08, 0.22, 1) forwards;
  }}
  .twelve-page-turn-leaf.is-next .twelve-page-turn-front::after {{
    background: linear-gradient(90deg, rgba(0,0,0,0.28) 0%, rgba(0,0,0,0.06) 35%, rgba(255,255,255,0.14) 85%, rgba(0,0,0,0.08) 100%);
    animation: twelveFaceSheen 520ms ease-in-out forwards;
  }}
  .twelve-page-turn-leaf.is-prev {{
    transform-origin: right center;
    animation: twelveLeafFlipPrev 520ms cubic-bezier(0.32, 0.08, 0.22, 1) forwards;
  }}
  .twelve-page-turn-leaf.is-prev .twelve-page-turn-front::after {{
    background: linear-gradient(270deg, rgba(0,0,0,0.28) 0%, rgba(0,0,0,0.06) 35%, rgba(255,255,255,0.14) 85%, rgba(0,0,0,0.08) 100%);
    animation: twelveFaceSheen 520ms ease-in-out forwards;
  }}
  .twelve-page-turn-shadow {{
    position: absolute;
    pointer-events: none;
    z-index: 20;
    animation: twelveCastShadow 520ms ease-out forwards;
  }}
  .twelve-page-turn-shadow.is-next {{
    background: linear-gradient(90deg, rgba(0,0,0,0.34) 0%, rgba(0,0,0,0.12) 45%, rgba(0,0,0,0) 100%);
  }}
  .twelve-page-turn-shadow.is-prev {{
    background: linear-gradient(270deg, rgba(0,0,0,0.34) 0%, rgba(0,0,0,0.12) 45%, rgba(0,0,0,0) 100%);
  }}
  @keyframes twelveLeafFlipNext {{
    0%   {{ transform: rotateY(0deg) skewY(0deg); opacity: 1; }}
    42%  {{ transform: rotateY(-88deg) skewY(-2deg); opacity: 1; }}
    88%  {{ transform: rotateY(-165deg) skewY(0deg); opacity: 1; }}
    100% {{ transform: rotateY(-175deg) skewY(0deg); opacity: 0; }}
  }}
  @keyframes twelveLeafFlipPrev {{
    0%   {{ transform: rotateY(0deg) skewY(0deg); opacity: 1; }}
    42%  {{ transform: rotateY(88deg) skewY(2deg); opacity: 1; }}
    88%  {{ transform: rotateY(165deg) skewY(0deg); opacity: 1; }}
    100% {{ transform: rotateY(175deg) skewY(0deg); opacity: 0; }}
  }}
  @keyframes twelveFaceSheen {{
    0%   {{ opacity: 0; }}
    45%  {{ opacity: 1; }}
    100% {{ opacity: 0.4; }}
  }}
  @keyframes twelveCastShadow {{
    0%   {{ opacity: 0.85; }}
    60%  {{ opacity: 0.35; }}
    100% {{ opacity: 0; }}
  }}
  #peek-more-menu #peek-scroll-btn {{ order: 11; }}
  #peek-more-menu #peek-reflow-btn {{ order: 12; }}
  #peek-more-menu #peek-zen-btn {{ order: 13; }}
  #peek-more-menu #peek-text-size-row {{
    order: 14;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 4px 8px;
  }}
  #peek-text-size-row .ts-btn {{
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid rgba(212, 175, 55, 0.25);
    border-radius: 6px;
    color: #e6ebf5;
    padding: 2px 9px;
    font-size: 0.78rem;
    cursor: pointer;
  }}
  #peek-text-size-row .ts-btn:hover {{
    background: rgba(212, 175, 55, 0.16);
  }}
  #peek-text-size-row .ts-val {{
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.74rem;
    color: #f5d77f;
    background: none;
    border: none;
    cursor: pointer;
    padding: 2px 4px;
  }}
  #peek-more-menu #peek-comfort-wrap {{
    order: 15;
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 4px 8px 6px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  }}
  #peek-comfort-wrap .cf-row {{
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
  }}
  #peek-comfort-wrap .cf-btn {{
    flex: 1;
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid rgba(212, 175, 55, 0.22);
    border-radius: 6px;
    color: #cbd5e1;
    padding: 3px 6px;
    font-size: 0.72rem;
    cursor: pointer;
    text-align: center;
  }}
  #peek-comfort-wrap .cf-btn:hover {{
    background: rgba(212, 175, 55, 0.14);
  }}
  #peek-comfort-wrap .cf-btn.is-active {{
    background: rgba(212, 175, 55, 0.22);
    border-color: rgba(245, 215, 127, 0.65);
    color: #f5d77f;
  }}
  /* --- Reading Surface Themes --- */
  #peek-drawer[data-reader-theme="sepia"] {{
    background: #1d1812;
  }}
  #peek-drawer[data-reader-theme="sepia"] .peek-body {{
    background: #231c14;
  }}
  #peek-drawer[data-reader-theme="sepia"] .peek-body pre {{
    color: #efe3cf;
  }}
  #peek-drawer[data-reader-theme="oled"] {{
    background: #000000;
  }}
  #peek-drawer[data-reader-theme="oled"] .peek-body {{
    background: #000000;
  }}
  #peek-drawer[data-reader-theme="oled"] .peek-body pre {{
    color: #f2f4f8;
  }}
  /* --- Reading Font Toggle --- */
  #peek-drawer[data-reader-font="serif"] .peek-body pre {{
    font-family: Georgia, 'Times New Roman', serif;
  }}
  /* --- Reading Measure / Width --- */
  #peek-drawer[data-reader-width="narrow"] .peek-body pre {{
    max-width: 58ch;
    margin-left: auto;
    margin-right: auto;
  }}
  #peek-drawer[data-reader-width="standard"] .peek-body pre {{
    max-width: 72ch;
    margin-left: auto;
    margin-right: auto;
  }}
  #peek-drawer[data-reader-width="standard"] .peek-body.is-split pre {{
    margin-left: 0;
    margin-right: 0;
  }}
  #peek-drawer[data-reader-width="wide"] .peek-body pre {{
    max-width: none;
  }}
  #peek-more-menu #peek-scripture-reader-btn {{ order: 20; }}
  #peek-more-menu #main-dict-btn {{ order: 21; }}
  #peek-more-menu #peek-concordance-btn {{ order: 22; }}
  #peek-more-menu #lineage-close-btn {{ order: 23; }}
  #peek-more-menu #atlas-close-btn {{ order: 24; }}
  #peek-more-menu #peek-notes-toggle-btn {{ order: 25; }}
  #peek-more-menu #peek-resonance-btn {{ order: 26; }}
  #peek-more-menu #peek-synoptic-btn {{ order: 27; }}
  #peek-more-menu #peek-set-place-btn {{ order: 30; }}
  #peek-more-menu #peek-copy-link-btn {{ order: 31; }}
  #peek-more-menu #peek-cite-btn {{ order: 32; }}
  #peek-more-menu #peek-clear-hl-btn {{ order: 33; }}
  #peek-more-menu #peek-fix-toggle-btn {{ order: 40; }}
  #peek-more-menu #so-title {{ order: 41; }}
  #peek-more-menu #peek-cloud-sync-btn {{ order: 90; }}
  #peek-more-menu #peek-shortcuts-btn {{ order: 91; }}
  #peek-more-menu #peek-changelog-btn {{ order: 999; }}
  /* --- Tools Menu Group Dividers --- */
  #peek-more-menu #peek-scripture-reader-btn,
  #peek-more-menu #peek-set-place-btn,
  #peek-more-menu #peek-fix-toggle-btn,
  #peek-more-menu #peek-cloud-sync-btn {{
    margin-top: 6px;
    padding-top: 8px;
    border-top: 1px solid rgba(255, 255, 255, 0.08);
  }}
  .peek-more-menu {{
    display: none;
    position: absolute;
    right: 0;
    top: calc(100% + 6px);
    z-index: 2147483645;
    max-height: calc(100dvh - 120px);
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
    overscroll-behavior: contain;
    min-width: 190px;
    padding: 6px;
    border-radius: 10px;
    background: rgba(18, 22, 29, 0.84);
    -webkit-backdrop-filter: blur(12px);
    backdrop-filter: blur(12px);
    border: 1px solid rgba(212, 175, 55, 0.35);
    box-shadow: 0 12px 30px rgba(0, 0, 0, 0.55);
    flex-direction: column;
    gap: 4px;
    transform-origin: top right;
  }}
  .peek-more-menu.open {{
    display: flex;
    animation: peekMenuIn 0.22s cubic-bezier(0.22, 1, 0.36, 1) both;
  }}
  @keyframes peekMenuIn {{
    from {{
      opacity: 0;
      transform: translateY(-10px) scale(0.96);
    }}
    to {{
      opacity: 1;
      transform: translateY(0) scale(1);
    }}
  }}
  @media (prefers-reduced-motion: reduce) {{
    .peek-more-menu {{
      transition: none;
    }}
  }}
  /* --- Volume Progress Hairline --- */
  #peek-vol-progress {{
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 2px;
    background: rgba(255, 255, 255, 0.06);
    pointer-events: none;
    z-index: 2147483644;
  }}
  #peek-vol-progress-bar {{
    height: 100%;
    width: 0%;
    background: linear-gradient(90deg, rgba(212, 175, 55, 0.55), #f5d77f);
    transition: width 180ms ease-out;
  }}
  /* --- Reduced Motion Polish --- */
  /* --- Auto-Hide Mobile Chrome in Continuous Scroll --- */
  @media (max-width: 768px) {{
    #peek-drawer.is-scroll-mode .peek-head {{
      transition: margin-top 220ms ease, opacity 180ms ease;
    }}
    #peek-drawer.is-scroll-mode.is-chrome-hidden .peek-head {{
      margin-top: calc(-1 * var(--peek-head-h, 120px));
      opacity: 0;
      pointer-events: none;
    }}
  }}
  /* --- Native View Transitions (mode & layout swaps) --- */
  ::view-transition-old(root),
  ::view-transition-new(root) {{
    animation-duration: 160ms;
    animation-timing-function: ease-out;
  }}
  @media (prefers-reduced-motion: reduce) {{
    ::view-transition-old(root),
    ::view-transition-new(root) {{
      animation-duration: 0.01ms !important;
    }}
  }}
    @media (prefers-reduced-motion: reduce) {{
    #peek-vol-progress-bar {{
      transition: none !important;
    }}
    #pdf-canvas-row {{
      perspective: none !important;
    }}
    .peek-drawer,
    .peek-more-menu,
    #twelve-anchor-pill {{
      transition-duration: 0.01ms !important;
      animation-duration: 0.01ms !important;
    }}
  }}
  @media (max-width: 768px) and (min-height: 521px) {{
    #peek-more-menu.peek-more-menu {{
      max-height: 44dvh !important;
      bottom: auto !important;
      padding-bottom: 24px !important;
      -webkit-mask-image: linear-gradient(to bottom, #000 0%, #000 calc(100% - 28px), transparent 100%);
      mask-image: linear-gradient(to bottom, #000 0%, #000 calc(100% - 28px), transparent 100%);
    }}
    #peek-more-menu #peek-text-size-row {{
      padding: 2px 6px;
      gap: 4px;
    }}
    #peek-more-menu #peek-text-size-row .ts-btn {{
      padding: 2px 8px;
      font-size: 0.72rem;
    }}
    #peek-more-menu #peek-text-size-row .ts-val {{
      font-size: 0.7rem;
      padding: 1px 2px;
    }}
  }}
  #ocr-fix-panel {{
    max-height: calc(100dvh - 110px);
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
    overscroll-behavior: contain;
    padding-bottom: 18px;
  }}
  @media (max-height: 520px) {{
    .peek-more-menu {{
      max-height: calc(100dvh - 96px) !important;
      padding-bottom: 48px !important;
    }}
    #ocr-fix-panel {{
      max-height: calc(100dvh - 88px) !important;
      padding-bottom: 56px !important;
    }}
    #ocr-queue-box {{
      padding-bottom: 24px;
    }}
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
  .peek-saved-menu {{
    display: none;
    position: absolute;
    right: 0;
    top: calc(100% + 6px);
    z-index: 2147483645;
    width: min(340px, 88vw);
    max-height: 62vh;
    overflow-y: auto;
    padding: 8px;
    border-radius: 10px;
    background: rgba(18, 22, 29, 0.98);
    border: 1px solid rgba(212, 175, 55, 0.38);
    box-shadow: 0 14px 34px rgba(0, 0, 0, 0.6);
    flex-direction: column;
    gap: 5px;
  }}
  .peek-saved-menu.open {{
    display: flex;
  }}
  .peek-saved-item {{
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 7px 9px;
    border-radius: 7px;
    border: 1px solid rgba(255, 255, 255, 0.07);
    background: rgba(255, 255, 255, 0.025);
    cursor: pointer;
    text-align: left;
    color: var(--ink);
  }}
  .peek-saved-item:hover,
  .peek-saved-item.is-current {{
    background: rgba(212, 175, 55, 0.14);
    border-color: rgba(212, 175, 55, 0.42);
  }}
  /* Draggable split-view divider (desktop Flip + Split mode) */
  @media (min-width: 781px) {{
    .peek-drawer:not(.is-scroll-mode):not(.is-quick-peek) #peek-body.is-split:has(#peek-split-divider.is-active) {{
      display: grid !important;
      grid-template-columns: var(--codex-split-left, 50%) 10px minmax(0, 1fr) !important;
      column-gap: 0 !important;
      align-items: stretch;
    }}
    .peek-drawer:not(.is-scroll-mode):not(.is-quick-peek) #peek-body.is-split:has(#peek-split-divider.is-active) > #peek-pdf-pane {{
      grid-column: 1;
      min-width: 0;
    }}
    .peek-drawer:not(.is-scroll-mode):not(.is-quick-peek) #peek-body.is-split:has(#peek-split-divider.is-active) > #peek-ocr-spread {{
      grid-column: 3;
      min-width: 0;
    }}
  }}
  #peek-body.is-split #peek-split-divider {{
    display: none;
    grid-column: 2;
    cursor: col-resize;
    position: relative;
    touch-action: none;
    background: transparent;
    outline: none;
    z-index: 4;
  }}
  #peek-body.is-split #peek-split-divider.is-active {{
    display: block;
  }}
  #peek-body.is-split #peek-split-divider::after {{
    content: "";
    position: absolute;
    top: 8px;
    bottom: 8px;
    left: 50%;
    width: 1px;
    transform: translateX(-50%);
    background: rgba(255, 255, 255, 0.14);
    transition: width 120ms ease, background 120ms ease;
  }}
  #peek-body.is-split #peek-split-divider:hover::after,
  #peek-body.is-split #peek-split-divider:focus-visible::after,
  #peek-body.is-split #peek-split-divider.is-dragging::after {{
    width: 2px;
    background: rgba(212, 175, 55, 0.7);
  }}

  body.codex-is-resizing {{
    cursor: col-resize !important;
    user-select: none !important;
    -webkit-user-select: none !important;
  }}
  .peek-drawer.is-quick-peek #peek-split-divider,
  .peek-drawer.is-scroll-mode #peek-split-divider {{
    display: none !important;
  }}
  @media (max-width: 780px) {{
    #peek-split-divider {{
      display: none !important;
    }}
  }}
  /* Divider grip handle & ratio badge (desktop Split mode only) */
  @media (min-width: 781px) {{
    #peek-body.is-split #peek-split-divider::before {{
      content: "";
      position: absolute;
      top: 50%;
      left: 50%;
      width: 4px;
      height: 28px;
      transform: translate(-50%, -50%);
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.28);
      transition: background 120ms ease, height 120ms ease;
    }}
    #peek-body.is-split #peek-split-divider:hover::before,
    #peek-body.is-split #peek-split-divider:focus-visible::before,
    #peek-body.is-split #peek-split-divider.is-dragging::before {{
      height: 40px;
      background: rgba(212, 175, 55, 0.9);
    }}
    #peek-split-ratio-tip {{
      position: absolute;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%) translateY(-30px);
      padding: 2px 7px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.02em;
      white-space: nowrap;
      pointer-events: none;
      color: #f4d97a;
      background: rgba(15, 18, 25, 0.92);
      border: 1px solid rgba(212, 175, 55, 0.5);
      opacity: 0;
      transition: opacity 120ms ease;
      z-index: 6;
    }}
    #peek-body.is-split #peek-split-divider.is-dragging #peek-split-ratio-tip,
    #peek-body.is-split #peek-split-divider:focus-visible #peek-split-ratio-tip {{
      opacity: 1;
    }}
  }}
  @media (max-width: 780px) {{
    #peek-split-ratio-tip {{
      display: none !important;
    }}
  }}

  /* Tiny HUD toast for keyboard mode switches & divider snaps */
  #twelve-hud-toast {{
    position: fixed;
    left: 50%;
    bottom: 24px;
    transform: translate(-50%, 6px);
    padding: 6px 14px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.03em;
    color: #f4d97a;
    background: rgba(15, 18, 25, 0.92);
    border: 1px solid rgba(212, 175, 55, 0.45);
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.45);
    pointer-events: none;
    opacity: 0;
    transition: opacity 160ms ease, transform 160ms ease;
    z-index: 20000;
  }}
  #twelve-hud-toast.is-visible {{
    opacity: 1;
    transform: translate(-50%, 0);
  }}

  /* --- Upgraded HUD Toast Spring & Blur Transition --- */
  #twelve-hud-toast {{
    -webkit-backdrop-filter: blur(12px);
    backdrop-filter: blur(12px);
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.45), 0 0 0 1px rgba(245, 215, 127, 0.16);
    transform: translate(-50%, 10px) scale(0.94);
    filter: blur(4px);
    opacity: 0;
    transition:
      opacity 180ms ease,
      transform 260ms cubic-bezier(0.22, 1.28, 0.36, 1),
      filter 200ms ease;
  }}
  #twelve-hud-toast.is-visible {{
    transform: translate(-50%, 0) scale(1);
    filter: blur(0);
    opacity: 1;
  }}
  @media (prefers-reduced-motion: reduce) {{
    #twelve-hud-toast,
    #twelve-hud-toast.is-visible {{
      filter: none !important;
      transform: translate(-50%, 0) scale(1) !important;
      transition: opacity 120ms ease !important;
    }}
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
  body:has(#peek-sub[data-zen-active="1"]) .zen-exit-pill,
  body:has(#peek-scripture-bar [data-open-resonance-btn]) .zen-exit-pill {{
    top: 52px;
  }}
  body:has(#resonance-panel.open) .zen-exit-pill {{
    display: none !important;
    visibility: hidden !important;
    pointer-events: none !important;
  }}
  body:has(#resonance-panel.open) .zen-exit-pill {{
    display: none !important;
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
    align-items: stretch;
    width: 100%;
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
  .peek-drawer.is-reader-mode .pdf-toolbar {{
    position: fixed;
    bottom: 66px;
    left: 50%;
  }}
  .peek-drawer.is-reader-mode.is-zen .pdf-toolbar {{
    bottom: 18px;
  }}

  @media (max-width: 820px) {{
    .peek-drawer.is-reader-mode .pdf-toolbar {{
      left: 10px !important;
      right: 10px !important;
      width: auto !important;
      max-width: none !important;
      transform: translateY(0) !important;
      padding: 6px 10px !important;
      justify-content: center !important;
      bottom: 64px !important;
      z-index: 10020 !important;
    }}
    .peek-drawer.is-reader-mode .pdf-toolbar.is-autohide {{
      transform: translateY(14px) !important;
    }}
    .peek-drawer.is-reader-mode .pdf-toolbar.is-hud-visible {{
      transform: translateY(0) !important;
    }}
    .peek-drawer.is-reader-mode.is-zen .pdf-toolbar {{
      bottom: 16px !important;
    }}
  }}
  .pdf-toolbar {{
    position: fixed;
    bottom: 66px;
    left: 50%;
    transform: translateX(-50%) translateY(0);
    z-index: 10020 !important;
    width: auto;
    max-width: min(94vw, 820px);
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    padding: 7px 14px;
    border-radius: 999px;
    background: rgba(18, 21, 28, 0.92);
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
    border: 1px solid rgba(212, 175, 55, 0.32);
    box-shadow: 0 8px 26px rgba(0, 0, 0, 0.55);
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.69rem;
    color: var(--muted);
    opacity: 1;
    transition: opacity 0.28s ease, transform 0.28s ease;
  }}
  .pdf-toolbar.is-autohide {{
    opacity: 0 !important;
    transform: translateX(-50%) translateY(14px);
    pointer-events: none !important;
  }}
  .pdf-toolbar:hover,
  .pdf-toolbar.is-hud-visible {{
    opacity: 1 !important;
    transform: translateX(-50%) translateY(0) !important;
    pointer-events: auto !important;
  }}
  @media (max-width: 820px) {{
    .peek-drawer.is-reader-mode .pdf-toolbar:hover,
    .peek-drawer.is-reader-mode .pdf-toolbar.is-hud-visible {{
      transform: translateY(0) !important;
    }}
    .peek-drawer.is-reader-mode .pdf-toolbar.is-autohide {{
      transform: translateY(14px) !important;
    }}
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
    max-width: none;
    height: auto;
    border-radius: 1px 2px 2px 1px;
    border-left: 2px solid rgba(42, 34, 26, 0.9);
    box-shadow:
      1px 1px 0 #e6dfd1,
      2px 2px 0 #b8ae99,
      3px 3px 0 #dfd6c5,
      4px 4px 0 #a69b86,
      5px 5px 0 #d6ccba,
      6px 6px 0 #998e79,
      7px 7px 0 #cfc4b0,
      8px 8px 0 #8d826e,
      9px 9px 0 #c4b8a3,
      10px 10px 0 #807662,
      11px 11px 0 #b9ad97,
      12px 12px 0 #6f6655,
      13px 13px 0 #ada08b,
      14px 14px 0 #5b5345,
      -4px 2px 12px rgba(0, 0, 0, 0.5),
      8px 20px 36px rgba(0, 0, 0, 0.72);
    background: #f5f0e6;
  }}
  #pdf-canvas-row {{
    padding: 12px 14px 24px 6px;
    background: transparent;
  }}
  @media (max-width: 820px) {{
    #pdf-canvas-row {{
      padding: 6px 10px 14px 4px;
    }}
    #peek-pdf-canvas, #peek-pdf-canvas-2 {{
      border-left: 1.5px solid rgba(42, 34, 26, 0.9);
      box-shadow:
        1px 1px 0 #e6dfd1,
        2px 2px 0 #b8ae99,
        3px 3px 0 #dfd6c5,
        4px 4px 0 #a69b86,
        5px 5px 0 #d6ccba,
        6px 6px 0 #998e79,
        7px 7px 0 #cfc4b0,
        8px 8px 0 #6f6655,
        -2px 1px 8px rgba(0, 0, 0, 0.45),
        4px 12px 22px rgba(0, 0, 0, 0.65);
    }}
  }}
  .pdf-canvas-row.is-spread #peek-pdf-canvas,
  .pdf-canvas-row.is-spread #peek-pdf-canvas-2 {{
    max-width: calc(50% - 6px);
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
  .title-tree-wrap {{
    position: relative;
    display: flex;
    justify-content: center;
    align-items: center;
    margin: 0.05rem 0 0.25rem;
  }}
  .twelve-wordmark-svg {{
    width: min(640px, 97vw);
    height: auto;
    overflow: visible;
    cursor: pointer;
    filter: drop-shadow(0 14px 38px rgba(0, 0, 0, 0.65));
    transition: filter 0.65s ease;
  }}
  .twelve-wordmark-svg:hover {{
    filter: drop-shadow(0 16px 46px rgba(212, 175, 55, 0.36)) drop-shadow(0 0 32px rgba(129, 201, 149, 0.24));
  }}
  .twelve-wordmark-svg .tol-root,
  .twelve-wordmark-svg .tol-bough {{
    stroke-dasharray: 540;
    stroke-dashoffset: 0;
    animation: tolGrow 2.3s cubic-bezier(0.22, 1, 0.36, 1) both;
  }}
  .twelve-wordmark-svg .tol-canopy {{
    transform-box: fill-box;
    transform-origin: center bottom;
    animation: canopyBreathe 8.5s ease-in-out infinite alternate;
  }}
  .twelve-wordmark-svg .tol-leaf-cluster {{
    transform-box: fill-box;
    transform-origin: center;
    animation: frondSway 6.8s ease-in-out infinite alternate;
    transition: fill 0.45s ease;
  }}
  .twelve-wordmark-svg:hover .tol-leaf-cluster {{
    fill: #98dba9;
  }}
  .twelve-wordmark-svg .tol-item {{
    transform-box: fill-box;
    transform-origin: center;
    animation: roseUnfurl 2.0s cubic-bezier(0.22, 1, 0.36, 1) both;
    transition: transform 0.5s cubic-bezier(0.34, 1.56, 0.64, 1), filter 0.4s ease;
  }}
  .twelve-wordmark-svg .tol-fruit {{
    transform-box: fill-box;
    transform-origin: top center;
    animation: fruitPendulum 5.4s ease-in-out infinite alternate;
    transition: transform 0.45s cubic-bezier(0.34, 1.56, 0.64, 1), filter 0.4s ease;
  }}
  .twelve-wordmark-svg.is-pulsing .tol-item,
  .twelve-wordmark-svg.is-pulsing .tol-fruit {{
    filter: drop-shadow(0 0 14px rgba(255, 224, 130, 0.95)) drop-shadow(0 0 22px rgba(244, 184, 200, 0.65));
  }}
  .twelve-wordmark-svg .tol-word {{
    transition: filter 0.5s ease;
  }}
  .twelve-wordmark-svg:hover .tol-word {{
    filter: drop-shadow(0 2px 18px rgba(243, 217, 139, 0.48));
  }}
  .twelve-wordmark-svg .falling-petal {{
    opacity: 0;
    pointer-events: none;
  }}
  .twelve-wordmark-svg:hover .falling-petal,
  .twelve-wordmark-svg.is-pulsing .falling-petal {{
    animation: petalDrift 4.6s ease-in-out infinite;
  }}
  @keyframes tolGrow {{
    from {{ stroke-dashoffset: 540; opacity: 0.15; }}
    to   {{ stroke-dashoffset: 0; opacity: 1; }}
  }}
  @keyframes canopyBreathe {{
    from {{ transform: scale(0.992); }}
    to   {{ transform: scale(1.014); }}
  }}
  @keyframes fruitPendulum {{
    from {{ transform: rotate(-3.2deg); }}
    to   {{ transform: rotate(3.2deg); }}
  }}
  @keyframes roseUnfurl {{
    0%   {{ transform: scale(0.15) rotate(-45deg); opacity: 0; }}
    70%  {{ transform: scale(1.06) rotate(5deg); opacity: 1; }}
    100% {{ transform: scale(1) rotate(0deg); opacity: 1; }}
  }}
  @keyframes frondSway {{
    from {{ transform: rotate(-2deg); }}
    to   {{ transform: rotate(2.4deg); }}
  }}
  @keyframes petalDrift {{
    0%   {{ transform: translate(0, 0) rotate(0deg) scale(0.8); opacity: 0; }}
    18%  {{ opacity: 0.92; }}
    82%  {{ opacity: 0.78; }}
    100% {{ transform: translate(16px, 52px) rotate(155deg) scale(1.05); opacity: 0; }}
  }}
  @media (prefers-reduced-motion: reduce) {{
    .twelve-wordmark-svg .tol-root,
    .twelve-wordmark-svg .tol-bough,
    .twelve-wordmark-svg .tol-canopy,
    .twelve-wordmark-svg .tol-leaf-cluster,
    .twelve-wordmark-svg .tol-item,
    .twelve-wordmark-svg .tol-fruit,
    .twelve-wordmark-svg .falling-petal {{ animation: none !important; }}
  }}
  .twelve-wordmark-svg .tol-river-water {{
    transition: opacity 0.5s ease;
  }}
  .twelve-wordmark-svg .tol-caustic-wave {{
    stroke-dasharray: 44 24;
    animation: riverFlowPerspective 4.8s linear infinite;
  }}
  .twelve-wordmark-svg .tol-caustic-wave.c2 {{
    stroke-dasharray: 28 36;
    animation-duration: 6.8s;
    animation-delay: -1.8s;
  }}
  .twelve-wordmark-svg .tol-caustic-wave.c3 {{
    stroke-dasharray: 20 30;
    animation-duration: 4.1s;
    animation-delay: -0.9s;
  }}
  .twelve-wordmark-svg .tol-water-ripple {{
    transform-box: fill-box;
    transform-origin: center;
    animation: rippleExpand 3.8s ease-out infinite;
  }}
  .twelve-wordmark-svg.is-pulsing .tol-river-bed {{
    filter: drop-shadow(0 0 18px rgba(155, 215, 255, 0.95)) drop-shadow(0 0 28px rgba(243, 217, 139, 0.7));
  }}
  @keyframes riverFlowPerspective {{
    from {{ stroke-dashoffset: 168; }}
    to   {{ stroke-dashoffset: 0; }}
  }}
  @keyframes rippleExpand {{
    0%   {{ transform: scale(0.55); opacity: 0.85; }}
    100% {{ transform: scale(1.5); opacity: 0; }}
  }}
    100% {{ transform: scale(1.45); opacity: 0; }}
  }}
    to   {{ transform: scale(1.25); opacity: 0.95; }}
  }}
    to   {{ stroke-dashoffset: 0; }}
  }}
  @media (max-width: 600px) {{
    .hero {{ overflow-x: clip; }}
    .title-tree-wrap {{ margin: 0 0 0.1rem; }}
    .twelve-wordmark-svg {{ width: 100%; max-width: 420px; }}
  }}
</style>
</head>
<body data-base-url="{prefix}">
<header class="hero">
  <div class="crest" role="img" title="Life" aria-label="Life"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 12.2C9.5 10.2 8.2 8.2 8.2 6.2C8.2 4.1 9.9 2.5 12 2.5C14.1 2.5 15.8 4.1 15.8 6.2C15.8 8.2 14.5 10.2 12 12.2Z"/><path d="M6.2 12.2H17.8"/><path d="M12 12.2V21.5"/></svg></div>
  <h1 class="title-tree-wrap" aria-label="Twelve">
    <svg id="twelve-eden-svg" class="twelve-wordmark-svg" viewBox="0 0 680 275" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="TWELVE — Tree of Life">
      <defs>
        <linearGradient id="tolBark" x1="340" y1="268" x2="340" y2="55" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#3d2e22" stop-opacity="0.1"/>
          <stop offset="22%" stop-color="#7c6042"/>
          <stop offset="58%" stop-color="#a88754"/>
          <stop offset="100%" stop-color="#79b88b"/>
        </linearGradient>
        <linearGradient id="tolSap" x1="340" y1="255" x2="340" y2="45" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#d4af37" stop-opacity="0.15"/>
          <stop offset="50%" stop-color="#f3d98b" stop-opacity="0.85"/>
          <stop offset="100%" stop-color="#81c995" stop-opacity="0.9"/>
        </linearGradient>
        <linearGradient id="edenGoldText" x1="120" y1="95" x2="560" y2="162" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#fcf0ca"/>
          <stop offset="32%" stop-color="#d4af37"/>
          <stop offset="68%" stop-color="#f5dc93"/>
          <stop offset="100%" stop-color="#b58924"/>
        </linearGradient>
        <radialGradient id="roseOuter" cx="42%" cy="38%" r="58%">
          <stop offset="0%" stop-color="#fff2f6"/>
          <stop offset="52%" stop-color="#f096b2"/>
          <stop offset="100%" stop-color="#b84a6e"/>
        </radialGradient>
        <radialGradient id="roseInner" cx="50%" cy="45%" r="50%">
          <stop offset="0%" stop-color="#fffaf0"/>
          <stop offset="58%" stop-color="#fbd2df"/>
          <stop offset="100%" stop-color="#dc7594"/>
        </radialGradient>
        <radialGradient id="lilyGrad" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#fffef9"/>
          <stop offset="62%" stop-color="#fae49e"/>
          <stop offset="100%" stop-color="#cfa530"/>
        </radialGradient>
        <radialGradient id="goldenFruit" cx="38%" cy="32%" r="65%">
          <stop offset="0%" stop-color="#fff8dc"/>
          <stop offset="42%" stop-color="#f5c85c"/>
          <stop offset="82%" stop-color="#d4882a"/>
          <stop offset="100%" stop-color="#8f4a18"/>
        </radialGradient>
        <radialGradient id="edenCanopyGlow" cx="50%" cy="48%" r="50%">
          <stop offset="0%" stop-color="#d4af37" stop-opacity="0.28"/>
          <stop offset="48%" stop-color="#5d9c72" stop-opacity="0.14"/>
          <stop offset="100%" stop-color="#08090d" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="riverSourceGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="1"/>
          <stop offset="32%" stop-color="#d8eeff" stop-opacity="0.82"/>
          <stop offset="68%" stop-color="#8ab4f8" stop-opacity="0.34"/>
          <stop offset="100%" stop-color="#8ab4f8" stop-opacity="0"/>
        </radialGradient>
        <!-- Luminous crystal-blue water body visible against dark background on mobile & desktop -->
        <linearGradient id="riverDepthGrad" x1="340" y1="202" x2="340" y2="275" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#e3f3ff" stop-opacity="0.92"/>
          <stop offset="30%" stop-color="#7cb8ff" stop-opacity="0.72"/>
          <stop offset="72%" stop-color="#4888db" stop-opacity="0.52"/>
          <stop offset="100%" stop-color="#2a5ca8" stop-opacity="0.08"/>
        </linearGradient>
        <!-- Reflected golden canopy light on the water surface -->
        <linearGradient id="riverCanopyReflection" x1="340" y1="202" x2="340" y2="272" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#fff8dc" stop-opacity="0.96"/>
          <stop offset="38%" stop-color="#f3d98b" stop-opacity="0.68"/>
          <stop offset="75%" stop-color="#9ad8ab" stop-opacity="0.34"/>
          <stop offset="100%" stop-color="#8ab4f8" stop-opacity="0"/>
        </linearGradient>
        <!-- Specular silver-white wave crest highlights -->
        <linearGradient id="riverCrestSpec" x1="340" y1="204" x2="340" y2="274" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="0.98"/>
          <stop offset="55%" stop-color="#cce8ff" stop-opacity="0.82"/>
          <stop offset="100%" stop-color="#8ab4f8" stop-opacity="0.1"/>
        </linearGradient>
      </defs>

      <!-- Luminous Tree of Life Halo -->
      <ellipse cx="340" cy="134" rx="285" ry="104" fill="url(#edenCanopyGlow)"/>
      <!-- LAYER 0.5: Luminous Springhead Pool beneath the Roots -->
      <g class="tol-river-bed">
        <ellipse cx="340" cy="252" rx="145" ry="18" fill="#6cb2ff" fill-opacity="0.16"/>
        <ellipse cx="340" cy="252" rx="85" ry="10" fill="#dff2ff" fill-opacity="0.24"/>
        <ellipse cx="340" cy="252" rx="36" ry="4.5" fill="#fff8dc" fill-opacity="0.55"/>
      </g>

      <!-- LAYER 1: Deep Anchored Roots & Sculpted Intertwined Trunk -->
      <g stroke="url(#tolBark)" stroke-linecap="round" fill="none">
        <!-- Wide outer roots -->
        <path class="tol-root" d="M205 264 C262 252, 304 236, 331 202" stroke-width="2.8"/>
        <path class="tol-root" d="M475 264 C418 252, 376 236, 349 202" stroke-width="2.8"/>
        <!-- Mid roots -->
        <path class="tol-root" d="M252 268 C290 253, 316 236, 335 202" stroke-width="2.1"/>
        <path class="tol-root" d="M428 268 C390 253, 364 236, 345 202" stroke-width="2.1"/>
        <!-- Taproots -->
        <path class="tol-root" d="M298 270 C318 254, 330 236, 338 202" stroke-width="1.5"/>
        <path class="tol-root" d="M382 270 C362 254, 350 236, 342 202" stroke-width="1.5"/>

        <!-- Braided ancient trunk -->
        <path class="tol-bough" d="M331 208 C312 182, 358 164, 336 138" stroke-width="6.5"/>
        <path class="tol-bough" d="M349 208 C368 180, 322 164, 344 138" stroke-width="5.6"/>
        <path class="tol-bough" d="M340 206 C336 184, 346 164, 340 138" stroke="url(#tolSap)" stroke-width="1.6"/>

        <!-- Sweeping Primary Boughs forming the Crown of Life -->
        <!-- Left lower & upper boughs -->
        <path class="tol-bough" d="M336 148 C272 148, 188 144, 118 132 C84 126, 66 102, 74 74 C82 48, 112 34, 144 40" stroke-width="2.9"/>
        <path class="tol-bough" d="M332 142 C292 104, 246 62, 192 40 C164 28, 134 32, 118 46" stroke-width="2.2"/>
        <!-- Right lower & upper boughs -->
        <path class="tol-bough" d="M344 148 C408 148, 492 144, 562 132 C596 126, 614 102, 606 74 C598 48, 568 34, 536 40" stroke-width="2.9"/>
        <path class="tol-bough" d="M348 142 C388 104, 434 62, 488 40 C516 28, 546 32, 562 46" stroke-width="2.2"/>
        <!-- High Crown Arch uniting both halves of the canopy -->
        <path class="tol-bough" d="M236 58 C272 24, 408 24, 444 58" stroke-width="1.9"/>
        <path class="tol-bough" d="M340 138 C334 96, 336 58, 340 26" stroke-width="2.0"/>
      </g>

      <!-- LAYER 2: Full Botanical Canopy Silhouette & Layered Foliage -->
      <g class="tol-canopy">
        <g class="tol-leaf-cluster" fill="#4f8c64" fill-opacity="0.62">
          <!-- Outer canopy crown clusters -->
          <path d="M96 104 C68 96, 58 72, 74 58 C90 68, 96 84, 96 104 Z"/>
          <path d="M136 50 C122 28, 140 10, 160 18 C154 34, 146 44, 136 50 Z"/>
          <path d="M204 44 C192 22, 208 6, 228 14 C222 30, 214 38, 204 44 Z"/>
          <path d="M282 32 C276 12, 294 2, 310 12 C300 22, 290 28, 282 32 Z"/>
          <path d="M398 32 C404 12, 386 2, 370 12 C380 22, 390 28, 398 32 Z"/>
          <path d="M476 44 C488 22, 472 6, 452 14 C458 30, 466 38, 476 44 Z"/>
          <path d="M544 50 C558 28, 540 10, 520 18 C526 34, 534 44, 544 50 Z"/>
          <path d="M584 104 C612 96, 622 72, 606 58 C590 68, 584 84, 584 104 Z"/>
          <!-- Lower bough foliage -->
          <path d="M184 146 C166 166, 142 168, 136 154 C154 146, 170 144, 184 146 Z"/>
          <path d="M496 146 C514 166, 538 168, 544 154 C526 146, 510 144, 496 146 Z"/>
        </g>
      </g>

      <!-- LAYER 3: Sculpted Gold Serif Wordmark: TWELVE -->
      <text class="tol-word" x="340" y="148" text-anchor="middle"
            font-family="'Cormorant Garamond', Georgia, serif"
            font-size="96" font-weight="600" letter-spacing="8"
            fill="url(#edenGoldText)"
            stroke="rgba(10, 12, 18, 0.78)" stroke-width="1.2">TWELVE</text>

      <!-- LAYER 4: Foreground Tendrils & Emerald Leaves Weaving Around Letters -->
      <g stroke="#92d4a5" stroke-linecap="round" fill="none">
        <path class="tol-bough" d="M126 94 C142 82, 160 84, 172 96" stroke-width="1.7"/>
        <path class="tol-bough" d="M148 88 C144 108, 150 128, 144 146" stroke-width="1.5"/>
        <path class="tol-bough" d="M212 146 C224 122, 232 102, 224 82" stroke-width="1.6"/>
        <path class="tol-bough" d="M312 146 C306 124, 314 104, 328 88" stroke-width="1.6"/>
        <path class="tol-bough" d="M388 144 C404 138, 420 126, 432 106" stroke-width="1.55"/>
        <path class="tol-bough" d="M460 86 C470 106, 472 126, 464 146" stroke-width="1.6"/>
        <path class="tol-bough" d="M554 94 C538 82, 520 84, 508 96" stroke-width="1.7"/>
      </g>

      <g class="tol-leaf-cluster" fill="#81c995" fill-opacity="0.92">
        <path d="M134 90 C118 80, 116 64, 130 60 C138 68, 138 80, 134 90 Z"/>
        <path d="M224 94 C210 84, 210 68, 222 66 C228 76, 228 84, 224 94 Z"/>
        <path d="M276 148 C262 162, 246 160, 244 148 C256 142, 266 144, 276 148 Z"/>
        <path d="M326 94 C318 78, 330 66, 342 72 C340 82, 332 88, 326 94 Z"/>
        <path d="M404 148 C418 162, 434 160, 436 148 C424 142, 414 144, 404 148 Z"/>
        <path d="M462 94 C476 84, 476 68, 464 66 C458 76, 458 84, 462 94 Z"/>
        <path d="M546 90 C562 80, 564 64, 550 60 C542 68, 542 80, 546 90 Z"/>
      </g>

      <!-- LAYER 5: THE TWELVE FRUITS & BLOSSOMS OF THE TREE OF LIFE -->
      <!-- #1: Rose on Left T Crown -->
      <g class="flower-anchor" data-x="120" data-y="86" transform="translate(120, 86)">
        <g class="tol-item" style="animation-delay: 0.2s;">
          <circle cx="0" cy="-8.5" r="6.2" fill="url(#roseOuter)"/>
          <circle cx="8.1" cy="-2.6" r="6.2" fill="url(#roseOuter)"/>
          <circle cx="5.0" cy="6.9" r="6.2" fill="url(#roseOuter)"/>
          <circle cx="-5.0" cy="6.9" r="6.2" fill="url(#roseOuter)"/>
          <circle cx="-8.1" cy="-2.6" r="6.2" fill="url(#roseOuter)"/>
          <circle cx="0" cy="-4.0" r="3.9" fill="url(#roseInner)"/>
          <circle cx="3.6" cy="2.0" r="3.9" fill="url(#roseInner)"/>
          <circle cx="-3.6" cy="2.0" r="3.9" fill="url(#roseInner)"/>
          <circle cx="0" cy="0" r="2.7" fill="#d4af37"/>
        </g>
      </g>

      <!-- #2: Golden Fruit hanging beneath Left Bough (T/W) -->
      <g class="flower-anchor" data-x="108" data-y="142" transform="translate(108, 142)">
        <g class="tol-fruit" style="animation-delay: 0.3s;">
          <path d="M0 -10 L0 -4" stroke="#81c995" stroke-width="1.5"/>
          <ellipse cx="0" cy="2" rx="6.2" ry="7.4" fill="url(#goldenFruit)"/>
          <path d="M-2.2 9.4 L0 11.6 L2.2 9.4" fill="#d4af37"/>
        </g>
      </g>

      <!-- #3: Golden Lily above T/W -->
      <g class="flower-anchor" data-x="176" data-y="60" transform="translate(176, 60)">
        <g class="tol-item" style="animation-delay: 0.4s;">
          <ellipse cx="0" cy="-8.2" rx="3.3" ry="7.8" fill="url(#lilyGrad)"/>
          <ellipse cx="7.8" cy="-2.5" rx="3.3" ry="7.8" transform="rotate(72 7.8 -2.5)" fill="url(#lilyGrad)"/>
          <ellipse cx="4.8" cy="6.6" rx="3.3" ry="7.8" transform="rotate(144 4.8 6.6)" fill="url(#lilyGrad)"/>
          <ellipse cx="-4.8" cy="6.6" rx="3.3" ry="7.8" transform="rotate(216 -4.8 6.6)" fill="url(#lilyGrad)"/>
          <ellipse cx="-7.8" cy="-2.5" rx="3.3" ry="7.8" transform="rotate(288 -7.8 -2.5)" fill="url(#lilyGrad)"/>
          <circle cx="0" cy="0" r="2.9" fill="#eb9cb4"/>
        </g>
      </g>

      <!-- #4: Rose on Center Peak of W -->
      <g class="flower-anchor" data-x="230" data-y="84" transform="translate(230, 84)">
        <g class="tol-item" style="animation-delay: 0.55s;">
          <circle cx="0" cy="-7.8" r="5.8" fill="url(#roseOuter)"/>
          <circle cx="7.4" cy="-2.4" r="5.8" fill="url(#roseOuter)"/>
          <circle cx="4.6" cy="6.3" r="5.8" fill="url(#roseOuter)"/>
          <circle cx="-4.6" cy="6.3" r="5.8" fill="url(#roseOuter)"/>
          <circle cx="-7.4" cy="-2.4" r="5.8" fill="url(#roseOuter)"/>
          <circle cx="0" cy="-3.8" r="3.7" fill="url(#roseInner)"/>
          <circle cx="3.5" cy="1.9" r="3.7" fill="url(#roseInner)"/>
          <circle cx="-3.5" cy="1.9" r="3.7" fill="url(#roseInner)"/>
          <circle cx="0" cy="0" r="2.6" fill="#d4af37"/>
        </g>
      </g>

      <!-- #5: Golden Fruit hanging under W/E -->
      <g class="flower-anchor" data-x="212" data-y="162" transform="translate(212, 162)">
        <g class="tol-fruit" style="animation-delay: 0.7s;">
          <path d="M0 -11 L0 -4" stroke="#81c995" stroke-width="1.5"/>
          <ellipse cx="0" cy="2" rx="6.0" ry="7.2" fill="url(#goldenFruit)"/>
          <path d="M-2.0 9.2 L0 11.4 L2.0 9.2" fill="#d4af37"/>
        </g>
      </g>

      <!-- #6: Crown Rose at Apex of Tree (above E/L) -->
      <g class="flower-anchor" data-x="340" data-y="26" transform="translate(340, 26)">
        <g class="tol-item" style="animation-delay: 0.85s;">
          <circle cx="0" cy="-9.2" r="6.8" fill="url(#roseOuter)"/>
          <circle cx="8.8" cy="-2.8" r="6.8" fill="url(#roseOuter)"/>
          <circle cx="5.4" cy="7.5" r="6.8" fill="url(#roseOuter)"/>
          <circle cx="-5.4" cy="7.5" r="6.8" fill="url(#roseOuter)"/>
          <circle cx="-8.8" cy="-2.8" r="6.8" fill="url(#roseOuter)"/>
          <circle cx="0" cy="-4.4" r="4.3" fill="url(#roseInner)"/>
          <circle cx="3.9" cy="2.2" r="4.3" fill="url(#roseInner)"/>
          <circle cx="-3.9" cy="2.2" r="4.3" fill="url(#roseInner)"/>
          <circle cx="0" cy="0" r="3.0" fill="#d4af37"/>
        </g>
      </g>

      <!-- #7: Rose on Crown of First E -->
      <g class="flower-anchor" data-x="332" data-y="80" transform="translate(332, 80)">
        <g class="tol-item" style="animation-delay: 1.0s;">
          <circle cx="0" cy="-8.0" r="5.9" fill="url(#roseOuter)"/>
          <circle cx="7.6" cy="-2.5" r="5.9" fill="url(#roseOuter)"/>
          <circle cx="4.7" cy="6.5" r="5.9" fill="url(#roseOuter)"/>
          <circle cx="-4.7" cy="6.5" r="5.9" fill="url(#roseOuter)"/>
          <circle cx="-7.6" cy="-2.5" r="5.9" fill="url(#roseOuter)"/>
          <circle cx="0" cy="-3.9" r="3.8" fill="url(#roseInner)"/>
          <circle cx="3.6" cy="2.0" r="3.8" fill="url(#roseInner)"/>
          <circle cx="-3.6" cy="2.0" r="3.8" fill="url(#roseInner)"/>
          <circle cx="0" cy="0" r="2.7" fill="#d4af37"/>
        </g>
      </g>

      <!-- #8: Rose on Base Foot of L -->
      <g class="flower-anchor" data-x="412" data-y="144" transform="translate(412, 144)">
        <g class="tol-item" style="animation-delay: 1.15s;">
          <circle cx="0" cy="-7.6" r="5.6" fill="url(#roseOuter)"/>
          <circle cx="7.2" cy="-2.3" r="5.6" fill="url(#roseOuter)"/>
          <circle cx="4.5" cy="6.1" r="5.6" fill="url(#roseOuter)"/>
          <circle cx="-4.5" cy="6.1" r="5.6" fill="url(#roseOuter)"/>
          <circle cx="-7.2" cy="-2.3" r="5.6" fill="url(#roseOuter)"/>
          <circle cx="0" cy="-3.6" r="3.6" fill="url(#roseInner)"/>
          <circle cx="3.4" cy="1.8" r="3.6" fill="url(#roseInner)"/>
          <circle cx="-3.4" cy="1.8" r="3.6" fill="url(#roseInner)"/>
          <circle cx="0" cy="0" r="2.5" fill="#d4af37"/>
        </g>
      </g>

      <!-- #9: Golden Fruit hanging under L/V -->
      <g class="flower-anchor" data-x="468" data-y="162" transform="translate(468, 162)">
        <g class="tol-fruit" style="animation-delay: 1.3s;">
          <path d="M0 -11 L0 -4" stroke="#81c995" stroke-width="1.5"/>
          <ellipse cx="0" cy="2" rx="6.0" ry="7.2" fill="url(#goldenFruit)"/>
          <path d="M-2.0 9.2 L0 11.4 L2.0 9.2" fill="#d4af37"/>
        </g>
      </g>

      <!-- #10: Golden Lily above V/E -->
      <g class="flower-anchor" data-x="504" data-y="60" transform="translate(504, 60)">
        <g class="tol-item" style="animation-delay: 1.45s;">
          <ellipse cx="0" cy="-8.2" rx="3.3" ry="7.8" fill="url(#lilyGrad)"/>
          <ellipse cx="7.8" cy="-2.5" rx="3.3" ry="7.8" transform="rotate(72 7.8 -2.5)" fill="url(#lilyGrad)"/>
          <ellipse cx="4.8" cy="6.6" rx="3.3" ry="7.8" transform="rotate(144 4.8 6.6)" fill="url(#lilyGrad)"/>
          <ellipse cx="-4.8" cy="6.6" rx="3.3" ry="7.8" transform="rotate(216 -4.8 6.6)" fill="url(#lilyGrad)"/>
          <ellipse cx="-7.8" cy="-2.5" rx="3.3" ry="7.8" transform="rotate(288 -7.8 -2.5)" fill="url(#lilyGrad)"/>
          <circle cx="0" cy="0" r="2.9" fill="#eb9cb4"/>
        </g>
      </g>

      <!-- #11: Golden Fruit hanging beneath Right Bough -->
      <g class="flower-anchor" data-x="572" data-y="142" transform="translate(572, 142)">
        <g class="tol-fruit" style="animation-delay: 1.6s;">
          <path d="M0 -10 L0 -4" stroke="#81c995" stroke-width="1.5"/>
          <ellipse cx="0" cy="2" rx="6.2" ry="7.4" fill="url(#goldenFruit)"/>
          <path d="M-2.2 9.4 L0 11.6 L2.2 9.4" fill="#d4af37"/>
        </g>
      </g>

      <!-- #12: Rose on Right E Crown -->
      <g class="flower-anchor" data-x="560" data-y="86" transform="translate(560, 86)">
        <g class="tol-item" style="animation-delay: 1.75s;">
          <circle cx="0" cy="-8.5" r="6.2" fill="url(#roseOuter)"/>
          <circle cx="8.1" cy="-2.6" r="6.2" fill="url(#roseOuter)"/>
          <circle cx="5.0" cy="6.9" r="6.2" fill="url(#roseOuter)"/>
          <circle cx="-5.0" cy="6.9" r="6.2" fill="url(#roseOuter)"/>
          <circle cx="-8.1" cy="-2.6" r="6.2" fill="url(#roseOuter)"/>
          <circle cx="0" cy="-4.0" r="3.9" fill="url(#roseInner)"/>
          <circle cx="3.6" cy="2.0" r="3.9" fill="url(#roseInner)"/>
          <circle cx="-3.6" cy="2.0" r="3.9" fill="url(#roseInner)"/>
          <circle cx="0" cy="0" r="2.7" fill="#d4af37"/>
        </g>
      </g>

      <!-- Drifting Golden & Rose Petals -->
      <ellipse class="falling-petal" cx="165" cy="78" rx="4.6" ry="2.6" fill="#f7c8d6" style="animation-delay:0.2s;"/>
      <ellipse class="falling-petal" cx="265" cy="68" rx="4.2" ry="2.4" fill="#fae5b8" style="animation-delay:1.0s;"/>
      <ellipse class="falling-petal" cx="340" cy="48" rx="4.8" ry="2.7" fill="#f5c85c" style="animation-delay:0.5s;"/>
      <ellipse class="falling-petal" cx="425" cy="70" rx="4.2" ry="2.4" fill="#f7c8d6" style="animation-delay:1.4s;"/>
      <ellipse class="falling-petal" cx="515" cy="78" rx="4.6" ry="2.6" fill="#fae5b8" style="animation-delay:0.8s;"/>
    </svg>
  </h1>
  <div class="subtitle">Book of Remembrance &bull; Digital Codex &amp; Full-Text Archive</div>
  <p class="readers-note" style="max-width: 560px; margin: 0.65rem auto 0.25rem; padding: 0.55rem 0.95rem; border: 1px solid rgba(212, 175, 55, 0.22); border-radius: 10px; background: rgba(212, 175, 55, 0.04); color: var(--muted, #b8b2a6); font-size: 0.84rem; line-height: 1.45;">
    <strong style="color: var(--gold-soft, #f3d98b); font-weight: 600;">Reader’s Note:</strong> <em>Twelve</em> opens with its conclusion—the first pages carry the destination, while the thousands of pages that follow trace the path that led there. Pages 1–282 preserve early fragments; continuous prose begins around
    <button type="button" onclick="if(window.openCodexReader)window.openCodexReader(283,0);else if(window.openPeekDrawer)window.openPeekDrawer(283);" style="background: none; border: none; padding: 0; color: var(--gold-soft, #f3d98b); font: inherit; font-weight: 600; text-decoration: underline; text-underline-offset: 3px; cursor: pointer;">Page 283 &rarr;</button>
  </p>
  <div class="pill-row">
    <span class="pill" title="Twelve is one continuous manuscript; the division into volumes and split parts exists solely to keep PDF file sizes manageable.">Volumes I &ndash; III</span>
    <span class="pill">{page_count:,} Indexed Pages</span>
    <span class="pill">2021 &ndash; 2026</span>
    <span id="site-version-pill" class="pill" title="{_build_version_info()[1]}">{_build_version_info()[0]}</span>
    <button type="button" id="about-colophon-btn" class="pill" onclick="var m=document.getElementById('twelve-about-modal');if(m){{m.style.display='flex';m.setAttribute('aria-hidden','false');}}" title="About & Colophon" style="cursor:pointer;background:rgba(212,175,55,0.12);border-color:rgba(212,175,55,0.38);color:#f3d98b;font:inherit;">About</button>
    <button type="button" id="scribe-status-pill" class="pill scribe-only" onclick="if(window.toggleTwelveScribeMode)window.toggleTwelveScribeMode(false);" title="Scribe Mode is active (Shift+S to toggle, click to return to Reader View)" style="cursor:pointer;background:rgba(212,175,55,0.22);border-color:rgba(212,175,55,0.75);color:#f3d98b;font:inherit;font-weight:600;">Scribe Mode</button>
  </div>
</header>

<style>
#twelve-search-tools-group .btn-card-act{{padding:4px 7px;font-size:0.73rem;}}
@media(max-width:960px){{#twelve-search-tools-group{{flex-wrap:wrap!important;}}}}
@media(max-width:680px){{
  #twelve-search-tools-group{{
    display:grid!important;
    grid-template-columns:repeat(2,minmax(0,1fr));
    gap:7px!important;
    padding:10px!important;
  }}
  #twelve-search-tools-group > .explore-label{{
    grid-column:1 / -1;
    margin-bottom:1px;
  }}
  #twelve-search-tools-group > .btn-card-act{{
    width:100%;
    margin-left:0!important;
    padding:8px 10px!important;
    font-size:0.78rem!important;
    text-align:center;
    justify-content:center;
  }}
}}
</style>
<div id="twelve-primary-read-row" style="max-width:1060px;margin:0 auto 10px;display:flex;justify-content:center;">
  <button type="button" id="primary-read-btn" class="btn-card-act is-starred" onclick="if(!(window.matchMedia('(display-mode: standalone)').matches||window.navigator.standalone===true)&&location.hostname==='twelvearchive.org'){{location.href='https://read.twelvearchive.org/';return;}}var b=document.querySelector('#reader-resume-bar [data-resume-g]');if(b){{b.click();}}else{{document.dispatchEvent(new KeyboardEvent('keydown',{{key:'o',bubbles:true}}));}}" title="Open / Resume Codex Reader (shortcut: o)" style="font-weight:700;font-size:1rem;padding:10px 38px;min-width:180px;border-radius:10px;background:#d4af37;border:1px solid #e5c65e;color:#111318;box-shadow:0 3px 16px rgba(212,175,55,0.32);letter-spacing:0.02em;white-space:nowrap;">Read</button>
</div>
<nav id="twelve-search-tools-group" aria-label="Archive study tools" style="max-width:1060px;margin:0 auto 12px;padding:7px 10px;display:flex;flex-wrap:wrap;align-items:center;gap:5px;background:rgba(24,22,19,0.72);border:1px solid rgba(212,175,55,0.26);border-radius:10px;">
  <span class="explore-label" style="font-size:0.68rem;letter-spacing:0.08em;text-transform:uppercase;color:rgba(243,217,139,0.78);font-weight:600;margin-right:2px;">Explore</span>
  <button type="button" id="main-scripture-reader-btn" class="btn-card-act" onclick="window.openScriptureReader && window.openScriptureReader()" title="Open Bible & Quran Reader (shortcut: b)" style="white-space:nowrap;flex-shrink:0;">Scripture (b)</button>
  <button type="button" id="main-dict-btn" class="btn-card-act" title="Dictionary & Etymology Lookup (d) — or click any word" style="white-space:nowrap;flex-shrink:0;">Dictionary (d)</button>
  <button type="button" id="main-notes-index-btn" class="btn-card-act" onclick="window.openNotesIndexModal && window.openNotesIndexModal()" title="Browse all margin notes" style="white-space:nowrap;flex-shrink:0;">Notes (0)</button>
  <button type="button" id="main-shortcuts-btn" class="btn-card-act" onclick="window.toggleShortcutModal && window.toggleShortcutModal()" title="Keyboard Shortcuts (?)" style="white-space:nowrap;flex-shrink:0;margin-left:auto;">Shortcuts (?)</button>
</nav>

<div id="reader-resume-bar" class="reader-resume-bar" style="display:none;"></div>

<section id="serendipity-box" class="serendipity-shell" style="display:none;"></section>

<div id="search-collapsible-wrap">
<section id="search-shell" class="search-shell">
  <div id="search-collapsed-bar" style="display:none;justify-content:space-between;align-items:center;gap:8px;">
    <span style="font-size:0.78rem;letter-spacing:0.06em;text-transform:uppercase;color:#f5d77f;font-weight:600;">Search Codex</span>
    <button type="button" id="show-search-btn" class="btn-card-act" aria-expanded="false" onclick="window.toggleSearchSection && window.toggleSearchSection(true)" style="padding:2px 9px;font-size:0.7rem;">Show Search</button>
  </div>
  <div id="search-expanded-body">
  <div class="search-input-wrap">
    <div class="search-input-wrap" style="position:relative;flex:1;min-width:0;display:flex;align-items:center;">
        <input id="q" type="search" placeholder="Search handwritten entries, dates (e.g. 5/2/21), names, or phrases..." style="width:100%;padding-right:2.35rem;">
        <span class="kbd-hint">/</span>
      </div>
      <button type="button" id="toggle-search-btn" class="btn-card-act" aria-expanded="true" onclick="window.toggleSearchSection && window.toggleSearchSection(false)" style="white-space:nowrap;flex-shrink:0;">Hide Search</button>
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
  </div>
</section>

<div class="meta" id="stats" style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;"><span>Indexed {page_count:,} pages. Press / to search or expand the codex below.</span><button type="button" id="home-changelog-pill" class="btn-card-act" style="font-size:0.74rem;padding:2px 9px;border-radius:999px;" title="View recent OCR fixes and site updates (Cmd+K → Changelog)">What's New</button></div>
</div>

<script>
(function() {{
  var KEY = "twelve_hide_search_v1";
  window.toggleSearchSection = function(forceShow) {{
    var body = document.getElementById("search-expanded-body");
    var bar = document.getElementById("search-collapsed-bar");
    var stats = document.getElementById("stats");
    var btn = document.getElementById("toggle-search-btn");
    if (!body || !bar) return;
    var hide = (typeof forceShow === "boolean") ? !forceShow : (body.style.display !== "none");
    body.style.display = hide ? "none" : "";
    bar.style.display = hide ? "flex" : "none";
    if (stats) stats.style.display = hide ? "none" : "";
    if (btn) btn.setAttribute("aria-expanded", hide ? "false" : "true");
    try {{ localStorage.setItem(KEY, hide ? "1" : "0"); }} catch (e) {{}}
  }};
  try {{
    if (localStorage.getItem(KEY) === "1") {{
      window.toggleSearchSection(false);
    }}
  }} catch (e) {{}}
  document.addEventListener("keydown", function(ev) {{
    if (ev.key === "/" && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {{
      var tag = (document.activeElement && document.activeElement.tagName) || "";
      if (tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") {{
        var body = document.getElementById("search-expanded-body");
        if (body && body.style.display === "none") {{
          window.toggleSearchSection(true);
        }}
      }}
    }}
  }}, true);
}})();
</script>

<details id="bookmarks-drawer" style="display:none;">
  <summary id="bookmarks-summary">Saved Passages (0)</summary>
  <div class="bm-toolbar">
    <button type="button" id="bm-export-btn" class="btn-card-act">Export JSON</button>
    <button type="button" id="bm-import-btn" class="btn-card-act">Import JSON</button>
    <input type="file" id="bm-import-file" accept=".json,application/json" style="display:none;" />
  </div>
  <div id="bookmarks-list" style="margin-top:10px;display:grid;gap:8px;"></div>
</details>

<details id="browse-drawer">
  <summary id="browse-summary">Browse Volumes &amp; Split Parts</summary>
  <div id="browse-content" style="margin-top:12px;display:grid;gap:14px;"></div>
</details>

<div id="entity-pulse-box" class="entity-pulse" style="display:none;"></div>

<div id="results"></div>

<div id="peek-backdrop" class="peek-backdrop"></div>
<aside id="peek-drawer" class="peek-drawer" aria-hidden="true" inert>
  <div class="peek-head">
    <div style="display:flex;align-items:center;gap:8px;min-width:0;flex:1;">
      <span id="peek-mode-badge" class="peek-mode-badge">Quick Peek</span>
      <button type="button" id="peek-scribe-badge" class="peek-mode-badge scribe-only" onclick="if(window.toggleTwelveScribeMode)window.toggleTwelveScribeMode(false);" title="Scribe Mode is active (Shift+S to toggle, click to exit Scribe Mode)" style="cursor:pointer;background:rgba(212,175,55,0.22);border:1px solid rgba(212,175,55,0.75);color:#f3d98b;font-weight:600;">Scribe</button>
      <span id="peek-title" class="peek-title">Page Preview</span>
    </div>
    <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;position:relative;">
      <button type="button" id="peek-open-reader-btn" class="btn-card-act is-starred" title="Open this page in the full Codex Reader (shortcut: m)">Open in Reader &rarr;</button>
      <button type="button" id="peek-view-mode-btn" class="btn-card-act" title="Cycle OCR Text, PDF Scan, or Split View (shortcut: v)">View: OCR</button>
      <button type="button" id="peek-meta-toggle-btn" class="btn-card-act" title="Show/hide page dates, volume links, and scripture refs (shortcut: i)">Info</button>
      <div class="peek-more-wrap" style="position:relative;display:inline-block;">
        <button type="button" id="peek-more-btn" class="btn-card-act" aria-expanded="false" title="Reader layout, tools, and shortcuts">&#8943; Tools</button>
        <div id="peek-more-menu" class="peek-more-menu" role="menu">
          <button type="button" id="peek-spread-btn" class="btn-card-act" title="Toggle 1-page or 2-page notebook spread (shortcut: s)">1-Page</button>
          <button type="button" id="peek-flip-anim-btn" class="btn-card-act" title="Toggle 3D page-turn animation">Page Flip: On</button>
          <button type="button" id="peek-scroll-btn" class="btn-card-act" title="Switch between left/right Page Flip and continuous Vertical Scroll (shortcut: c)">Mode: Flip</button>
          <button type="button" id="peek-reflow-btn" class="btn-card-act" title="Reflow ragged OCR line breaks into smooth paragraphs (shortcut: r)">Reflow</button>
          <button type="button" id="peek-zen-btn" class="btn-card-act" title="Hide toolbars for distraction-free reading (shortcut: z)">Zen</button>
          <button type="button" id="peek-scripture-reader-btn" class="btn-card-act" title="Open Bible & Quran Reader (shortcut: b)">Scripture (b)</button>
          <button type="button" id="peek-dict-btn" class="btn-card-act" title="Open Dictionary & Etymology Lookup (shortcut: d)">Dictionary (d)</button>
          <button type="button" id="peek-notes-toggle-btn" class="btn-card-act" title="Toggle margin notes for this page (shortcut: n)">Notes (n)</button>
          <button type="button" id="peek-set-place-btn" class="btn-card-act" title="Set your saved reading position to this page">Set Place</button>
          <button type="button" id="peek-copy-link-btn" class="btn-card-act" title="Copy deep link to this page">Copy Link</button>
          <button type="button" id="peek-cite-btn" class="btn-card-act" title="Copy formatted archival citation (shortcut: q)">Cite</button>
          <button type="button" id="peek-fix-toggle-btn" class="btn-card-act" title="Queue an OCR text correction (shortcut: e)">Fix OCR</button>
          <button type="button" id="peek-clear-hl-btn" class="btn-card-act" style="display:none;" title="Clear search highlights on page (shortcut: h)">Clear Highlights</button>
          <button type="button" id="peek-changelog-btn" class="btn-card-act" title="View recent OCR fixes and site updates">What's New</button>
          <button type="button" id="peek-shortcuts-btn" class="btn-card-act" title="Keyboard shortcuts (shortcut: ?)">Shortcuts (?)</button>
        </div>
      </div>
      <button type="button" id="peek-star-btn" class="btn-card-act">&#9734; Save</button>
      <div id="peek-saved-wrap" style="position:relative;display:inline-block;">
        <button type="button" id="peek-saved-menu-btn" class="btn-card-act" aria-expanded="false" title="Jump to any saved/bookmarked page">Saved (0) &#9662;</button>
        <div id="peek-saved-menu" class="peek-saved-menu" role="menu"></div>
      </div>
      <button type="button" id="peek-close-btn" class="btn-card-act" title="Close drawer (shortcut: Esc)">&times; Close</button>
    </div>
  </div>
  <div id="peek-sub" class="peek-sub"></div>
  <div id="ocr-fix-panel" class="ocr-fix-panel">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">
      <div style="font-family:'JetBrains Mono',monospace;font-size:0.72rem;color:var(--muted);flex:1;">
        Highlight misread text below to auto-fill, edit Corrected Text, then click <strong>Copy VLM Page Fix</strong> (or press <strong>⌘+Enter</strong>) and paste into Terminal.
      </div>
      <button type="button" id="ocr-fix-close-btn" class="btn-card-act" style="font-size:0.9rem;line-height:1;padding:3px 8px;flex-shrink:0;" title="Close OCR Fix panel" aria-label="Close OCR Fix panel">&times;</button>
    </div>
    <label>Original Text
      <textarea id="ocr-fix-bad" placeholder="Select text in the page below or paste here..."></textarea>
    </label>
    <label>Corrected Text
      <textarea id="ocr-fix-good" placeholder="Type the corrected text..."></textarea>
    </label>
    <div id="ocr-fix-diff-wrap" style="display:none;border:1px solid rgba(212,175,55,0.28);border-radius:8px;padding:8px 10px;background:rgba(13,17,23,0.75);">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:5px;font-family:'JetBrains Mono',monospace;font-size:0.68rem;color:var(--muted);">
        <span>Synoptic Diff <span id="ocr-fix-diff-stats" style="color:var(--gold-soft);"></span></span>
        <button type="button" id="ocr-fix-reset-btn" class="btn-card-act" style="font-size:0.66rem;padding:2px 7px;" title="Revert Corrected Text back to Original">Reset</button>
      </div>
      <div id="ocr-fix-diff-box" style="font-family:Georgia,serif;font-size:0.86rem;line-height:1.55;white-space:pre-wrap;word-break:break-word;color:var(--ink);"></div>
    </div>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
      <button type="button" id="ocr-fix-copy-vlm" class="btn-card-act is-starred" title="Copy page-specific fix-vlm command">Copy VLM Page Fix</button>
      <button type="button" id="ocr-fix-add-queue" class="btn-card-act" title="Queue this fix to sync across devices and run as a batch on Mac">Add to Queue</button>
      <span id="ocr-fix-status" style="font-family:'JetBrains Mono',monospace;font-size:0.7rem;color:#81c995;"></span>
    </div>
    <div id="ocr-queue-box" style="display:none;flex-direction:column;gap:8px;margin-top:8px;padding-top:8px;border-top:1px dashed rgba(255,255,255,0.14);">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
        <span id="ocr-queue-count" style="font-family:'JetBrains Mono',monospace;font-size:0.72rem;color:var(--gold-soft);">Queued Fixes (0)</span>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button type="button" id="ocr-queue-copy-batch" class="btn-card-act is-starred" style="font-size:0.72rem;">Copy Batch Command (0)</button>
          <button type="button" id="ocr-queue-clear" class="btn-card-act" style="font-size:0.72rem;">Clear</button>
        </div>
      </div>
      <div id="ocr-queue-list" style="display:flex;flex-direction:column;gap:4px;"></div>
    </div>
  </div>
  <div id="page-notes-panel" class="ocr-fix-panel">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
      <span style="font-family:'JetBrains Mono',monospace;font-size:0.72rem;color:var(--gold-soft);">Margin Notes for <strong id="page-notes-label">this page</strong></span>
      <span id="page-notes-status" style="font-family:'JetBrains Mono',monospace;font-size:0.7rem;color:#81c995;"></span>
      <button type="button" id="page-notes-close" class="btn-card-act" aria-label="Close Margin Notes">&times; Close</button>
    </div>
    <div id="page-notes-threads-row" style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
      <select id="page-notes-thread-select" aria-label="Add page to Commonplace Thread" style="background:#0b0e16;border:1px solid rgba(212,175,55,0.35);border-radius:7px;color:#f3d98b;padding:4px 8px;font-size:0.74rem;max-width:230px;">
        <option value="">+ Add to Thread...</option>
        <option value="__new__">+ New Thread...</option>
      </select>
      <div id="page-notes-thread-badges" style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;"></div>
    </div>
    <textarea id="page-notes-textarea" rows="3" placeholder="Jot transcription notes, date estimates, symbols, or cross-references for this page..."></textarea>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
      <button type="button" id="page-notes-search-all" class="btn-card-act is-starred">Open All Notes</button>
      <button type="button" id="page-notes-export-md" class="btn-card-act">Export (.md)</button>
      <button type="button" id="page-notes-export-json" class="btn-card-act">Export (.json)</button>
      <button type="button" id="page-notes-clear" class="btn-card-act">Clear Page Note</button>
      <span id="page-notes-count" style="font-family:'JetBrains Mono',monospace;font-size:0.7rem;color:var(--muted);margin-left:auto;"></span>
    </div>
  </div>
    <div id="resonance-panel" class="ocr-fix-panel" style="max-height:46vh;overflow-y:auto;">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
      <span style="font-family:'JetBrains Mono',monospace;font-size:0.72rem;color:var(--gold-soft);"><strong>Cross-Corpus Resonance</strong></span>
      <span id="resonance-status" style="font-family:'JetBrains Mono',monospace;font-size:0.7rem;color:#7ee2ce;"></span>
      <button type="button" id="resonance-open-map-btn" class="btn-card-act" style="padding:3px 9px;font-size:0.74rem;color:#fde68a;border-color:rgba(212,175,55,0.42);">Codex Map ↷</button>
      <button type="button" id="resonance-close" class="btn-card-act" style="padding:3px 9px;font-size:0.74rem;">&times; Close</button>
    </div>
    <div id="resonance-list" style="display:grid;gap:7px;margin-top:6px;"></div>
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
<script src="pages_data.js?v={_pages_data_version_tag()}" defer></script>
<script src="authors_data.js"></script>
<script src="app.js?v={_app_js_version_tag()}" defer></script>

<div id="twelve-about-modal" aria-hidden="true" onclick="if(event.target===this){{this.style.display='none';this.setAttribute('aria-hidden','true');}}" onkeydown="if(event.key==='Escape'){{this.style.display='none';this.setAttribute('aria-hidden','true');}}" style="display:none;position:fixed;inset:0;z-index:10050;background:rgba(4,5,8,0.78);backdrop-filter:blur(6px);align-items:center;justify-content:center;padding:1rem;overflow-y:auto;">
  <div role="dialog" aria-modal="true" aria-labelledby="twelve-about-title" style="max-width:540px;width:100%;max-height:88vh;max-height:88dvh;overflow-y:auto;-webkit-overflow-scrolling:touch;background:#12151e;border:1px solid rgba(212,175,55,0.32);border-radius:14px;padding:1.35rem 1.4rem;box-shadow:0 24px 64px rgba(0,0,0,0.65);color:#eceef4;font-family:'Inter',-apple-system,sans-serif;line-height:1.6;">
    <div style="position:sticky;top:-1.35rem;z-index:2;display:flex;align-items:flex-start;justify-content:space-between;gap:1rem;margin:-1.35rem -1.4rem 0.85rem;padding:1.1rem 1.4rem 0.75rem;background:#12151e;border-bottom:1px solid rgba(212,175,55,0.2);">
      <div>
        <div style="font-family:'JetBrains Mono',monospace;font-size:0.68rem;letter-spacing:0.14em;text-transform:uppercase;color:#d4af37;">About &amp; Colophon</div>
        <h2 id="twelve-about-title" style="margin:0.2rem 0 0;font-family:'Cormorant Garamond',Georgia,serif;font-size:1.65rem;font-weight:600;color:#f3d98b;letter-spacing:0.02em;">Twelve &mdash; Book of Remembrance</h2>
      </div>
      <button type="button" id="twelve-about-close" class="btn-card-act" onclick="var m=document.getElementById('twelve-about-modal');if(m){{m.style.display='none';m.setAttribute('aria-hidden','true');}}" style="flex-shrink:0;">&times; Close</button>
    </div>
    <p style="margin:0 0 0.75rem;font-size:0.9rem;color:#d8dce8;">
      <em>Twelve</em> is an ongoing handwritten codex and searchable digital archive begun in 2021, spanning <strong>Volumes I &ndash; III</strong> and continuing.
    </p>
    <div id="twelve-about-version" style="margin:0 0 0.85rem;padding:0.45rem 0.7rem;border-radius:8px;background:rgba(212,175,55,0.08);border:1px solid rgba(212,175,55,0.22);font-family:'JetBrains Mono',monospace;font-size:0.74rem;color:#e7cf86;">
      {_build_version_info()[1]}
    </div>
    <p style="margin:0 0 0.75rem;font-size:0.86rem;color:#a8b0c4;">
      Each entry pairs the original handwritten manuscript scan alongside an aligned OCR transcription, enabling full-text search, direct page permalinks (<code>?p=</code>), split-screen reading, and integrated scripture and dictionary lookup.
    </p>
    <p style="margin:0 0 0.75rem;font-size:0.83rem;color:#a8b0c4;background:rgba(212,175,55,0.06);border-left:2px solid rgba(212,175,55,0.45);padding:0.55rem 0.75rem;border-radius:0 6px 6px 0;">
      <strong style="color:#f3d98b;">Reading Order Note:</strong> <em>Twelve</em> is structured inversely&mdash;its conclusion stands at the beginning (in the Enigram Prologue and opening leaves), and the pages that follow document the journey, questions, and fragments that converged into that opening.
    </p>
    <p style="margin:0 0 0.75rem;font-size:0.83rem;color:#a8b0c4;background:rgba(212,175,55,0.06);border-left:2px solid rgba(212,175,55,0.45);padding:0.55rem 0.75rem;border-radius:0 6px 6px 0;">
      <strong style="color:#f3d98b;">Structure &amp; Volumes Note:</strong> <em>Twelve</em> is a single continuous manuscript rather than a multi-book series. The division into volumes and smaller downloadable parts is purely logistical&mdash;done to keep PDF file sizes manageable for browser rendering, cloud delivery, and offline reading.
    </p>
    <p style="margin:0 0 0.75rem;font-size:0.83rem;color:#a8b0c4;background:rgba(212,175,55,0.06);border-left:2px solid rgba(212,175,55,0.45);padding:0.55rem 0.75rem;border-radius:0 6px 6px 0;">
      <strong style="color:#f3d98b;">Source &amp; Transcription Note:</strong> The handwritten manuscript scans are the primary source of record. The accompanying OCR text is an ongoing work in progress—where transcription errors occur, or where hand-drawn diagrams, sketches, and visual figures appear, please defer to the handwritten page image.
    </p>
    <p style="margin:0 0 0.75rem;font-size:0.8rem;color:#9aa3b8;">
      <strong style="color:#d8dce8;">Reference &amp; Scripture Texts:</strong> Offline Bible passages use the Authorized King James Version (KJV); offline Qur&rsquo;an passages use the <em>Sahih International</em> English translation; online dictionary lookups draw on <a href="https://en.wiktionary.org/" target="_blank" rel="noopener" style="color:#e7cf86;">Wiktionary</a> (CC BY-SA 4.0) via the Free Dictionary API.
    </p>
    <p style="margin:0 0 0.75rem;font-size:0.8rem;color:#9aa3b8;">
      <strong style="color:#d8dce8;">Quotations &amp; Third-Party Works:</strong> Short excerpts from authors, philosophers, scriptures, and other works appear throughout this manuscript for personal reflection, study, and commentary, with attribution noted where known. All quoted material remains the copyright of its respective authors or rights holders unless in the public domain.
    </p>
    <p style="margin:0;font-size:0.8rem;color:#9aa3b8;">
      <strong style="color:#d8dce8;">Contact &amp; Updates:</strong> Follow or send a message on Instagram at <a href="https://www.instagram.com/swagbendr/" target="_blank" rel="noopener" style="color:#e7cf86;text-decoration:none;border-bottom:1px solid rgba(231,207,134,0.4);">@swagbendr</a>, or email <a href="mailto:omar@twelvearchive.org" style="color:#e7cf86;text-decoration:none;border-bottom:1px solid rgba(231,207,134,0.4);">omar@twelvearchive.org</a>.
    </p>
    <div style="margin-top:0.85rem;padding-top:0.75rem;border-top:1px solid rgba(255,255,255,0.08);display:flex;justify-content:space-between;align-items:center;gap:0.75rem;font-size:0.78rem;color:#8e96aa;">
      <span>Scribe / OCR Workbench Tools</span>
      <button type="button" id="twelve-scribe-toggle-btn" class="btn-card-act" onclick="if(window.toggleTwelveScribeMode)window.toggleTwelveScribeMode();" style="font-size:0.74rem;padding:4px 10px;">Off (Reader View)</button>
    </div>
    <div style="margin-top:1.1rem;padding-top:0.85rem;border-top:1px solid rgba(255,255,255,0.08);display:flex;justify-content:flex-end;">
      <button type="button" class="btn-card-act" onclick="var m=document.getElementById('twelve-about-modal');if(m){{m.style.display='none';m.setAttribute('aria-hidden','true');}}" style="padding:7px 16px;font-size:0.82rem;">Close</button>
    </div>
    <div style="margin-top:1rem;padding-top:0.85rem;border-top:1px solid rgba(255,255,255,0.08);display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.5rem;font-size:0.78rem;color:#8e96aa;">
      <span>&copy; 2021&ndash;2026 Omar A. Cooley. All rights reserved.</span>
      <span style="font-family:'JetBrains Mono',monospace;font-size:0.72rem;color:#d4af37;">Digital Codex Edition</span>
    </div>
  </div>
</div>

<script>
document.addEventListener("keydown", function(e) {{
  if (e.key === "Escape") {{
    var m = document.getElementById("twelve-about-modal");
    if (m && m.style.display !== "none") {{
      e.preventDefault();
      e.stopPropagation();
      m.style.display = "none";
      m.setAttribute("aria-hidden", "true");
    }}
  }}
}}, true);
</script>
</body>
</html>"""
    target_path = out_path or HTML_PATH
    out_dir = os.path.dirname(target_path) or "."
    os.makedirs(out_dir, exist_ok=True)
    if write_data:
        with open(os.path.join(out_dir, "pages_data.js"), "w", encoding="utf-8") as df:
            df.write(f"const PAGES = {json.dumps(records)};\n")
        # Re-render HTML tag if pages_data.js was just regenerated so its ?v= hash matches
        html = html.replace('src="pages_data.js?v=1"', f'src="pages_data.js?v={_pages_data_version_tag()}"')
    with open(target_path, "w", encoding="utf-8") as f:
        f.write(html)
    app_src = os.path.join(os.path.dirname(os.path.abspath(__file__)), "app.js")
    app_dst = os.path.join(os.path.abspath(out_dir), "app.js")
    if os.path.exists(app_src) and app_dst != app_src:
        shutil.copy2(app_src, app_dst)
    tag = _app_js_version_tag()
    pdata_tag = _pages_data_version_tag()
    cache_tag = f"{tag}-{pdata_tag[:4]}"
    for sw_candidate in {
        os.path.join(os.path.dirname(os.path.abspath(__file__)), "sw.js"),
        os.path.join(os.path.abspath(out_dir), "sw.js"),
    }:
        if os.path.exists(sw_candidate):
            sw_txt = open(sw_candidate, "r", encoding="utf-8").read()
            sw_updated = re.sub(r'const CACHE_NAME = "[^"]+";', f'const CACHE_NAME = "twelve-codex-{cache_tag}";', sw_txt)
            sw_updated = re.sub(r'"\./app\.js(?:\?v=[^"]*)?"', f'"./app.js?v={tag}"', sw_updated)
            sw_updated = re.sub(r'"\./pages_data\.js(?:\?v=[^"]*)?"', f'"./pages_data.js?v={pdata_tag}"', sw_updated)
            if sw_updated != sw_txt:
                with open(sw_candidate, "w", encoding="utf-8") as swf:
                    swf.write(sw_updated)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=0, help="Max new pages to OCR in this run (0 = all)")
    ap.add_argument("--scale", type=float, default=2.8, help="Render scale (2.8 ~= 200 DPI)")
    ap.add_argument("--reclean", action="store_true", help="Re-apply ocr_fixes.json to all cached pages without re-OCRing")
    ap.add_argument("--base-url", default="", help="Optional public base URL for PDF links")
    ap.add_argument("--out", default="", help="Optional custom output path for generated HTML")
    ap.add_argument("--ui-only", action="store_true", help="Rebuild HTML/JS shell only without rewriting pages_data.js or recomputing TF-IDF")
    ap.add_argument("--patch-pages", nargs="+", type=int, default=[], help="Fast surgical update of specific global page(s) in DB and pages_data.js")
    args = ap.parse_args()

    os.makedirs(LOCAL_CACHE_DIR, exist_ok=True)
    if not os.path.exists(WORK_DB_PATH) and os.path.exists(FINAL_DB_PATH):
        shutil.copy2(FINAL_DB_PATH, WORK_DB_PATH)

    conn = sqlite3.connect(WORK_DB_PATH)
    init_db(conn)
    custom_words, rules = load_fixes()

    if args.patch_pages:
        vlm_overrides = {}
        if os.path.exists(VLM_OVERRIDES_PATH):
            try:
                vlm_overrides = json.loads(open(VLM_OVERRIDES_PATH, "r", encoding="utf-8").read())
            except Exception:
                vlm_overrides = {}
        patched = {}
        for gp in args.patch_pages:
            row = conn.execute("SELECT raw_ocr_text FROM pages WHERE global_page = ?", (gp,)).fetchone()
            if not row:
                continue
            raw = row[0] or ""
            cleaned = normalize_vlm_symbols(str(vlm_overrides[str(gp)]).strip()) if str(gp) in vlm_overrides and str(vlm_overrides[str(gp)]).strip() else clean_text(raw, rules)
            conn.execute("UPDATE pages SET ocr_text = ? WHERE global_page = ?", (cleaned, gp))
            conn.execute("DELETE FROM pages_fts WHERE global_page = ?", (gp,))
            conn.execute("INSERT INTO pages_fts (global_page, ocr_text) VALUES (?, ?)", (gp, cleaned))
            patched[int(gp)] = cleaned
        conn.commit()

        for pd_rel in ("pages_data.js", os.path.join("docs", "pages_data.js")):
            pd_path = os.path.join(ROOT, pd_rel)
            if os.path.exists(pd_path):
                pd_raw = open(pd_path, "r", encoding="utf-8").read()
                m = re.search(r"^(const PAGES = )(\[.*\])(;\s*)$", pd_raw, re.S)
                if m:
                    records = json.loads(m.group(2))
                    for rec in records:
                        g_id = int(rec.get("g", 0))
                        if g_id in patched:
                            rec["x"] = patched[g_id]
                    with open(pd_path, "w", encoding="utf-8") as df:
                        df.write(f"{m.group(1)}{json.dumps(records)}{m.group(3)}")

        fixes_bytes = open(FIXES_PATH, "rb").read() if os.path.exists(FIXES_PATH) else b""
        vlm_bytes = open(VLM_OVERRIDES_PATH, "rb").read() if os.path.exists(VLM_OVERRIDES_PATH) else b""
        db_sig = conn.execute("SELECT COUNT(*), COALESCE(MAX(updated_at), 0) FROM pages").fetchone()
        state_hash = hashlib.sha256(fixes_bytes + b"|" + vlm_bytes + f"|{db_sig[0]}|{db_sig[1]}".encode()).hexdigest()
        with open(os.path.join(LOCAL_CACHE_DIR, "reclean_state.sha256"), "w") as sf:
            sf.write(state_hash)

        shutil.copy2(WORK_DB_PATH, FINAL_DB_PATH)
        conn.close()
        print(f"Patched {len(patched)} page(s) in DB & pages_data.js in <0.5s.")
        return

    if args.ui_only:
        export_search_html(conn, base_url=args.base_url, out_path=args.out or None, write_data=False)
        conn.close()
        target_label = args.out or "search.html"
        print(f"Updated UI shell ({target_label} + app.js) in sub-second mode.")
        return

    if args.reclean:
        fixes_bytes = open(FIXES_PATH, "rb").read() if os.path.exists(FIXES_PATH) else b""
        vlm_bytes = open(VLM_OVERRIDES_PATH, "rb").read() if os.path.exists(VLM_OVERRIDES_PATH) else b""
        db_sig = conn.execute("SELECT COUNT(*), COALESCE(MAX(updated_at), 0) FROM pages").fetchone()
        state_hash = hashlib.sha256(fixes_bytes + b"|" + vlm_bytes + f"|{db_sig[0]}|{db_sig[1]}".encode()).hexdigest()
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
        print(f"Re-cleaned {n:,} cached pages with ocr_fixes.json and updated index.html + pages_data.js.")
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
    conn.execute("UPDATE pages SET grand_total = ? WHERE grand_total != ?", (grand_total, grand_total))
    conn.commit()
    export_search_html(conn, base_url=args.base_url, out_path=args.out or None)
    total_indexed = conn.execute("SELECT COUNT(*) FROM pages").fetchone()[0]
    conn.close()
    shutil.copy2(WORK_DB_PATH, FINAL_DB_PATH)
    print(f"\nDone: {processed} newly OCR'd, {skipped} skipped from cache. Total indexed in DB & index.html: {total_indexed:,} pages.")

if __name__ == "__main__":
    main()
