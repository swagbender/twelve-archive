#!/usr/bin/env python3
import json
import os
import subprocess
from datetime import datetime, timezone
from pathlib import Path

def kc(service):
    return subprocess.check_output(
        ["security", "find-generic-password", "-a", os.environ["USER"], "-s", service, "-w"],
        text=True,
    ).strip()

def get_bucket_name():
    if os.environ.get("TWELVE_R2_BUCKET"):
        return os.environ["TWELVE_R2_BUCKET"].split(":", 1)[-1].strip("/")
    env_file = Path("/Users/cooleyo/Desktop/Twelve/.env")
    if env_file.exists():
        for line in env_file.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line.startswith("TWELVE_R2_BUCKET="):
                val = line.split("=", 1)[1].strip().strip('"').strip("'")
                return val.split(":", 1)[-1].strip("/")
    return "twelve-archive"

bucket = get_bucket_name()
env = os.environ.copy()
env["RCLONE_CONFIG_R2KC_TYPE"] = "s3"
env["RCLONE_CONFIG_R2KC_PROVIDER"] = "Cloudflare"
env["RCLONE_CONFIG_R2KC_ACCESS_KEY_ID"] = kc("twelve-archive-r2-access-key-id")
env["RCLONE_CONFIG_R2KC_SECRET_ACCESS_KEY"] = kc("twelve-archive-r2-secret-access-key")
env["RCLONE_CONFIG_R2KC_ENDPOINT"] = kc("twelve-archive-r2-endpoint")
env["RCLONE_CONFIG_R2KC_NO_CHECK_BUCKET"] = "true"

raw = subprocess.check_output(["rclone", "size", f"r2kc:{bucket}", "--json"], env=env, text=True)
data = json.loads(raw)
total_objects = int(data.get("count", 0))
total_bytes = int(data.get("bytes", 0))

if "--json" in os.sys.argv:
    print(json.dumps({
        "bucket": bucket,
        "objectCount": total_objects,
        "bytes": total_bytes,
        "gbUsed": round(total_bytes / (1000**3), 3),
        "freeLimitGb": 10.0,
        "pctUsed": round((total_bytes / (10 * 1000**3)) * 100, 1)
    }))
    raise SystemExit(0)

def bar(used, limit, width=24):
    pct = min(100.0, (used / limit) * 100.0) if limit else 0.0
    filled = int(round((pct / 100.0) * width))
    return f"[{'#' * filled}{'-' * (width - filled)}] {pct:5.1f}%"

FREE_STORAGE = 10 * 1000**3  # 10 GB Cloudflare R2 free tier
gb_used = total_bytes / (1000**3)
gib_used = total_bytes / (1024**3)
remaining_gb = max(0.0, (FREE_STORAGE - total_bytes) / (1000**3))
now = datetime.now(timezone.utc)

print(f"\nCloudflare R2 Free-Tier KPIs ({now.strftime('%Y-%m-%d %H:%M UTC')})")
print("-" * 66)
print(f"Bucket    : {bucket} ({total_objects:,} objects)")
print(f"Storage   : {gb_used:.2f} GB ({gib_used:.2f} GiB) / 10.00 GB  {bar(total_bytes, FREE_STORAGE)}")
print(f"Remaining : {remaining_gb:.2f} GB free headroom before $0.015/GB-mo")
print("Egress    : Unlimited ($0.00)")
print("-" * 66)
