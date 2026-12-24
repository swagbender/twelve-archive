#!/usr/bin/env python3
import json
import pathlib
import sqlite3
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import ocr_index

lookup = ocr_index.build_split_lookup()

con = sqlite3.connect(ROOT / "twelve_search.db")
cur = con.cursor()
total_db = cur.execute("SELECT COUNT(*) FROM pages").fetchone()[0]
db_updated = 0
for g, vol, lp, cur_sf, cur_dr, cur_gt in cur.execute(
    "SELECT global_page, volume, local_page, split_file, date_range, grand_total FROM pages"
).fetchall():
    sf, dr, _ = lookup.get((vol, lp), ("", "", 1))
    if not sf:
        raise RuntimeError(f"Missing searchable_pdfs split for Vol {vol} p.{lp} (global {g})")
    if cur_sf != sf or cur_dr != dr or cur_gt != total_db:
        cur.execute(
            "UPDATE pages SET split_file = ?, date_range = ?, grand_total = ? WHERE global_page = ?",
            (sf, dr, total_db, g),
        )
        db_updated += 1
con.commit()
con.close()
print(f"sync_split_meta: DB rows updated = {db_updated} (total = {total_db})")

for rel in ("pages_data.js", "docs/pages_data.js"):
    p = ROOT / rel
    if not p.exists():
        continue
    raw = p.read_text(encoding="utf-8")
    start, end = raw.find("["), raw.rfind("]")
    data = json.loads(raw[start:end + 1])
    total = len(data)
    js_updated = 0
    for row in data:
        sf, dr, _ = lookup.get((row["v"], row["l"]), ("", "", 1))
        if not sf:
            raise RuntimeError(f"{rel}: missing searchable_pdfs split for Vol {row['v']} p.{row['l']} (global {row['g']})")
        if row.get("f") != sf or row.get("d") != dr or row.get("t") != total:
            row["f"] = sf
            row["d"] = dr
            row["t"] = total
            js_updated += 1
    if js_updated:
        p.write_text(raw[:start] + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + raw[end + 1:], encoding="utf-8")
    print(f"sync_split_meta: {rel} rows updated = {js_updated}")
