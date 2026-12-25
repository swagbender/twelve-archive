#!/usr/bin/env python3
"""Lightweight BagIt-style SHA-256 manifest generator and fixity scrubber for Twelve."""
from __future__ import annotations

import argparse
import hashlib
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MANIFEST_DIR = ROOT / "manifests"
MANIFEST_FILE = MANIFEST_DIR / "manifest-sha256.txt"
BAG_INFO_FILE = MANIFEST_DIR / "bag-info.txt"

TARGET_DIRS = [
    "web_ready/searchable_volumes",
    "web_ready/searchable_pdfs",
]
TARGET_FILES = [
    "data/vlm_overrides.json",
    "ocr_fixes.json",
    "twelve_search.db",
]


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def collect_files() -> list[Path]:
    found: list[Path] = []
    for rel in TARGET_DIRS:
        d = ROOT / rel
        if d.is_dir():
            found.extend(sorted(p for p in d.rglob("*.pdf") if p.is_file()))
    for rel in TARGET_FILES:
        p = ROOT / rel
        if p.is_file():
            found.append(p)
    return found


def generate() -> int:
    files = collect_files()
    if not files:
        print("No target PDFs or metadata files found.", file=sys.stderr)
        return 1

    MANIFEST_DIR.mkdir(parents=True, exist_ok=True)
    total_bytes = 0
    lines: list[str] = []

    print(f"Hashing {len(files)} file(s)...")
    for p in files:
        rel = p.relative_to(ROOT).as_posix()
        digest = sha256_file(p)
        total_bytes += p.stat().st_size
        lines.append(f"{digest}  {rel}")

    MANIFEST_FILE.write_text("\n".join(lines) + "\n", encoding="utf-8")

    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    bag_info = [
        "BagIt-Version: 1.0",
        "Tag-File-Character-Encoding: UTF-8",
        f"Bagging-Date: {now}",
        "Source-Organization: Twelve Archive (Personal Edition)",
        f"Payload-Oxum: {total_bytes}.{len(files)}",
        f"External-Description: SHA-256 fixity snapshot for Twelve PDFs and core metadata",
    ]
    BAG_INFO_FILE.write_text("\n".join(bag_info) + "\n", encoding="utf-8")

    mb = total_bytes / (1024 * 1024)
    print(f"Wrote {MANIFEST_FILE.relative_to(ROOT)} ({len(files)} files, {mb:.1f} MB)")
    print(f"Wrote {BAG_INFO_FILE.relative_to(ROOT)}")
    return 0


def verify(check_root: Path, label: str) -> int:
    if not MANIFEST_FILE.is_file():
        print(f"Missing {MANIFEST_FILE.relative_to(ROOT)} — run without --verify first.", file=sys.stderr)
        return 1

    entries = [
        line.strip().split("  ", 1)
        for line in MANIFEST_FILE.read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]

    ok = 0
    missing = 0
    mismatched = 0

    for expected, rel in entries:
        target = check_root / rel
        if not target.is_file():
            print(f"[MISSING]  ({label}) {rel}")
            missing += 1
            continue
        actual = sha256_file(target)
        if actual != expected:
            print(f"[MISMATCH] ({label}) {rel}")
            print(f"  expected: {expected}")
            print(f"  actual:   {actual}")
            mismatched += 1
        else:
            ok += 1

    print(f"[{label}] OK={ok}, MISSING={missing}, MISMATCH={mismatched} (of {len(entries)})")
    return 0 if (missing == 0 and mismatched == 0) else 2


def main() -> int:
    parser = argparse.ArgumentParser(description="Twelve archival fixity manifest tool")
    parser.add_argument("--verify", action="store_true", help="Verify local files against manifest")
    parser.add_argument("--verify-gdrive", action="store_true", help="Also verify files in TWELVE_GDRIVE_TARGET")
    args = parser.parse_args()

    if not args.verify and not args.verify_gdrive:
        return generate()

    rc = 0
    if args.verify:
        rc |= verify(ROOT, "local")
    if args.verify_gdrive:
        gdrive = os.environ.get("TWELVE_GDRIVE_TARGET", "").strip()
        if not gdrive:
            print("TWELVE_GDRIVE_TARGET is not set; source .env first.", file=sys.stderr)
            return 1
        rc |= verify(Path(gdrive), "gdrive")
    return rc


if __name__ == "__main__":
    raise SystemExit(main())
