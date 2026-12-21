#!/usr/bin/env python3
"""Read-only VLM transcription helpers: next, status, and spend."""

import json
import os
import sys
from pathlib import Path

TOTAL_PAGES = 9610
BASE_PAGES = 385
BASE_USD = 0.35


def _twelve_dir() -> Path:
    return Path(os.environ.get("TWELVE_DIR") or Path(__file__).resolve().parent.parent)


def _load_json(path: Path, default):
    if not path.exists():
        return default
    return json.loads(path.read_text(encoding="utf-8"))


def cmd_next(root: Path) -> None:
    data = _load_json(root / "data" / "vlm_overrides.json", {})
    nums = [int(k) for k in data.keys() if k.isdigit()]
    print((max(nums) + 1) if nums else 1)


def cmd_status(root: Path) -> None:
    ov = _load_json(root / "data" / "vlm_overrides.json", {})
    pages = sorted(int(k) for k in ov.keys() if k.isdigit())

    ranges = []
    for p in pages:
        if not ranges or p != ranges[-1][1] + 1:
            ranges.append([p, p])
        else:
            ranges[-1][1] = p

    fmt_ranges = [f"{a}" if a == b else f"{a}–{b}" for a, b in ranges]
    print(f"VLM Transcribed: {len(pages):,} / {TOTAL_PAGES:,} pages ({len(pages)/TOTAL_PAGES*100:.2f}%)")
    print(f"Ranges ({len(fmt_ranges)}): {', '.join(fmt_ranges) if fmt_ranges else 'None'}")


def cmd_spend(root: Path) -> None:
    ov = _load_json(root / "data" / "vlm_overrides.json", {})
    u = _load_json(root / "data" / "vlm_usage.json", None)

    done = len(ov)
    if not u or u.get("calls", 0) == 0:
        avg = BASE_USD / max(done, 1)
        print(f"Pages done:      {done:,} / {TOTAL_PAGES:,}")
        print(f"Baseline spend:  ~${BASE_USD:.2f} (from AI Studio at {BASE_PAGES} pages)")
        print("New calls logged: 0 (run vlm-next to start live token tracking)")
        print(f"Est. full 9,610: ~${avg * TOTAL_PAGES:.2f}")
        return

    new_usd = u["estimated_usd"]
    total_usd = BASE_USD + new_usd
    new_pages = max(done - BASE_PAGES, 1)
    per_page = new_usd / new_pages
    rem_pages = max(TOTAL_PAGES - done, 0)
    proj_total = total_usd + (rem_pages * per_page)
    print(f"Pages done:       {done:,} / {TOTAL_PAGES:,} ({done/TOTAL_PAGES*100:.2f}%)")
    print(f"Logged API calls: {u['calls']:,} ({u['prompt_tokens']:,} in / {u['output_tokens']:,} out tokens)")
    print(f"Spend since 156:  ${new_usd:.4f} (~${per_page:.5f}/page)")
    print(f"Total est. spend: ~${total_usd:.2f} / $5.00 deposit (~${max(5.0 - total_usd, 0):.2f} left)")
    print(f"Projected total:  ~${proj_total:.2f} for all {TOTAL_PAGES:,} pages")


def main() -> None:
    cmd = sys.argv[1] if len(sys.argv) > 1 else "status"
    root = _twelve_dir()
    commands = {"next": cmd_next, "status": cmd_status, "spend": cmd_spend}
    if cmd not in commands:
        sys.stderr.write(f"Usage: {sys.argv[0]} {{next|status|spend}}\n")
        sys.exit(2)
    commands[cmd](root)


if __name__ == "__main__":
    main()
