#!/usr/bin/env python3
"""Append a changelog entry to data/changelog.json with optional page lookups."""

import json
import os
import re
import sqlite3
import sys
from datetime import datetime
from pathlib import Path


def _twelve_dir() -> Path:
    return Path(os.environ.get("TWELVE_DIR") or Path(__file__).resolve().parent.parent)


def main() -> None:
    if len(sys.argv) < 4:
        sys.stderr.write(f"Usage: {sys.argv[0]} <category> <summary> <pattern>\n")
        sys.exit(2)

    cat, summary, pat = sys.argv[1], sys.argv[2], sys.argv[3]
    root = _twelve_dir()
    cl_path = root / "data" / "changelog.json"
    db_path = Path.home() / ".cache" / "twelve" / "twelve_search.db"

    pages = []
    if pat and db_path.exists():
        try:
            rx = re.compile(pat)
            con = sqlite3.connect(str(db_path))
            cols = [r[1] for r in con.execute("PRAGMA table_info(pages)").fetchall()]
            g_col = next((c for c in ("global_page", "g", "id") if c in cols), cols[0])
            v_col = next((c for c in ("volume", "vol") if c in cols), None)
            p_col = next((c for c in ("page_num", "page", "vol_page", "local_page") if c in cols), g_col)
            t_col = next((c for c in ("text", "clean_text", "raw_text", "content") if c in cols), None)
            if t_col:
                sel = f"SELECT {g_col}, {v_col or 'NULL'}, {p_col}, {t_col} FROM pages ORDER BY {g_col}"
                for g, vol, pnum, txt in con.execute(sel):
                    if txt and rx.search(txt):
                        label = f"Vol {vol} p.{pnum}" if vol else f"Page {pnum}"
                        pages.append({"label": label, "g": int(g)})
                        if len(pages) >= 12:
                            break
            con.close()
        except Exception:
            pass

    if pat and not pages:
        pjs = root / "pages_data.js"
        if pjs.exists():
            try:
                rx = re.compile(pat)
                ptxt = pjs.read_text(encoding="utf-8")
                for pg in json.loads(ptxt[ptxt.index("["):ptxt.rindex("]") + 1]):
                    if rx.search(pg.get("text", "")):
                        pages.append({"label": f"Vol {pg.get('vol')} p.{pg.get('page')}", "g": int(pg["g"])})
                        if len(pages) >= 12:
                            break
            except Exception:
                pass

    data = json.loads(cl_path.read_text(encoding="utf-8")) if cl_path.exists() else {"entries": []}
    data.setdefault("entries", []).insert(0, {
        "id": datetime.now().strftime("%Y%m%d%H%M%S-%f"),
        "date": datetime.now().strftime("%Y-%m-%d"),
        "time": datetime.now().strftime("%-I:%M %p"),
        "category": cat,
        "summary": summary,
        "pages": pages,
    })
    cl_path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
