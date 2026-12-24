#!/usr/bin/env python3
import json
import pathlib
import sqlite3
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
errors = []

# 1. Check pages_data.js and docs/pages_data.js
total = 0
for rel in ("pages_data.js", "docs/pages_data.js"):
    p = ROOT / rel
    if not p.exists():
        errors.append(f"Missing {rel}")
        continue
    raw = p.read_text(encoding="utf-8")
    data = json.loads(raw[raw.find("["):raw.rfind("]") + 1])
    total = len(data)

    blank_f = [r["g"] for r in data if not r.get("f")]
    bad_dir = [r["g"] for r in data if r.get("f") and "searchable_pdfs/" not in r["f"]]
    missing_pdf = [r["g"] for r in data if r.get("f") and not (ROOT / r["f"]).exists()]
    stale_t = [r["g"] for r in data if r.get("t") != total]
    blank_d = [r["g"] for r in data if not r.get("d")]

    if blank_f:
        errors.append(f"{rel}: {len(blank_f)} blank 'f' entries (first: {blank_f[:5]})")
    if bad_dir:
        errors.append(f"{rel}: {len(bad_dir)} non-searchable_pdfs paths (first: {bad_dir[:5]})")
    if missing_pdf:
        errors.append(f"{rel}: {len(missing_pdf)} missing PDF files on disk (first: {missing_pdf[:5]})")
    if stale_t:
        errors.append(f"{rel}: {len(stale_t)} stale 't' values != {total} (first: {stale_t[:5]})")
    if blank_d:
        errors.append(f"{rel}: {len(blank_d)} blank 'd' date ranges (first: {blank_d[:5]})")

# 2. Check twelve_search.db
db = ROOT / "twelve_search.db"
if db.exists():
    con = sqlite3.connect(db)
    total_db = con.execute("SELECT COUNT(*) FROM pages").fetchone()[0]
    stale_db = con.execute("SELECT COUNT(*) FROM pages WHERE grand_total != ?", (total_db,)).fetchone()[0]
    blank_db = con.execute("SELECT COUNT(*) FROM pages WHERE split_file IS NULL OR split_file = ''").fetchone()[0]
    con.close()
    if stale_db:
        errors.append(f"twelve_search.db: {stale_db} rows have grand_total != {total_db}")
    if blank_db:
        errors.append(f"twelve_search.db: {blank_db} rows have blank split_file")

# 3. Check src/00_page_meta.js covers the last page
meta_p = ROOT / "src/00_page_meta.js"
if meta_p.exists() and total:
    raw = meta_p.read_text(encoding="utf-8")
    meta = json.loads(raw[raw.find("{"):raw.rfind("}") + 1])
    if str(total) not in meta:
        errors.append(f"src/00_page_meta.js: missing entry for final page {total}")

if errors:
    print("VERIFY FAILED:")
    for e in errors:
        print(f"  - {e}")
    sys.exit(1)

print(f"VERIFY OK: {total} pages, 0 blank paths, 0 missing PDFs, 0 stale totals, 0 blank dates.")
