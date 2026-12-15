#!/usr/bin/env python3
import json, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MANIFEST_PATH = os.path.join(ROOT, "manifest.json")
INDEX_PATH = os.path.join(ROOT, "INDEX.md")

def main():
    with open(MANIFEST_PATH, "r", encoding="utf-8") as f:
        data = json.load(f)

    grand_total = data["grand_total_pages"]
    num_vols = data["tiers"]["numbered_originals"]["files"]
    splits = data["tiers"]["web_ready/numbered_pdfs"]["files"]

    lines = [
        "# Twelve — Book of Remembrance: Master Archive Index",
        "",
        f"- **Generated:** {data['generated_at']}",
        f"- **Grand Total:** {grand_total:,} pages across {len(num_vols)} volumes and {len(splits)} split parts",
        "",
        "## Monolithic Volumes (`numbered_originals/`)",
        "",
        "| Volume | File | Date Span | Global Pages | Count | Size |",
        "| :--- | :--- | :--- | :--- | ---: | ---: |",
    ]

    for v in num_vols:
        fn = os.path.basename(v["path"])
        date_span = fn.split("(")[1].rstrip(").pdf") if "(" in fn else "—"
        mb = v["bytes"] / (1024 * 1024)
        lines.append(
            f"| Volume {v['volume']} | `{fn}` | {date_span} | {v['global_start']:,}–{v['global_end']:,} | {v['pages']:,} | {mb:.1f} MB |"
        )

    lines.extend([
        "",
        "## Split Parts Breakdown (`web_ready/numbered_pdfs/`)",
        "",
        "| # | Volume | Date Span | Local Pages | Global Pages | Count | Size | File |",
        "| ---: | :--- | :--- | :--- | :--- | ---: | ---: | :--- |",
    ])

    for idx, s in enumerate(splits, 1):
        mb = s["bytes"] / (1024 * 1024)
        lines.append(
            f"| {idx:02d} | Vol {s.get('volume', '—')} | {s.get('date_range', '—')} | "
            f"{s.get('local_start', 0):,}–{s.get('local_end', 0):,} | "
            f"**{s.get('global_start', 0):,}–{s.get('global_end', 0):,}** | "
            f"{s['pages']:,} | {mb:.1f} MB | `{s['path']}` |"
        )

    with open(INDEX_PATH, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")

    print(f"Generated {INDEX_PATH} ({len(splits)} split parts indexed across {grand_total:,} global pages).")

if __name__ == "__main__":
    main()
