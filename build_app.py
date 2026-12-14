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



def check_dom_id_collisions(parts: list[Path]) -> None:
    import re
    from collections import Counter
    html_path = ROOT / "index.html"
    if not html_path.exists():
        return
    html_txt = html_path.read_text(encoding="utf-8")
    static_ids = re.findall(r'\bid=["\']([A-Za-z0-9_-]+)["\']', html_txt)
    dupes = [k for k, v in Counter(static_ids).items() if v > 1]
    if dupes:
        raise RuntimeError(f"Duplicate static IDs in index.html: {', '.join(sorted(dupes))}")

    static_set = set(static_ids)
    js_created = {}
    for p in parts:
        txt = p.read_text(encoding="utf-8")
        for m in re.finditer(r'createElement\([^)]+\)[\s\S]{0,160}?\.id\s*=\s*["\']([A-Za-z0-9_-]+)["\']', txt):
            cid = m.group(1)
            if cid in static_set and f'getElementById("{cid}")' not in txt and f"getElementById('{cid}')" not in txt:
                js_created[cid] = p.name
    if js_created:
        details = ", ".join(f"{k} ({v})" for k, v in sorted(js_created.items()))
        raise RuntimeError(f"Unguarded JS-created IDs colliding with index.html: {details}")


def sync_sw_bundle_hash() -> None:
    import hashlib, re
    html_path = ROOT / "index.html"
    if not html_path.exists() or not OUT_PATH.exists():
        return
    digest = hashlib.sha256(html_path.read_bytes() + OUT_PATH.read_bytes()).hexdigest()[:8]
    for sw_name in ("sw.js", "docs/sw.js"):
        sw_path = ROOT / sw_name
        if sw_path.exists():
            sw_txt = sw_path.read_text(encoding="utf-8")
            new_sw = re.sub(
                r'(const\s+CACHE_NAME\s*=\s*["\']twelve-archive-)[A-Za-z0-9_-]+(["\'])',
                rf'\g<1>{digest}\g<2>',
                sw_txt,
                count=1,
            )
            if new_sw != sw_txt:
                sw_path.write_text(new_sw, encoding="utf-8")
                print(f"Synced {sw_name} CACHE_NAME -> twelve-archive-{digest}")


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
    check_dom_id_collisions(parts)
    OUT_PATH.write_text("".join(chunks), encoding="utf-8")
    sync_sw_bundle_hash()
    print(f"Built {OUT_PATH.name} from {len(parts)} modules ({OUT_PATH.stat().st_size:,} bytes).")
    return OUT_PATH


if __name__ == "__main__":
    build()
