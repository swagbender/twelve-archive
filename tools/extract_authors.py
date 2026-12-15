#!/usr/bin/env python3
"""Scan VLM-cleaned Twelve Archive pages for known authors and discover new candidates."""
import json
import os
import re
import sqlite3
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DB_PATH = Path(os.environ.get("TWELVE_DB_PATH", Path.home() / ".cache/twelve/twelve_search.db"))
KNOWN_PATH = ROOT / "data" / "known_authors.json"
CANDIDATES_PATH = ROOT / "data" / "author_candidates.json"
OUT_JS_PATH = ROOT / "authors_data.js"
SRC_JS_PATH = ROOT / "src/00_authors_data.js"
DOCS_JS_PATH = ROOT / "docs/authors_data.js"

# Ambiguous single words that need capitalized context or explicit author names
CASE_SENSITIVE_ALIASES = {"Republic", "Apology", "Meditations", "Discourses", "Locke", "Kant", "Hume", "Jung"}

STOP_BIGRAMS = {
    "The", "God", "Quran", "Qur", "Genesis", "Isaiah", "John", "World", "Matthew",
    "Exodus", "Self", "Mark", "Luke", "This", "Meaning", "Deception", "Jeremiah",
    "Jesus", "One", "You", "Critique", "Man", "Christian", "The Republic", "Christ",
    "And", "Psalms", "For", "Revelation", "That", "Ezekiel", "Not", "Acts", "Courage",
    "All", "There", "When", "Proverbs", "Romans", "Gang", "Only", "They", "Buddha",
    "Wisdom", "Amos", "Zechariah", "Book Of", "Volume I", "Volume II", "Volume III",
    "New York", "Los Angeles", "United States", "Holy Spirit", "Jesus Christ",
    "Lord God", "Old Testament", "New Testament", "San Francisco", "Orange County",
    "Santa Monica", "Huntington Beach", "First Corinthians", "Second Corinthians",
    "Saint Paul", "King James", "God Himself"
}

def load_pages():
    pdata = ROOT / "pages_data.js"
    if pdata.exists():
        raw = pdata.read_text(encoding="utf-8")
        idx = raw.find("[")
        if idx >= 0:
            return json.loads(raw[idx:].rstrip(" ;\n"))
    if DB_PATH.exists():
        conn = sqlite3.connect(str(DB_PATH))
        cols = [r[1] for r in conn.execute("PRAGMA table_info(pages)").fetchall()]
        g_col = next((c for c in ("g", "global_page", "page_id", "id", "rowid") if c in cols), "rowid")
        text_col = next((c for c in ("clean_text", "text", "ocr_text", "raw_text", "x") if c in cols), cols[-1])
        vol_col = next((c for c in ("vol", "volume", "v") if c in cols), "''")
        local_col = next((c for c in ("local_page", "page", "page_num", "l") if c in cols), "0")
        date_col = next((c for c in ("date_str", "date", "d") if c in cols), "''")
        rows = conn.execute(
            f"SELECT {g_col}, {vol_col}, {local_col}, {date_col}, {text_col} FROM pages ORDER BY {g_col} ASC"
        ).fetchall()
        conn.close()
        return [
            {"g": int(r[0]), "v": str(r[1] or ""), "l": int(r[2] or 0), "d": str(r[3] or ""), "x": str(r[4] or "")}
            for r in rows
        ]
    raise FileNotFoundError("Neither pages_data.js nor twelve_search.db was found.")

def main():
    known = json.loads(KNOWN_PATH.read_text(encoding="utf-8"))
    pages = load_pages()

    compiled = {}
    all_known_tokens = set()
    for author, meta in known.items():
        aliases = meta.get("aliases") or [author]
        pats = []
        for al in aliases:
            all_known_tokens.add(al.lower())
            flags = 0 if al in CASE_SENSITIVE_ALIASES else re.IGNORECASE
            pats.append(re.compile(r"\b" + re.escape(al) + r"\b", flags))
        compiled[author] = (meta, pats)

    author_pages = defaultdict(list)
    page_authors = defaultdict(list)
    citation_candidates = Counter()
    cit_re = re.compile(r"(?:[—–]\s*|\bby\s+)([A-Z][a-z]{2,}(?:\s+(?:[A-Z]\.|de|del|della|von|van|al-))?\s+[A-Z][a-z]{2,})")

    for p in pages:
        g = p["g"]
        txt = p.get("x") or ""
        if not txt:
            continue

        for author, (meta, pats) in compiled.items():
            matched_alias = None
            for pat in pats:
                m = pat.search(txt)
                if m:
                    matched_alias = m.group(0)
                    break
            if matched_alias:
                author_pages[author].append({
                    "g": g,
                    "v": p.get("v", ""),
                    "l": p.get("l", 0),
                    "d": p.get("d", ""),
                    "m": matched_alias,
                })
                page_authors[str(g)].append(author)

        for cm in cit_re.finditer(txt):
            cand = cm.group(1).strip()
            if cand not in STOP_BIGRAMS and cand.lower() not in all_known_tokens:
                citation_candidates[cand] += 1

    authors_list = []
    for author, (meta, _pats) in compiled.items():
        hits = author_pages.get(author, [])
        vol_counts = Counter(h["v"] for h in hits)
        authors_list.append({
            "name": author,
            "era": meta.get("era", ""),
            "domain": meta.get("domain", ""),
            "aliases": meta.get("aliases", [author]),
            "count": len(hits),
            "vols": {
                "I": vol_counts.get("I", 0),
                "II": vol_counts.get("II", 0),
                "III": vol_counts.get("III", 0),
            },
            "pages": hits,
        })

    authors_list.sort(key=lambda item: (-item["count"], item["name"]))

    payload = {
        "totalPagesScanned": len(pages),
        "authors": authors_list,
        "byPage": dict(page_authors),
    }

    js_blob = "window.AUTHORS_DATA = " + json.dumps(payload, separators=(",", ":"), ensure_ascii=False) + ";\n"
    OUT_JS_PATH.write_text(js_blob, encoding="utf-8")
    SRC_JS_PATH.write_text(js_blob, encoding="utf-8")
    if DOCS_JS_PATH.parent.exists():
        DOCS_JS_PATH.write_text(js_blob, encoding="utf-8")

    top_cands = [
        {"candidate": name, "mentions": cnt}
        for name, cnt in citation_candidates.most_common(120)
        if cnt >= 2
    ]
    CANDIDATES_PATH.write_text(json.dumps(top_cands, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    matched_authors = sum(1 for a in authors_list if a["count"] > 0)
    print(f"Extracted {matched_authors}/{len(authors_list)} known authors across {len(pages)} pages -> {OUT_JS_PATH.name} ({OUT_JS_PATH.stat().st_size:,} bytes).")
    print(f"Wrote {len(top_cands)} unindexed citation candidates -> {CANDIDATES_PATH.name}.")

if __name__ == "__main__":
    main()
