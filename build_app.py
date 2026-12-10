#!/usr/bin/env python3
"""Assemble app.js from ordered modules in src/*.js."""
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent
SRC_DIR = ROOT / "src"
OUT_PATH = ROOT / "app.js"


def build() -> Path:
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
