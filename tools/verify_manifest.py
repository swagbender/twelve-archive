#!/usr/bin/env python3
import argparse, datetime, glob, hashlib, json, os, re
from pypdf import PdfReader

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MANIFEST_PATH = os.path.join(ROOT, "manifest.json")

VOLUMES = [
    ("I",   "Twelve - Book of Remembrance Volume I.pdf"),
    ("II",  "Twelve - Book of Remembrance Volume II.pdf"),
    ("III", "Twelve - Book of Remembrance Volume III.pdf"),
]

SPLIT_RE = re.compile(
    r"Volume\s+([IVXLCDM]+)\s*-\s*Part\s+(\d+)-(\d+)\s*\((\d{4}-\d{2}-\d{2})\s+to\s+(\d{4}-\d{2}-\d{2})\)\.pdf$"
)

def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()

def scan_archive():
    tiers = {"Originals": [], "numbered_originals": [], "web_ready/numbered_pdfs": []}
    warnings = []

    for tier in ("Originals", "numbered_originals"):
        g_cursor = 1
        for vol, fn in VOLUMES:
            full = os.path.join(ROOT, tier, fn)
            if not os.path.exists(full):
                matches = sorted(glob.glob(os.path.join(ROOT, tier, f"*Volume {vol} (*.pdf")))
                if matches:
                    full = matches[0]
                    fn = os.path.basename(full)
                else:
                    warnings.append(f"MISSING: {tier}/{fn}")
                    continue
            pages = len(PdfReader(full).pages)
            tiers[tier].append({
                "path": f"{tier}/{fn}",
                "volume": vol,
                "pages": pages,
                "global_start": g_cursor,
                "global_end": g_cursor + pages - 1,
                "bytes": os.path.getsize(full),
                "sha256": sha256_file(full),
            })
            g_cursor += pages

    vol_offsets = {e["volume"]: e["global_start"] - 1 for e in tiers["Originals"]}
    split_paths = sorted(glob.glob(os.path.join(ROOT, "web_ready", "numbered_pdfs", "**", "*.pdf"), recursive=True))
    for full in split_paths:
        rel = os.path.relpath(full, ROOT)
        pages = len(PdfReader(full).pages)
        entry = {
            "path": rel,
            "pages": pages,
            "bytes": os.path.getsize(full),
            "sha256": sha256_file(full),
        }
        m = SPLIT_RE.search(os.path.basename(full))
        if m:
            vol, s_p, e_p, s_d, e_d = m.group(1), int(m.group(2)), int(m.group(3)), m.group(4), m.group(5)
            expected_pages = e_p - s_p + 1
            if pages != expected_pages:
                warnings.append(f"PAGE MISMATCH: {rel} has {pages} pages, filename says {expected_pages}")
            offset = vol_offsets.get(vol, 0)
            entry.update({
                "volume": vol,
                "local_start": s_p,
                "local_end": e_p,
                "global_start": offset + s_p,
                "global_end": offset + e_p,
                "date_range": f"{s_d} to {e_d}",
            })
        tiers["web_ready/numbered_pdfs"].append(entry)

    summary = {}
    for tier, items in tiers.items():
        summary[tier] = {
            "file_count": len(items),
            "total_pages": sum(i["pages"] for i in items),
            "total_bytes": sum(i["bytes"] for i in items),
            "files": items,
        }

    orig_pages = summary["Originals"]["total_pages"]
    num_pages = summary["numbered_originals"]["total_pages"]
    split_pages = summary["web_ready/numbered_pdfs"]["total_pages"]
    if not (orig_pages == num_pages == split_pages):
        warnings.append(f"CROSS-TIER MISMATCH: Originals={orig_pages}, numbered_originals={num_pages}, splits={split_pages}")

    return {
        "generated_at": datetime.datetime.now().astimezone().isoformat(timespec="seconds"),
        "grand_total_pages": orig_pages,
        "warnings": warnings,
        "tiers": summary,
    }

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--verify", action="store_true", help="Compare current files against saved manifest.json")
    args = ap.parse_args()

    current = scan_archive()

    if not args.verify:
        with open(MANIFEST_PATH, "w", encoding="utf-8") as f:
            json.dump(current, f, indent=2)
        for tier, info in current["tiers"].items():
            mb = info["total_bytes"] / (1024 * 1024)
            print(f"{tier:24s} | {info['file_count']:2d} files | {info['total_pages']:,} pages | {mb:7.1f} MB")
        if current["warnings"]:
            print("\nWARNINGS:")
            for w in current["warnings"]:
                print(" -", w)
        else:
            print(f"\nBaseline manifest saved to {MANIFEST_PATH} (0 warnings).")
        return

    if not os.path.exists(MANIFEST_PATH):
        print("No manifest.json found. Run without --verify first to generate baseline.")
        return

    with open(MANIFEST_PATH, "r", encoding="utf-8") as f:
        saved = json.load(f)

    old_map = {item["path"]: item for t in saved["tiers"].values() for item in t["files"]}
    new_map = {item["path"]: item for t in current["tiers"].values() for item in t["files"]}

    diffs = []
    for path, old_item in old_map.items():
        if path not in new_map:
            diffs.append(f"MISSING: {path}")
        elif new_map[path]["sha256"] != old_item["sha256"]:
            diffs.append(f"MODIFIED: {path} (pages {old_item['pages']} -> {new_map[path]['pages']})")
    for path in new_map:
        if path not in old_map:
            diffs.append(f"UNTRACKED NEW FILE: {path}")

    if not diffs and not current["warnings"]:
        print(f"VERIFIED OK: All {len(new_map)} files ({current['grand_total_pages']:,} pages) match manifest from {saved['generated_at']}.")
    else:
        print("INTEGRITY CHECK FAILED:")
        for d in diffs + current["warnings"]:
            print(" -", d)

if __name__ == "__main__":
    main()
