#!/usr/bin/env python3
import json
import os
import pathlib
from urllib.parse import quote

ROOT = pathlib.Path(__file__).resolve().parent.parent
MANIFEST_IN = ROOT / "manifest.json"
OUT_PATH = ROOT / "docs" / "offline_manifest.json"
R2_BASE = os.environ.get("TWELVE_R2_BASE_URL", "https://cdn.twelvearchive.org").rstrip("/")

data = json.loads(MANIFEST_IN.read_text(encoding="utf-8"))
tier = (
    data.get("tiers", {}).get("web_ready/searchable_pdfs")
    or data.get("tiers", {}).get("web_ready/numbered_pdfs")
    or {}
)

parts = []
for f in tier.get("files", []):
    rel_path = f["path"].replace("\\", "/").lstrip("/")
    # Keep the filename and mirror R2's web_ready/searchable_pdfs/ layout if needed
    filename = pathlib.Path(rel_path).name
    vol_map = {"I": "Vol 1", "II": "Vol 2", "III": "Vol 3"}
    vol_dir = vol_map.get(f.get("volume", ""), "")
    rel = f"web_ready/searchable_pdfs/{vol_dir}/{filename}" if vol_dir else f"web_ready/searchable_pdfs/{filename}"
    quoted = quote(rel, safe="/")
    url = f"{R2_BASE}/{quoted}"
    parts.append({
        "id": pathlib.Path(rel_path).stem,
        "volume": f.get("volume", ""),
        "global_start": f.get("global_start"),
        "global_end": f.get("global_end"),
        "pages": f.get("pages"),
        "bytes": f.get("bytes", 0),
        "stamp": (f.get("sha256") or "")[:16],
        "url": url,
    })

OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
OUT_PATH.write_text(json.dumps({"version": 1, "parts": parts}, indent=2), encoding="utf-8")
print(f"Wrote {OUT_PATH} ({len(parts)} parts)")
