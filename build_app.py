#!/usr/bin/env python3
"""Assemble app.js from ordered modules in src/*.js."""
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent
SRC_DIR = ROOT / "src"
OUT_PATH = ROOT / "app.js"



def sync_ancient_texts_hash() -> None:
    import hashlib, re
    at_path = ROOT / "ref" / "ancient_texts.json"
    if not at_path.exists():
        return
    digest = hashlib.sha256(at_path.read_bytes()).hexdigest()[:8]
    target_ref = f"ancient_texts.json?v={digest}"

    scrip_path = SRC_DIR / "09_scripture.js"
    if scrip_path.exists():
        s_txt = scrip_path.read_text(encoding="utf-8")
        new_s = re.sub(r"ancient_texts\.json\?v=[A-Za-z0-9_-]+", target_ref, s_txt)
        if new_s != s_txt:
            scrip_path.write_text(new_s, encoding="utf-8")

    for sw_name in ("sw.js", "docs/sw.js"):
        sw_path = ROOT / sw_name
        if sw_path.exists():
            sw_txt = sw_path.read_text(encoding="utf-8")
            new_sw = re.sub(r"ancient_texts\.json\?v=[A-Za-z0-9_-]+", target_ref, sw_txt)
            if new_sw != sw_txt:
                sw_path.write_text(new_sw, encoding="utf-8")


def build() -> Path:
    sync_ancient_texts_hash()
    parts = sorted(SRC_DIR.glob("*.js"))
    if not parts:
        raise RuntimeError(f"No .js modules found in {SRC_DIR}")
    chunks = []
    for p in parts:
        text = p.read_text(encoding="utf-8")
        if not text.endswith("\n"):
            text += "\n"
        chunks.append(text)
    OUT_PATH.write_text("".join(chunks), encoding="utf-8")
    print(f"Built {OUT_PATH.name} from {len(parts)} modules ({OUT_PATH.stat().st_size:,} bytes).")
    return OUT_PATH


if __name__ == "__main__":
    build()
