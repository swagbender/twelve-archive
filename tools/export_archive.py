#!/usr/bin/env python3
"""Open-format exporter for Twelve (JSONL + Markdown + metadata manifest)."""
from __future__ import annotations

import argparse
import hashlib
import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DB_PATH = ROOT / "twelve_search.db"
VLM_PATH = ROOT / "data" / "vlm_overrides.json"
FIXES_PATH = ROOT / "data" / "ocr_fixes.json"
BACKUPS_DIR = ROOT / "backups"
OUT_DIR = ROOT / "exports"
BASE_URL = "https://read.twelvearchive.org"


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def load_json_if_exists(path: Path):
    if not path.is_file():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def find_latest_notes_backup() -> tuple[Path | None, dict]:
    if not BACKUPS_DIR.is_dir():
        return None, {}
    candidates = sorted(BACKUPS_DIR.glob("twelve-state-*.json"))
    if not candidates:
        return None, {}
    latest = candidates[-1]
    data = load_json_if_exists(latest) or {}
    notes = {}
    if isinstance(data, dict):
        # Support common flat or nested KV backup layouts
        raw_notes = data.get("notes") or data.get("pageNotes") or {}
        if isinstance(raw_notes, dict):
            notes = {str(k): v for k, v in raw_notes.items()}
    return latest, notes


def export_all(skip_md: bool = False) -> int:
    if not DB_PATH.is_file():
        raise FileNotFoundError(f"Database not found: {DB_PATH}")

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    jsonl_path = OUT_DIR / "twelve_corpus.jsonl"
    md_path = OUT_DIR / "twelve_corpus.md"
    meta_path = OUT_DIR / "export_meta.json"

    vlm_raw = load_json_if_exists(VLM_PATH) or {}
    vlm_pages = set(str(k) for k in vlm_raw.keys()) if isinstance(vlm_raw, dict) else set()
    fixes_raw = load_json_if_exists(FIXES_PATH)
    fixes_count = len(fixes_raw) if isinstance(fixes_raw, (list, dict)) else 0
    backup_path, notes_by_page = find_latest_notes_backup()

    con = sqlite3.connect(str(DB_PATH))
    con.row_factory = sqlite3.Row
    cur = con.execute(
        """
        SELECT global_page, volume, local_page, grand_total, split_file,
               date_range, stream_sha256, ocr_text, raw_ocr_text, updated_at
        FROM pages
        ORDER BY global_page ASC
        """
    )

    page_count = 0
    vlm_hit_count = 0
    current_vol = None

    with jsonl_path.open("w", encoding="utf-8") as jf:
        mf = md_path.open("w", encoding="utf-8") if not skip_md else None
        try:
            if mf:
                mf.write("# Twelve — Book of Remembrance (Open Archive Export)\n\n")
                mf.write(f"_Exported {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}_\n\n")

            for row in cur:
                gp = row["global_page"]
                gp_key = str(gp)
                vol = row["volume"]
                lp = row["local_page"]
                date_range = row["date_range"] or ""
                text = row["ocr_text"] or ""
                raw_text = row["raw_ocr_text"] or ""
                has_vlm = gp_key in vlm_pages
                if has_vlm:
                    vlm_hit_count += 1
                note = notes_by_page.get(gp_key)
                permalink = f"{BASE_URL}/?p={gp}&mode=reader"

                record = {
                    "global_page": gp,
                    "volume": vol,
                    "local_page": lp,
                    "grand_total": row["grand_total"],
                    "split_file": row["split_file"],
                    "date_range": date_range,
                    "stream_sha256": row["stream_sha256"],
                    "has_vlm_override": has_vlm,
                    "permalink": permalink,
                    "updated_at": row["updated_at"],
                    "ocr_text": text,
                    "raw_ocr_text": raw_text,
                }
                if note:
                    record["margin_note"] = note

                jf.write(json.dumps(record, ensure_ascii=False) + "\n")

                if mf:
                    if vol != current_vol:
                        current_vol = vol
                        mf.write(f"\n---\n\n## {vol}\n\n")
                    meta_bits = [f"Global p. {gp}", f"{vol} p. {lp}"]
                    if date_range:
                        meta_bits.append(date_range)
                    if has_vlm:
                        meta_bits.append("VLM-verified")
                    mf.write(f"### {' | '.join(meta_bits)}\n\n")
                    mf.write(f"Permalink: {permalink}\n\n")
                    mf.write(text.strip() + "\n\n")
                    if note:
                        mf.write(f"> **Margin Note:** {note}\n\n")

                page_count += 1
        finally:
            if mf:
                mf.close()
    con.close()

    meta = {
        "exported_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "page_count": page_count,
        "vlm_override_entries": len(vlm_pages),
        "vlm_matched_pages": vlm_hit_count,
        "ocr_fixes_rules": fixes_count,
        "notes_backup_used": str(backup_path.relative_to(ROOT)) if backup_path else None,
        "files": {
            jsonl_path.name: {
                "bytes": jsonl_path.stat().st_size,
                "sha256": sha256_file(jsonl_path),
            }
        },
    }
    if not skip_md:
        meta["files"][md_path.name] = {
            "bytes": md_path.stat().st_size,
            "sha256": sha256_file(md_path),
        }

    meta_path.write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    print(f"Exported {page_count} pages -> {OUT_DIR.relative_to(ROOT)}/")
    for name, info in meta["files"].items():
        print(f"  {name}: {info['bytes'] / (1024 * 1024):.1f} MB | sha256={info['sha256'][:12]}...")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Export Twelve archive to JSONL + Markdown")
    parser.add_argument("--skip-md", action="store_true", help="Export JSONL and metadata only")
    args = parser.parse_args()
    return export_all(skip_md=args.skip_md)


if __name__ == "__main__":
    raise SystemExit(main())
