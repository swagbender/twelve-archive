#!/usr/bin/env python3
import calendar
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
FREE_WORKER_REQS = 100_000    # 100k Worker requests/day free tier
FREE_KV_READS = 100_000       # 100k KV reads/day free tier
FREE_KV_WRITES = 1_000        # 1k KV writes/day free tier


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


def get_env_value(key):
    if os.environ.get(key):
        return os.environ[key].strip()
    env_file = Path(__file__).resolve().parent / ".env"
    if env_file.exists():
        for line in env_file.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line.startswith(f"{key}="):
                return line.split("=", 1)[1].strip().strip('"').strip("'")
    return None


def get_bucket_name():
    val = get_env_value("TWELVE_R2_BUCKET")
    if val:
        return val.split(":", 1)[-1].strip("/")
    return "twelve-archive"


def get_zone_id():
    return get_env_value("TWELVE_CF_ZONE_ID") or kc("twelve-archive-cf-zone-id", required=False)


def extract_account_id(endpoint):
    m = re.search(r"https?://([a-f0-9]{32})\.", endpoint or "", re.IGNORECASE)
    return m.group(1) if m else None


def cf_graphql(api_token, query, variables):
    payload = json.dumps({"query": query, "variables": variables}).encode("utf-8")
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
    return body.get("data", {})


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
    data = cf_graphql(
        api_token,
        query,
        {
            "accountTag": account_id,
            "bucketName": bucket,
            "start": month_start.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "end": now_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
        },
    )
    accounts = data.get("viewer", {}).get("accounts", [])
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


def fetch_worker_requests_today(account_id, api_token, now_utc):
    start_of_day = now_utc.strftime("%Y-%m-%dT00:00:00Z")
    query = """
    query WorkerReqsToday($accountTag: string!, $since: Time!) {
      viewer {
        accounts(filter: {accountTag: $accountTag}) {
          workersInvocationsAdaptive(
            filter: {datetime_geq: $since}
            limit: 10
          ) {
            sum {
              requests
            }
          }
        }
      }
    }
    """
    data = cf_graphql(api_token, query, {"accountTag": account_id, "since": start_of_day})
    accounts = data.get("viewer", {}).get("accounts", [])
    rows = accounts[0].get("workersInvocationsAdaptive", []) if accounts else []
    return sum(int((r.get("sum") or {}).get("requests") or 0) for r in rows)


