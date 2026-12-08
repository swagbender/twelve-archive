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
<title>Twelve — Book of Remembrance Search ({len(records):,} pages indexed)</title>
<style>
  body {{ font-family: -apple-system, BlinkMacSystemFont, sans-serif; max-width: 960px; margin: 2rem auto; padding: 0 1rem; background: #111; color: #eee; }}
  .bar {{ display: flex; gap: 0.75rem; align-items: center; }}
  input[type="search"] {{ flex: 1; font-size: 1.1rem; padding: 0.75rem; border-radius: 8px; border: 1px solid #444; background: #1e1e1e; color: #fff; box-sizing: border-box; }}
  label {{ font-size: 0.9rem; color: #ccc; white-space: nowrap; cursor: pointer; user-select: none; }}
  .meta {{ color: #9aa0a6; font-size: 0.85rem; margin: 0.5rem 0 1rem; }}
  .card {{ background: #1a1a1a; border: 1px solid #2e2e2e; border-radius: 8px; padding: 0.9rem 1.1rem; margin-bottom: 0.8rem; }}
  .hdr {{ font-weight: 600; color: #8ab4f8; margin-bottom: 0.35rem; }}
  .sub {{ font-size: 0.82rem; color: #9aa0a6; margin-bottom: 0.5rem; }}
  pre {{ white-space: pre-wrap; font-family: inherit; margin: 0; line-height: 1.45; }}
  mark {{ background: #fbbc04; color: #000; padding: 0 2px; border-radius: 2px; }}
</style>
</head>
<body data-base-url="{prefix}">
<h2>Twelve — Book of Remembrance Full-Text Search</h2>
<div class="bar">
  <input id="q" type="search" placeholder="Search handwritten notes, dates (e.g. 5/2/21), names, or phrases..." autofocus>
    <div id="filters" style="display:flex;flex-wrap:wrap;gap:10px;margin-top:10px;align-items:center;font-size:13px;">
      <label>Volume:
        <select id="volFilter" style="padding:5px 8px;border-radius:6px;border:1px solid #cbd5e1;background:#fff;">
          <option value="">All Volumes</option>
          <option value="I">Volume I</option>
          <option value="II">Volume II</option>
          <option value="III">Volume III</option>
        </select>
      </label>
      <label>From:
        <input type="date" id="dateFrom" style="padding:4px 8px;border-radius:6px;border:1px solid #cbd5e1;" />
      </label>
      <label>To:
        <input type="date" id="dateTo" style="padding:4px 8px;border-radius:6px;border:1px solid #cbd5e1;" />
      </label>
      <button type="button" id="clearFilters" style="padding:5px 10px;border-radius:6px;border:1px solid #cbd5e1;background:#f8fafc;cursor:pointer;">Reset Filters</button>
    </div>
  <label><input id="fuzzy" type="checkbox" checked> Fuzzy OCR match</label>
</div>
<div class="meta" id="stats">Indexed {len(records):,} pages. Type at least 2 characters to search.</div>

  <details id="browse-drawer" style="margin:14px 0 18px;background:#161b22;border:1px solid #30363d;border-radius:8px;padding:10px 14px;">
    <summary style="cursor:pointer;color:#8ab4f8;font-weight:600;user-select:none;">Browse Volumes &amp; Split Parts (3 Volumes &bull; 36 Parts)</summary>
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
  const lines = (text || "").split(/\\r?\\n/);
  if (lines.length <= 6) return {{ compact: text, truncated: false }};
  let hitIdx = 0;
  if (terms && terms.length) {{
    const lowerTerms = terms.map(t => t.toLowerCase());
    const found = lines.findIndex(ln => lowerTerms.some(t => ln.toLowerCase().includes(t)));
    if (found >= 0) hitIdx = found;
  }}
  const start = Math.max(0, hitIdx - 2);
  const end = Math.min(lines.length, start + 5);
  return {{ compact: lines.slice(start, end).join("\\n"), truncated: true }};
}}

window.toggleFullText = function(btn) {{
  const card = btn.closest(".card, .result, article, div");
  const pre = card && card.querySelector("[data-full]");
  if (!pre) return;
  const expanded = btn.dataset.expanded === "1";
  pre.innerHTML = expanded ? pre.dataset.compact : pre.dataset.full;
  btn.dataset.expanded = expanded ? "0" : "1";
  btn.textContent = expanded ? "Show full page text" : "Collapse text";
}};

const PAGES = {json.dumps(records)};
const qEl = document.getElementById('q');
const fuzzyEl = document.getElementById('fuzzy');
const resEl = document.getElementById('results');
const statsEl = document.getElementById('stats');
function esc(s) {{ return s.replace(/[&<>]/g, c => ({{'&':'&amp;','<':'&lt;','>':'&gt;'}}[c])); }}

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

function runSearch() {{
  const term = qEl.value.trim();
  if (term.length < 2) {{ resEl.innerHTML = ''; statsEl.textContent = `Indexed ${{PAGES.length.toLocaleString()}} pages.`; return; }}
  const exactRe = new RegExp('(' + term.replace(/[.*+?^${{}}()|[\\]\\\\]/g, '\\\\$&') + ')', 'gi');
  const tokens = term.toLowerCase().split(/\\s+/).filter(t => t.length >= 4);
  const useFuzzy = fuzzyEl.checked && tokens.length > 0;

  const hits = [];
  const _vf = document.getElementById("volFilter")?.value || "";
  const _df = document.getElementById("dateFrom")?.value || "";
  const _dt = document.getElementById("dateTo")?.value || "";
  for (const p of PAGES) {{
    if (!matchesFilters(p, _vf, _df, _dt)) continue;
    if (exactRe.test(p.x)) {{
      exactRe.lastIndex = 0;
      hits.push({{ p, re: exactRe }});
      continue;
    }}
    if (useFuzzy) {{
      const words = p.x.toLowerCase().match(/[a-z0-9']{{3,}}/g) || [];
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
        const alt = Array.from(matchedWords).map(w => w.replace(/[.*+?^${{}}()|[\\]\\\\]/g, '\\\\$&')).join('|');
        hits.push({{ p, re: new RegExp('\\\\b(' + alt + ')\\\\b', 'gi') }});
      }}
    }}
  }}

  statsEl.textContent = `${{hits.length.toLocaleString()}} matching page(s) out of ${{PAGES.length.toLocaleString()}} indexed.`;
  resEl.innerHTML = hits.slice(0, 100).map(({{ p, re }}) => `
    <div class="card">
      <div class="hdr">Page ${{p.g.toLocaleString()}} of ${{p.t.toLocaleString()}} — Volume ${{p.v}} (Vol. p. ${{p.l}})</div>
      <div class="sub">${{esc(p.d)}} &bull; <a style="color:#8ab4f8" href="{prefix}${{encodeURI(p.f.replace("web_ready/numbered_pdfs/", "web_ready/searchable_pdfs/"))}}#page=${{p.sp}}" target="_blank">Split Part (p. ${{p.sp}})</a>${{p.vf ? ` &bull; <a style="color:#81c995" href="{prefix}${{encodeURI(p.vf)}}#page=${{p.l}}" target="_blank">Full Vol ${{p.v}} (p. ${{p.l}})</a>` : ""}}</div>
      <pre>${{esc(p.x).replace(re, '<mark>$1</mark>')}}</pre>
    </div>
  `).join('');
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
