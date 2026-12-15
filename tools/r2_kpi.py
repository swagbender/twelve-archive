#!/usr/bin/env python3
import json
import os
import re
import shutil
import subprocess
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

CLASS_A_ACTIONS = {
    "PutObject",
    "CopyObject",
    "CreateMultipartUpload",
    "UploadPart",
    "UploadPartCopy",
    "CompleteMultipartUpload",
    "ListObjects",
    "ListObjectsV2",
    "ListBuckets",
    "ListMultipartUploads",
    "ListParts",
    "PutBucket",
    "PutBucketEncryption",
    "PutBucketCors",
    "PutBucketLifecycleConfiguration",
    "LifecycleStorageTierTransition",
}

CLASS_B_ACTIONS = {
    "GetObject",
    "HeadObject",
    "HeadBucket",
    "UsageSummary",
    "GetBucketEncryption",
    "GetBucketLocation",
    "GetBucketCors",
    "GetBucketLifecycleConfiguration",
    "GetBucketNotificationConfiguration",
    "GetBucketSippyConfiguration",
}

FREE_STORAGE = 10 * 1000**3   # 10 GB Cloudflare R2 free tier
FREE_CLASS_A = 1_000_000      # 1M Class A ops/month free tier
FREE_CLASS_B = 10_000_000     # 10M Class B ops/month free tier


def kc(service, required=True):
    try:
        return subprocess.check_output(
            ["security", "find-generic-password", "-a", os.environ["USER"], "-s", service, "-w"],
            stderr=subprocess.DEVNULL,
            text=True,
        ).strip()
    except subprocess.CalledProcessError:
        if required:
            raise
        return None


def get_bucket_name():
    if os.environ.get("TWELVE_R2_BUCKET"):
        return os.environ["TWELVE_R2_BUCKET"].split(":", 1)[-1].strip("/")
    env_file = Path(__file__).resolve().parent / ".env"
    if env_file.exists():
        for line in env_file.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line.startswith("TWELVE_R2_BUCKET="):
                val = line.split("=", 1)[1].strip().strip('"').strip("'")
                return val.split(":", 1)[-1].strip("/")
    return "twelve-archive"


def extract_account_id(endpoint):
    m = re.search(r"https?://([a-f0-9]{32})\.", endpoint or "", re.IGNORECASE)
    return m.group(1) if m else None


