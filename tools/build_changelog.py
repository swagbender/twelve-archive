#!/usr/bin/env python3
"""Compile data/changelog.json into src/00_changelog_data.js and CHANGELOG.md.

Automatically detects modified UI/pipeline source files since the last build and
appends a deduplicated UI changelog entry unless a recent manual UI entry was already logged.
"""
import hashlib
import json
import re
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CL_JSON = ROOT / "data" / "changelog.json"
STATE_JSON = ROOT / "data" / ".changelog_build_state.json"
OUT_JS = ROOT / "src" / "00_changelog_data.js"
OUT_MD = ROOT / "CHANGELOG.md"


def _tracked_files() -> list[Path]:
    files: list[Path] = []
    src_dir = ROOT / "src"
    if src_dir.is_dir():
        for f in sorted(src_dir.glob("*.js")):
            if re.match(r"^00_.*_data\.js$", f.name):
                continue
            files.append(f)
    for rel in ("ocr_index.py", "build_app.py", "update_archive.sh", "sw.js", "manifest.webmanifest"):
        p = ROOT / rel
        if p.is_file():
            files.append(p)
    return files


def _current_hashes() -> dict[str, str]:
    out: dict[str, str] = {}
    for f in _tracked_files():
        rel = f.relative_to(ROOT).as_posix()
        out[rel] = hashlib.sha256(f.read_bytes()).hexdigest()[:16]
    return out


def _friendly_module_label(rel: str) -> str:
    if rel.startswith("src/") and rel.endswith(".js"):
        stem = Path(rel).stem
        stem = re.sub(r"^\d+_", "", stem)
        return stem.replace("_", " ")
    return Path(rel).name


def _auto_record_ui_changes(entries: list[dict]) -> bool:
    cur = _current_hashes()
    if not STATE_JSON.exists():
        STATE_JSON.write_text(json.dumps({**prev_state, "hashes": cur}, indent=2) + "\n", encoding="utf-8")
        return False

    try:
        prev_state = json.loads(STATE_JSON.read_text(encoding="utf-8"))
    except Exception:
        prev_state = {}
    prev = prev_state.get("hashes", {})

    changed = [rel for rel, h in cur.items() if prev.get(rel) != h]
    if not changed:
        return False

    # Always advance state snapshot so consecutive builds never repeat an entry
    STATE_JSON.write_text(json.dumps({**prev_state, "hashes": cur}, indent=2) + "\n", encoding="utf-8")

    # Skip auto-entry if a manual UI entry was already logged in the last 10 minutes
    now = datetime.now().astimezone()
    for e in entries:
        if e.get("category") != "UI":
            continue
        m = re.match(r"^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})", str(e.get("id") or ""))
        if m:
            try:
                dt = datetime(int(m[1]), int(m[2]), int(m[3]), int(m[4]), int(m[5]), int(m[6]), tzinfo=now.tzinfo)
                if abs((now - dt).total_seconds()) < 600:
                    return False
            except ValueError:
                pass

    labels = []
    for rel in changed:
        lbl = _friendly_module_label(rel)
        if lbl not in labels:
            labels.append(lbl)
    if len(labels) <= 4:
        summary = "Updated UI & reader components: " + ", ".join(labels)
    else:
        summary = f"Updated {len(labels)} UI & reader components ({', '.join(labels[:3])}, +{len(labels) - 3} more)"

    fp = hashlib.sha256(",".join(sorted(changed)).encode("utf-8")).hexdigest()[:6]
    entry_id = f"{now.strftime('%Y%m%d%H%M%S')}-auto{fp}"
    entries.insert(0, {
        "id": entry_id,
        "date": now.strftime("%Y-%m-%d"),
        "time": now.strftime("%-I:%M %p"),
        "category": "UI",
        "summary": summary,
        "pages": [],
    })
    return True


def _current_page_count():
    db_path = ROOT / "twelve_search.db"
    if not db_path.is_file():
        return None
    try:
        import sqlite3
        with sqlite3.connect(str(db_path)) as con:
            row = con.execute("SELECT COUNT(*) FROM pages").fetchone()
            return int(row[0]) if row else None
    except Exception:
        return None


def _auto_record_page_additions(entries: list[dict]) -> bool:
    cur_count = _current_page_count()
    if cur_count is None:
        return False

    try:
        state = json.loads(STATE_JSON.read_text(encoding="utf-8")) if STATE_JSON.exists() else {}
    except Exception:
        state = {}

    prev_count = state.get("page_count")
    state["page_count"] = cur_count
    STATE_JSON.write_text(json.dumps(state, indent=2) + "\n", encoding="utf-8")

    if not isinstance(prev_count, int) or cur_count <= prev_count:
        return False

    new_pages = list(range(prev_count + 1, cur_count + 1))
    added = len(new_pages)
    now = datetime.now().astimezone()
    page_label = f"p. {new_pages[0]:,}" if added == 1 else f"pp. {new_pages[0]:,}–{new_pages[-1]:,}"
    entries.insert(0, {
        "id": f"{now.strftime('%Y%m%d%H%M%S')}-pages{prev_count}_{cur_count}",
        "date": now.strftime("%Y-%m-%d"),
        "time": now.strftime("%-I:%M %p"),
        "category": "Archive",
        "summary": f"Archived {added} new page{'s' if added != 1 else ''} ({page_label}; now {cur_count:,} total pages)",
        "pages": new_pages[:50],
    })
    return True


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
    import sys as _sys
    stamp_publish = "--stamp-publish" in _sys.argv[1:]
    if CL_JSON.exists():
        raw = json.loads(CL_JSON.read_text(encoding="utf-8"))
        entries = raw.get("entries", []) if isinstance(raw, dict) else raw
    else:
        entries = []

    dirty = _auto_record_ui_changes(entries)
    dirty = _auto_record_page_additions(entries) or dirty
    if stamp_publish and entries:
        now = datetime.now().astimezone()
        entries_sorted_tmp = sorted(entries, key=_sort_key, reverse=True)
        top = entries_sorted_tmp[0]
        if top.get("date") == now.strftime("%Y-%m-%d"):
            top["time"] = now.strftime("%-I:%M %p")
            dirty = True
    if dirty:
        CL_JSON.write_text(json.dumps({"entries": entries}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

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
