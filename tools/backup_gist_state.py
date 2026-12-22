#!/usr/bin/env python3
"""Pull current Cloud Sync state from api.twelvearchive.org/progress and save a local backup in ./backups/."""
import json
import os
import subprocess
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BACKUP_DIR = ROOT / "backups"
ENV_FILE = Path.home() / ".twelve_sync.env"
SYNC_API = "https://api.twelvearchive.org/progress"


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


def _load_token() -> str:
    token = os.environ.get("TWELVE_SYNC_TOKEN", "").strip()
    if not token and ENV_FILE.exists():
        for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            if k.strip() == "TWELVE_SYNC_TOKEN":
                token = v.strip().strip('"').strip("'")
                break
    if not token:
        token = _read_keychain("twelve-sync-token") or _read_keychain("twelve-archive-sync-token")
    return token


def main() -> int:
    token = _load_token()
    if not token:
        print("Skipping KV local backup (set TWELVE_SYNC_TOKEN in ~/.twelve_sync.env or Keychain service 'twelve-sync-token').")
        return 0

    req = urllib.request.Request(
        SYNC_API,
        headers={
            "Authorization": f"Bearer {token}",
            "Accept": "application/json",
            "User-Agent": "twelve-local-backup/1.0",
        },
        method="GET",
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            raw_content = resp.read().decode("utf-8")
    except urllib.error.HTTPError as e:
        print(f"Warning: KV backup failed with HTTP {e.code}.", file=sys.stderr)
        return 0
    except Exception as e:
        print(f"Warning: KV backup request failed ({e}).", file=sys.stderr)
        return 0

    try:
        parsed = json.loads(raw_content)
    except json.JSONDecodeError:
        print("Warning: KV backup response was not valid JSON.", file=sys.stderr)
        return 0

    if not isinstance(parsed, dict):
        print("Warning: KV backup payload was not a JSON object.", file=sys.stderr)
        return 0

    parsed["backedUpAt"] = datetime.now(timezone.utc).isoformat()
    formatted = json.dumps(parsed, indent=2, ensure_ascii=False)

    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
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
    print(f"Saved local KV backup -> backups/{out_file.name}")

    # Keep the 30 most recent snapshots
    all_snaps = sorted(BACKUP_DIR.glob("twelve-state-*.json"))
    for stale in all_snaps[:-30]:
        stale.unlink(missing_ok=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