def fetch_r2_operations(account_id, api_token, bucket, now_utc):
    if not account_id or not api_token:
        return None
    month_start = now_utc.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    query = """
    query R2MonthlyOps($accountTag: string!, $bucketName: string!, $start: Time!, $end: Time!) {
      viewer {
        accounts(filter: {accountTag: $accountTag}) {
          r2OperationsAdaptiveGroups(
            limit: 100
            filter: {
              bucketName: $bucketName
              datetime_geq: $start
              datetime_leq: $end
            }
          ) {
            dimensions {
              actionType
            }
            sum {
              requests
            }
          }
        }
      }
    }
    """
    payload = json.dumps({
        "query": query,
        "variables": {
            "accountTag": account_id,
            "bucketName": bucket,
            "start": month_start.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "end": now_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
        },
    }).encode("utf-8")

    req = urllib.request.Request(
        "https://api.cloudflare.com/client/v4/graphql",
        data=payload,
        headers={
            "Authorization": f"Bearer {api_token}",
            "Content-Type": "application/json",
            "User-Agent": "twelve-r2-kpi/1.0",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        body = json.loads(resp.read().decode("utf-8"))

    if body.get("errors"):
        raise RuntimeError(body["errors"][0].get("message", "Cloudflare GraphQL error"))

    accounts = body.get("data", {}).get("viewer", {}).get("accounts", [])
    groups = accounts[0].get("r2OperationsAdaptiveGroups", []) if accounts else []

    class_a = 0
    class_b = 0
    breakdown = {}
    for g in groups:
        action = (g.get("dimensions") or {}).get("actionType") or "Unknown"
        reqs = int((g.get("sum") or {}).get("requests") or 0)
        breakdown[action] = breakdown.get(action, 0) + reqs
        if action in CLASS_A_ACTIONS:
            class_a += reqs
        elif action in CLASS_B_ACTIONS:
            class_b += reqs

    return {
        "periodStart": month_start.strftime("%Y-%m-%d"),
        "classA": class_a,
        "classB": class_b,
        "breakdown": dict(sorted(breakdown.items(), key=lambda kv: -kv[1])),
    }


def bar(used, limit, width=24):
    pct = min(100.0, (used / limit) * 100.0) if limit else 0.0
    filled = int(round((pct / 100.0) * width))
    return f"[{'#' * filled}{'-' * (width - filled)}] {pct:5.1f}%"


def main():
    bucket = get_bucket_name()
    endpoint = kc("twelve-archive-r2-endpoint")
    env = os.environ.copy()
    env["RCLONE_CONFIG_R2KC_TYPE"] = "s3"
    env["RCLONE_CONFIG_R2KC_PROVIDER"] = "Cloudflare"
    env["RCLONE_CONFIG_R2KC_ACCESS_KEY_ID"] = kc("twelve-archive-r2-access-key-id")
    env["RCLONE_CONFIG_R2KC_SECRET_ACCESS_KEY"] = kc("twelve-archive-r2-secret-access-key")
    env["RCLONE_CONFIG_R2KC_ENDPOINT"] = endpoint
    env["RCLONE_CONFIG_R2KC_NO_CHECK_BUCKET"] = "true"

    rclone_bin = shutil.which("rclone") or next((c for c in ("/opt/homebrew/bin/rclone", "/usr/local/bin/rclone") if Path(c).exists()), "rclone")
    raw = subprocess.check_output([rclone_bin, "size", f"r2kc:{bucket}", "--json"], env=env, text=True)
    data = json.loads(raw)
    total_objects = int(data.get("count", 0))
    total_bytes = int(data.get("bytes", 0))

    now = datetime.now(timezone.utc)
    account_id = extract_account_id(endpoint)
    cf_token = kc("twelve-archive-cf-api-token", required=False)
    ops = None
    ops_err = None
    if cf_token and account_id:
        try:
            ops = fetch_r2_operations(account_id, cf_token, bucket, now)
        except Exception as exc:
            ops_err = str(exc)

    if "--json" in os.sys.argv:
        out = {
            "bucket": bucket,
            "objectCount": total_objects,
            "bytes": total_bytes,
            "gbUsed": round(total_bytes / (1000**3), 3),
            "freeLimitGb": 10.0,
            "pctUsed": round((total_bytes / FREE_STORAGE) * 100, 1),
        }
        if ops:
            out["operations"] = {
                "periodStartUtc": ops["periodStart"],
                "classA": ops["classA"],
                "classALimit": FREE_CLASS_A,
                "classAPct": round((ops["classA"] / FREE_CLASS_A) * 100, 2),
                "classB": ops["classB"],
                "classBLimit": FREE_CLASS_B,
                "classBPct": round((ops["classB"] / FREE_CLASS_B) * 100, 2),
                "breakdown": ops["breakdown"],
            }
        elif ops_err:
            out["operationsError"] = ops_err
        print(json.dumps(out))
        return

    gb_used = total_bytes / (1000**3)
    gib_used = total_bytes / (1024**3)
    remaining_gb = max(0.0, (FREE_STORAGE - total_bytes) / (1000**3))

    print(f"\nCloudflare R2 Free-Tier KPIs ({now.strftime('%Y-%m-%d %H:%M UTC')})")
    print("-" * 72)
    print(f"Bucket    : {bucket} ({total_objects:,} objects)")
    print(f"Storage   : {gb_used:.2f} GB ({gib_used:.2f} GiB) / 10.00 GB  {bar(total_bytes, FREE_STORAGE)}")
    print(f"Remaining : {remaining_gb:.2f} GB free headroom before $0.015/GB-mo")
    if ops:
        print(f"Class A   : {ops['classA']:,} / 1,000,000 ops (MTD)     {bar(ops['classA'], FREE_CLASS_A)}")
        print(f"Class B   : {ops['classB']:,} / 10,000,000 ops (MTD)    {bar(ops['classB'], FREE_CLASS_B)}")
        if "--details" in os.sys.argv and ops["breakdown"]:
            top = ", ".join(f"{k}={v:,}" for k, v in ops["breakdown"].items())
            print(f"Actions   : {top}")
    elif ops_err:
        print(f"Ops API   : unavailable ({ops_err})")
    else:
        print("Ops API   : add Keychain 'twelve-archive-cf-api-token' (Account Analytics:Read) for Class A/B")
    print("Egress    : Unlimited ($0.00)")
    print("-" * 72)


if __name__ == "__main__":
    main()
