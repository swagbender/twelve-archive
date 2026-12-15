#!/usr/bin/env python3
"""Compile data/changelog.json into src/00_changelog_data.js and CHANGELOG.md."""
import json
import re
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CL_JSON = ROOT / "data" / "changelog.json"
OUT_JS = ROOT / "src" / "00_changelog_data.js"
OUT_MD = ROOT / "CHANGELOG.md"


def _extract_time_from_id(entry_id: str) -> str:
    m = re.match(r"^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})", str(entry_id or ""))
    if not m:
        return ""
    try:
        dt = datetime(int(m[1]), int(m[2]), int(m[3]), int(m[4]), int(m[5]), int(m[6]))
        return dt.strftime("%-I:%M %p")
    except ValueError:
        return ""


def _sort_key(entry: dict) -> tuple:
    d = str(entry.get("date", ""))
    eid = str(entry.get("id", ""))
    m = re.match(r"^(\d{14})", eid)
    if m:
        return (d, m[1], eid)
    t_str = str(entry.get("time", "")).strip()
    if t_str:
        for fmt in ("%I:%M %p", "%H:%M:%S", "%H:%M"):
            try:
                parsed = datetime.strptime(t_str, fmt)
                return (d, parsed.strftime("%H%M%S"), eid)
            except ValueError:
                pass
    return (d, "000000", eid)


def main() -> None:
    if CL_JSON.exists():
        raw = json.loads(CL_JSON.read_text(encoding="utf-8"))
        entries = raw.get("entries", []) if isinstance(raw, dict) else raw
    else:
        entries = []

    for e in entries:
        if not e.get("time"):
            inferred = _extract_time_from_id(e.get("id", ""))
            if inferred:
                e["time"] = inferred

    entries_sorted = sorted(entries, key=_sort_key, reverse=True)

    js_payload = json.dumps(entries_sorted, ensure_ascii=False, indent=2)
    OUT_JS.write_text(
        "// Auto-generated from data/changelog.json by tools/build_changelog.py\n"
        f"window.TWELVE_CHANGELOG = {js_payload};\n",
        encoding="utf-8",
    )

    lines = [
        "# Twelve Archive Changelog",
        "",
        "Recent site, index, and page-level OCR updates (auto-generated from `data/changelog.json`).",
        "",
    ]
    by_date = {}
    for item in entries_sorted:
        d = str(item.get("date") or "Undated")
        by_date.setdefault(d, []).append(item)

    for d, items in by_date.items():
        lines.append(f"## {d}")
        for it in items:
            cat = it.get("category", "Update")
            t_val = str(it.get("time") or "").strip()
            time_str = f" `{t_val}`" if t_val else ""
            summary = it.get("summary", "").strip()
            pages = it.get("pages") or []
            page_str = ""
            if pages:
                labels = [p["label"] if isinstance(p, dict) else str(p) for p in pages]
                page_str = f" _({', '.join(labels)})_"
            lines.append(f"- **[{cat}]**{time_str} {summary}{page_str}")
        lines.append("")

    OUT_MD.write_text("\n".join(lines).rstrip() + "\n", encoding="utf-8")
    print(f"Built changelog ({len(entries_sorted)} entries) -> {OUT_JS.name} & {OUT_MD.name}")


if __name__ == "__main__":
    main()
