#!/usr/bin/env python3
"""Apply a base64-encoded JSON batch of OCR fixes to data/ocr_fixes.json and data/changelog.json."""
import base64
import json
import os
import re
import sqlite3
import sys
from datetime import datetime
from pathlib import Path


def main() -> int:
    if len(sys.argv) < 2:
        print("Usage: fix_ocr_batch.py '<base64-json-pairs>'", file=sys.stderr)
        return 1

    raw_b64 = sys.argv[1]
    pairs = json.loads(base64.b64decode(raw_b64).decode("utf-8"))
    root = Path(os.environ.get("TWELVE_DIR") or Path(__file__).resolve().parent.parent)
    fixes_path = root / "data" / "ocr_fixes.json"
    cl_path = root / "data" / "changelog.json"
    db_path = Path.home() / ".cache" / "twelve" / "twelve_search.db"

    data = json.loads(fixes_path.read_text(encoding="utf-8"))
    data.setdefault("custom_words", [])
    data.setdefault("replacements", [])

    existing = {pair[0]: i for i, pair in enumerate(data["replacements"])}
    added, updated = 0, 0
    compiled = []
    for entry in pairs:
        bad, good = entry[0], entry[1]
        parts = [re.escape(tok) for tok in bad.strip().split()]
        pat = r"\s+".join(parts)
        compiled.append((bad, good, re.compile(pat)))
        if pat in existing:
            data["replacements"][existing[pat]] = [pat, good]
            updated += 1
        else:
            existing[pat] = len(data["replacements"])
            data["replacements"].append([pat, good])
            added += 1

    fixes_path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    rule_pages = {i: [] for i in range(len(compiled))}
    if db_path.exists():
        con = sqlite3.connect(str(db_path))
        cols = [r[1] for r in con.execute("PRAGMA table_info(pages)").fetchall()]
        g_col = next((c for c in ("global_page", "g", "id") if c in cols), cols[0])
        v_col = next((c for c in ("volume", "vol") if c in cols), None)
        p_col = next((c for c in ("page_num", "page", "vol_page", "local_page") if c in cols), g_col)
        t_col = next((c for c in ("text", "clean_text", "raw_text", "content") if c in cols), None)
        if t_col:
            sel = f"SELECT {g_col}, {v_col or 'NULL'}, {p_col}, {t_col} FROM pages ORDER BY {g_col}"
            for g, vol, pnum, txt in con.execute(sel):
                if not txt:
                    continue
                for i, (_, _, rx) in enumerate(compiled):
                    if len(rule_pages[i]) < 8 and rx.search(txt):
                        label = f"Vol {vol} p.{pnum}" if vol else f"Page {pnum}"
                        rule_pages[i].append({"label": label, "g": int(g)})
        con.close()

    cl_data = json.loads(cl_path.read_text(encoding="utf-8")) if cl_path.exists() else {"entries": []}
    today = datetime.now().strftime("%Y-%m-%d")
    now_time = datetime.now().strftime("%-I:%M %p")
    stamp = datetime.now().strftime("%Y%m%d%H%M%S")
    for i, (bad, good, _) in reversed(list(enumerate(compiled))):
        cl_data.setdefault("entries", []).insert(0, {
            "id": f"{stamp}-{i}",
            "date": today,
            "time": now_time,
            "category": "OCR Fix",
            "summary": f"Fixed OCR: {bad} → {good}",
            "pages": rule_pages[i],
        })
    cl_path.write_text(json.dumps(cl_data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Batch applied to ocr_fixes.json & changelog.json: {added} added, {updated} updated (total rules: {len(data['replacements'])}).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