def fetch_kv_operations_today(account_id, api_token, now_utc):
    today = now_utc.strftime("%Y-%m-%d")
    query = """
    query KvDailyOps($accountTag: string!, $date: Date!) {
      viewer {
        accounts(filter: {accountTag: $accountTag}) {
          kvOperationsAdaptiveGroups(
            limit: 10
            filter: {date_geq: $date, date_leq: $date}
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
    data = cf_graphql(api_token, query, {"accountTag": account_id, "date": today})
    accounts = data.get("viewer", {}).get("accounts", [])
    groups = accounts[0].get("kvOperationsAdaptiveGroups", []) if accounts else []
    counts = {"read": 0, "write": 0, "delete": 0, "list": 0}
    for g in groups:
        action = (g.get("dimensions") or {}).get("actionType") or ""
        reqs = int((g.get("sum") or {}).get("requests") or 0)
        if action in counts:
            counts[action] += reqs
    return counts


def fetch_cache_hit_ratio_today(zone_id, api_token, now_utc):
    today = now_utc.strftime("%Y-%m-%d")
    query = """
    query ZoneCacheToday($zoneTag: string!, $date: Date!) {
      viewer {
        zones(filter: {zoneTag: $zoneTag}) {
          httpRequests1dGroups(filter: {date_geq: $date}, limit: 1) {
            sum {
              requests
              cachedRequests
            }
          }
        }
      }
    }
    """
    data = cf_graphql(api_token, query, {"zoneTag": zone_id, "date": today})
    zones = data.get("viewer", {}).get("zones", [])
    groups = zones[0].get("httpRequests1dGroups", []) if zones else []
    if not groups:
        return 0, 0
    s = groups[0].get("sum") or {}
    return int(s.get("cachedRequests") or 0), int(s.get("requests") or 0)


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

    rclone_bin = shutil.which("rclone") or next(
        (c for c in ("/opt/homebrew/bin/rclone", "/usr/local/bin/rclone") if Path(c).exists()),
        "rclone",
    )
    raw = subprocess.check_output([rclone_bin, "size", f"r2kc:{bucket}", "--json"], env=env, text=True)
    data = json.loads(raw)
    total_objects = int(data.get("count", 0))
    total_bytes = int(data.get("bytes", 0))

    now = datetime.now(timezone.utc)
    days_in_month = calendar.monthrange(now.year, now.month)[1]
    days_elapsed = max((now.day - 1) + (now.hour / 24.0), 0.5)
    pace_factor = days_in_month / days_elapsed

    account_id = extract_account_id(endpoint)
    cf_token = kc("twelve-archive-cf-api-token", required=False)
    zone_id = get_zone_id()

    ops = None
    ops_err = None
    worker_reqs = None
    worker_err = None
    kv_ops = None
    kv_err = None
    cache_stats = None
    cache_err = None

    if cf_token and account_id:
        try:
            ops = fetch_r2_operations(account_id, cf_token, bucket, now)
        except Exception as exc:
            ops_err = str(exc)

        try:
            worker_reqs = fetch_worker_requests_today(account_id, cf_token, now)
        except Exception as exc:
            worker_err = str(exc)

        try:
            kv_ops = fetch_kv_operations_today(account_id, cf_token, now)
        except Exception as exc:
            kv_err = str(exc)

        if zone_id:
            try:
                cache_stats = fetch_cache_hit_ratio_today(zone_id, cf_token, now)
            except Exception as exc:
                cache_err = str(exc)

    proj_a = int(round(ops["classA"] * pace_factor)) if ops else None
    proj_b = int(round(ops["classB"] * pace_factor)) if ops else None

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
                "classAProjectedEom": proj_a,
                "classB": ops["classB"],
                "classBLimit": FREE_CLASS_B,
                "classBPct": round((ops["classB"] / FREE_CLASS_B) * 100, 2),
                "classBProjectedEom": proj_b,
                "breakdown": ops["breakdown"],
            }
        elif ops_err:
            out["operationsError"] = ops_err

        if worker_reqs is not None:
            out["workers"] = {
                "requestsTodayUtc": worker_reqs,
                "dailyLimit": FREE_WORKER_REQS,
                "pctUsed": round((worker_reqs / FREE_WORKER_REQS) * 100, 2),
            }
        elif worker_err:
            out["workersError"] = worker_err

        if kv_ops is not None:
            out["kv"] = {
                "readsTodayUtc": kv_ops["read"],
                "readsLimit": FREE_KV_READS,
                "readsPct": round((kv_ops["read"] / FREE_KV_READS) * 100, 2),
                "writesTodayUtc": kv_ops["write"],
                "writesLimit": FREE_KV_WRITES,
                "writesPct": round((kv_ops["write"] / FREE_KV_WRITES) * 100, 2),
                "deletesTodayUtc": kv_ops["delete"],
                "listsTodayUtc": kv_ops["list"],
            }
        elif kv_err:
            out["kvError"] = kv_err

        if cache_stats is not None:
            cached, total = cache_stats
            out["cdnCache"] = {
                "cachedRequestsTodayUtc": cached,
                "totalRequestsTodayUtc": total,
                "hitRatioPct": round((cached / total * 100), 1) if total else 0.0,
            }
        elif cache_err:
            out["cdnCacheError"] = cache_err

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
        print(f"Pace (A)  : ~{proj_a:,} / 1,000,000 est. EOM ({proj_a / FREE_CLASS_A * 100:.1f}%)")
        print(f"Pace (B)  : ~{proj_b:,} / 10,000,000 est. EOM ({proj_b / FREE_CLASS_B * 100:.1f}%)")
        if "--details" in os.sys.argv and ops["breakdown"]:
            top = ", ".join(f"{k}={v:,}" for k, v in ops["breakdown"].items())
            print(f"Actions   : {top}")
    elif ops_err:
        print(f"Ops API   : unavailable ({ops_err})")
    else:
        print("Ops API   : add Keychain 'twelve-archive-cf-api-token' (Account Analytics:Read) for Class A/B")

    if worker_reqs is not None:
        print(f"Workers   : {worker_reqs:,} / 100,000 reqs (today)     {bar(worker_reqs, FREE_WORKER_REQS)}")
    elif worker_err:
        print(f"Workers   : unavailable ({worker_err})")

    if kv_ops is not None:
        print(f"KV Reads  : {kv_ops['read']:,} / 100,000 ops (today)      {bar(kv_ops['read'], FREE_KV_READS)}")
        print(f"KV Writes : {kv_ops['write']:,} / 1,000 ops (today)        {bar(kv_ops['write'], FREE_KV_WRITES)}")
    elif kv_err:
        print(f"KV Ops    : unavailable ({kv_err})")

    if cache_stats is not None:
        cached, total = cache_stats
        ratio = (cached / total * 100) if total else 0.0
        print(f"CDN Cache : {ratio:.1f}% hit ratio ({cached:,} / {total:,} reqs today)")
    elif cache_err:
        print(f"CDN Cache : unavailable ({cache_err})")
    elif cf_token and account_id:
        print("CDN Cache : add TWELVE_CF_ZONE_ID or Keychain 'twelve-archive-cf-zone-id' (Zone Analytics:Read)")

    print("Egress    : Unlimited ($0.00)")
    print("-" * 72)


if __name__ == "__main__":
    main()
