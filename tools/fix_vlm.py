#!/usr/bin/env python3
"""Patch a single page in data/vlm_overrides.json (with backup) and log it."""

import datetime as dt
import json
import os
import re
import shutil
import sys
from pathlib import Path


def _twelve_dir() -> Path:
    return Path(os.environ.get("TWELVE_DIR") or Path(__file__).resolve().parent.parent)


def cmd_log(root: Path, gp_s: str, label: str, old_s: str, new_s: str) -> None:
    gp = int(gp_s)
    cl_p = root / "data" / "changelog.json"
    data = json.loads(cl_p.read_text(encoding="utf-8")) if cl_p.exists() else {"entries": []}
    now = dt.datetime.now()
    data.setdefault("entries", []).insert(0, {
        "id": now.strftime("%Y%m%d%H%M%S-%f"),
        "date": now.strftime("%Y-%m-%d"),
        "time": now.strftime("%-I:%M %p"),
        "category": "OCR Fix",
        "summary": f"Fixed VLM on {label}: {old_s} → {new_s}",
        "pages": [{"label": label, "g": gp}],
    })
    cl_p.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def cmd_patch(root: Path, gp_raw: str, old: str, new: str) -> None:
    gp = str(gp_raw).strip()
    vp = root / "data" / "vlm_overrides.json"
    vlm = json.loads(vp.read_text(encoding="utf-8")) if vp.exists() else {}

    pd_txt = (root / "pages_data.js").read_text(encoding="utf-8")
    label = f"Page {gp}"
    m_meta = re.search(r'"g":\s*' + re.escape(gp) + r'\b.*?"vol":\s*"([^"]+)".*?"page":\s*(\d+)', pd_txt, re.S)
    if m_meta:
        label = f"Vol {m_meta.group(1)} p.{m_meta.group(2)}"

    if gp not in vlm or not str(vlm[gp]).strip():
        m = re.search(r'"g":\s*' + re.escape(gp) + r'\b.*?"x":\s*("(?:\\.|[^"\\])*")', pd_txt, re.S)
        if not m:
            print(f"Page {gp} not found in data/vlm_overrides.json or pages_data.js", file=sys.stderr)
            sys.exit(1)
        vlm[gp] = json.loads(m.group(1))

    txt = str(vlm[gp])
    if old in txt:
        updated = txt.replace(old, new)
    else:
        parts = []
        for tok in re.findall(r"\w+|[^\w\s]", old):
            if tok == "-":
                parts.append(r"(?:-\s*\n?\s*)?")
            elif tok.isalnum() and len(tok) >= 4:
                parts.append(r"(?:-\s*\n\s*)?".join(re.escape(ch) for ch in tok))
            else:
                parts.append(re.escape(tok))
        flex = r"\s*".join(parts)
        updated, count = re.subn(flex, new, txt)
        if count == 0:
            print(f"Text {old!r} not found on page {gp}.", file=sys.stderr)
            sys.exit(1)

    vlm[gp] = updated
    if vp.exists():
        bak_dir = Path.home() / ".cache" / "twelve" / "vlm_backups"
        bak_dir.mkdir(parents=True, exist_ok=True)
        ts = dt.datetime.now().strftime("%Y%m%d_%H%M%S_%f")
        shutil.copy2(vp, bak_dir / f"vlm_overrides_{ts}.json")
        for old_bak in sorted(bak_dir.glob("vlm_overrides_*.json"))[:-20]:
            old_bak.unlink(missing_ok=True)

    tmp_vp = vp.with_suffix(".json.tmp")
    tmp_vp.write_text(json.dumps(vlm, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    tmp_vp.replace(vp)
    print(f"Patched {label} (g={gp}) in data/vlm_overrides.json: {old!r} -> {new!r}", file=sys.stderr)
    print(label)


def main() -> None:
    root = _twelve_dir()
    if len(sys.argv) == 6 and sys.argv[1] == "--log":
        cmd_log(root, sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5])
    elif len(sys.argv) == 4:
        cmd_patch(root, sys.argv[1], sys.argv[2], sys.argv[3])
    else:
        sys.stderr.write(
            f"Usage:\n  {sys.argv[0]} <global_page> '<old_text>' '<new_text>'\n"
            f"  {sys.argv[0]} --log <global_page> '<label>' '<old_text>' '<new_text>'\n"
        )
        sys.exit(2)


if __name__ == "__main__":
    main()
