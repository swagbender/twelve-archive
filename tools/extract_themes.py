#!/usr/bin/env python3
"""Scan VLM-cleaned Twelve Archive pages for thematic concepts and recurring motifs."""
import json
import re
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KNOWN_PATH = ROOT / "data" / "known_themes.json"
SRC_JS_PATH = ROOT / "src/00_themes_data.js"
CANDIDATES_PATH = ROOT / "data" / "theme_candidates.json"

CASE_SENSITIVE_TERMS = {"The One", "Grace", "Shadow", "Virtue", "Duty"}

STOP_WORDS = {
    "the", "and", "that", "have", "for", "not", "with", "you", "this", "but", "his",
    "from", "they", "say", "her", "she", "will", "one", "all", "would", "there",
    "their", "what", "out", "about", "who", "get", "which", "when", "make", "can",
    "like", "time", "just", "him", "know", "take", "into", "year", "your", "some",
    "could", "them", "see", "other", "than", "then", "now", "look", "only", "come",
    "its", "over", "think", "also", "back", "after", "use", "two", "how", "our",
    "work", "first", "well", "way", "even", "new", "want", "because", "any", "these",
    "give", "day", "most", "being", "through", "where", "much", "before", "right",
    "too", "means", "old", "same", "tell", "does", "set", "three", "must", "part",
    "such", "here", "why", "things", "page", "volume", "chapter", "book", "god", "lord"
}

def load_pages():
    pdata = ROOT / "pages_data.js"
    raw = pdata.read_text(encoding="utf-8")
    idx = raw.find("[")
    if idx < 0:
        raise ValueError("Could not parse pages_data.js")
    return json.loads(raw[idx:].rstrip(" ;\n"))

def main():
    known = json.loads(KNOWN_PATH.read_text(encoding="utf-8"))
    pages = load_pages()

    compiled = {}
    indexed_terms = set()
    for theme, meta in known.items():
        terms = meta.get("terms") or [theme]
        pats = []
        for t in terms:
            indexed_terms.add(t.lower())
            flags = 0 if t in CASE_SENSITIVE_TERMS else re.IGNORECASE
            pats.append(re.compile(r"\b" + re.escape(t) + r"\b", flags))
        compiled[theme] = (meta, pats)

    theme_pages = defaultdict(list)
    page_themes = defaultdict(list)
    word_counts = Counter()
    word_re = re.compile(r"\b[A-Za-z]{6,}\b")

    for p in pages:
        g = p["g"]
        txt = p.get("x") or ""
        if not txt:
            continue

        for theme, (meta, pats) in compiled.items():
            matched_term = None
            for pat in pats:
                m = pat.search(txt)
                if m:
                    matched_term = m.group(0)
                    break
            if matched_term:
                theme_pages[theme].append({
                    "g": g,
                    "v": p.get("v", ""),
                    "l": p.get("l", 0),
                    "d": p.get("d", ""),
                    "m": matched_term,
                })
                page_themes[str(g)].append(theme)

        for wm in word_re.finditer(txt):
            w = wm.group(0).lower()
            if w not in STOP_WORDS and w not in indexed_terms:
                word_counts[w] += 1

    themes_list = []
    for theme, (meta, _pats) in compiled.items():
        hits = theme_pages.get(theme, [])
        vol_counts = Counter(h["v"] for h in hits)
        themes_list.append({
            "name": theme,
            "category": meta.get("category", ""),
            "terms": meta.get("terms", [theme]),
            "count": len(hits),
            "vols": {
                "I": vol_counts.get("I", 0),
                "II": vol_counts.get("II", 0),
                "III": vol_counts.get("III", 0),
            },
            "pages": hits,
        })

    themes_list.sort(key=lambda item: (-item["count"], item["name"]))

    payload = {
        "totalPagesScanned": len(pages),
        "themes": themes_list,
        "byPage": dict(page_themes),
    }

    js_blob = "window.THEMES_DATA = " + json.dumps(payload, separators=(",", ":"), ensure_ascii=False) + ";\n"
    SRC_JS_PATH.write_text(js_blob, encoding="utf-8")

    top_cands = [{"term": w, "mentions": cnt} for w, cnt in word_counts.most_common(120)]
    CANDIDATES_PATH.write_text(json.dumps(top_cands, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    active = sum(1 for t in themes_list if t["count"] > 0)
    print(f"Extracted {active}/{len(themes_list)} themes across {len(pages)} pages -> {SRC_JS_PATH} ({SRC_JS_PATH.stat().st_size:,} bytes).")

if __name__ == "__main__":
    main()
