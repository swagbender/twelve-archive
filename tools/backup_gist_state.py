#!/usr/bin/env python3
"""Pull twelve-reader-state.json from GitHub Gist and save a local backup in ./backups/."""
import json
import os
import subprocess
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BACKUP_DIR = ROOT / "backups"
ENV_FILE = Path.home() / ".twelve_gist.env"
GIST_FILE = "twelve-reader-state.json"


def _read_keychain(service: str) -> str:
    try:
        out = subprocess.check_output(
            ["security", "find-generic-password", "-s", service, "-w"],
            stderr=subprocess.DEVNULL,
            text=True,
        )
        return out.strip()
    except Exception:
        return ""


def _load_creds() -> tuple[str, str]:
    gist_id = os.environ.get("TWELVE_GIST_ID", "").strip()
    token = os.environ.get("TWELVE_GIST_TOKEN", "").strip()
    if ENV_FILE.exists():
        for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            k, v = k.strip(), v.strip().strip('"').strip("'")
            if k == "TWELVE_GIST_ID" and not gist_id:
                gist_id = v
            elif k == "TWELVE_GIST_TOKEN" and not token:
                token = v
    if not gist_id:
        gist_id = _read_keychain("twelve-archive-gist-id") or _read_keychain("twelve-gist-id")
    if not token:
        token = _read_keychain("twelve-archive-gist-token") or _read_keychain("twelve-gist-token")
    return gist_id, token


def main() -> int:
    gist_id, token = _load_creds()
    if not gist_id or not token:
        print("Skipping Gist local backup (set TWELVE_GIST_ID and TWELVE_GIST_TOKEN in ~/.twelve_gist.env or Keychain).")
        return 0

    req = urllib.request.Request(
        f"https://api.github.com/gists/{gist_id}",
        headers={
            "Authorization": f"Bearer {token}",
            "Accept": "application/vnd.github+json",
            "User-Agent": "twelve-archive-backup",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
    except Exception as exc:
        print(f"Warning: Gist backup fetch failed: {exc}", file=sys.stderr)
        return 0

    files = payload.get("files") or {}
    entry = files.get(GIST_FILE)
    if not entry or not entry.get("content"):
        print(f"Warning: {GIST_FILE} not found in Gist {gist_id}.", file=sys.stderr)
        return 0

    raw_content = entry["content"]
    parsed = json.loads(raw_content)
    parsed["backedUpAt"] = datetime.now(timezone.utc).isoformat()
    formatted = json.dumps(parsed, indent=2, ensure_ascii=False)

    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    # Skip writing a duplicate if data payload hasn't changed since the latest backup
    existing = sorted(BACKUP_DIR.glob("twelve-state-*.json"))
    if existing:
        try:
            prev = json.loads(existing[-1].read_text(encoding="utf-8"))
            if prev.get("data") == parsed.get("data"):
                print(f"Local backup already current ({existing[-1].name}).")
                return 0
        except Exception:
            pass

    stamp = datetime.now().strftime("%Y-%m-%d_%H%M%S")
    out_file = BACKUP_DIR / f"twelve-state-{stamp}.json"
    out_file.write_text(formatted, encoding="utf-8")
    print(f"Saved local Gist backup -> backups/{out_file.name}")

    # Keep the 30 most recent snapshots
    all_snaps = sorted(BACKUP_DIR.glob("twelve-state-*.json"))
    for stale in all_snaps[:-30]:
        stale.unlink(missing_ok=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
