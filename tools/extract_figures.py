#!/usr/bin/env python3
"""Scan VLM-cleaned Twelve Archive pages for mythological, religious, and archetypal figures."""
import json
import os
import re
import sqlite3
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DB_PATH = Path(os.environ.get("TWELVE_DB_PATH", Path.home() / ".cache/twelve/twelve_search.db"))
KNOWN_PATH = ROOT / "data" / "known_figures.json"
SRC_JS_PATH = ROOT / "src/00_figures_data.js"

# Short names that must match exact capitalization so common words don't trigger false positives
CASE_SENSITIVE_ALIASES = {"Ra", "Kore", "Set", "Job"}

# Custom regex overrides to suppress title/common-word false positives
ALIAS_REGEX_OVERRIDES = {
    "Isis": re.compile(r"\bIsis\b(?!\s+Unveiled\b)", re.IGNORECASE),
    "Set": re.compile(r"(?<!\bthe\s)(?<!\ba\s)(?<!\bto\s)(?<!\bis\s)(?<!\bare\s)\bSet\b(?!\s+(?:up|out|in|forth|apart|aside|off|down|upon|about|of|to|on|the|a|an|his|her|their|its|our|my|your)\b)"),
    "Ra": re.compile(r"\bRa\b(?!\s*[:=])"),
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
    for fig, meta in known.items():
        aliases = meta.get("aliases") or [fig]
        pats = []
        for al in aliases:
            if al in ALIAS_REGEX_OVERRIDES:
                pats.append(ALIAS_REGEX_OVERRIDES[al])
            else:
                flags = 0 if al in CASE_SENSITIVE_ALIASES else re.IGNORECASE
                pats.append(re.compile(r"\b" + re.escape(al) + r"\b", flags))
        compiled[fig] = (meta, pats)

    fig_pages = defaultdict(list)
    page_figs = defaultdict(list)

    for p in pages:
        g = p["g"]
        txt = p.get("x") or ""
        if not txt:
            continue

        for fig, (meta, pats) in compiled.items():
            matched_alias = None
            for pat in pats:
                m = pat.search(txt)
                if m:
                    matched_alias = m.group(0)
                    break
            if matched_alias:
                fig_pages[fig].append({
                    "g": g,
                    "v": p.get("v", ""),
                    "l": p.get("l", 0),
                    "d": p.get("d", ""),
                    "m": matched_alias,
                })
                page_figs[str(g)].append(fig)

    figures_list = []
    for fig, (meta, _pats) in compiled.items():
        hits = fig_pages.get(fig, [])
        vol_counts = Counter(h["v"] for h in hits)
        figures_list.append({
            "name": fig,
            "tradition": meta.get("tradition", ""),
            "epithet": meta.get("epithet", ""),
            "bio": meta.get("bio", ""),
            "aliases": meta.get("aliases", [fig]),
            "count": len(hits),
            "vols": {
                "I": vol_counts.get("I", 0),
                "II": vol_counts.get("II", 0),
                "III": vol_counts.get("III", 0),
            },
            "pages": hits,
        })

    figures_list.sort(key=lambda item: (-item["count"], item["name"]))

    payload = {
        "totalPagesScanned": len(pages),
        "figures": figures_list,
        "byPage": dict(page_figs),
    }

    js_blob = "window.FIGURES_DATA = " + json.dumps(payload, separators=(",", ":"), ensure_ascii=False) + ";\n"
    SRC_JS_PATH.write_text(js_blob, encoding="utf-8")

    active = sum(1 for f in figures_list if f["count"] > 0)
    print(f"Extracted {active}/{len(figures_list)} figures & archetypes across {len(pages)} pages -> {SRC_JS_PATH} ({SRC_JS_PATH.stat().st_size:,} bytes).")
    for f in figures_list:
        print(f"  - {f['name']}: {f['count']} pages (I:{f['vols']['I']}, II:{f['vols']['II']}, III:{f['vols']['III']})")

if __name__ == "__main__":
    main()
