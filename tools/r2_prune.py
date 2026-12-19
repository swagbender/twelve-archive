#!/usr/bin/env python3
import json
import os
import re
import sys
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import r2_kpi

KEEP = 3

def get_wrangler_token():
    for path in [
        os.path.expanduser("~/Library/Preferences/.wrangler/config/default.toml"),
        os.path.expanduser("~/.wrangler/config/default.toml"),
    ]:
        if os.path.exists(path):
            m = re.search(r'oauth_token\s*=\s*"([^"]+)"', open(path).read())
            if m:
                return m.group(1)
    return None

def get_live_asset_refs():
    refs = set()
    repo_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    for rel in ("index.html", "docs/index.html"):
        p = os.path.join(repo_root, rel)
        if os.path.exists(p):
            txt = open(p, encoding="utf-8", errors="ignore").read()
            refs.update(re.findall(r"assets/(?:app|pages_data)\.[a-f0-9]+\.js", txt))
    return refs

def main():
    bucket = r2_kpi.get_bucket_name() or "twelve-archive"
    endpoint = r2_kpi.get_env_value("TWELVE_R2_ENDPOINT") or r2_kpi.kc("twelve-archive-r2-endpoint", required=False) or ""
    account_id = r2_kpi.extract_account_id(endpoint) or r2_kpi.kc("twelve-archive-cf-account-id", required=False)
    token = os.environ.get("CLOUDFLARE_API_TOKEN") or get_wrangler_token()

    if not (account_id and token):
        print("[r2-prune] Skipped (missing account_id or wrangler oauth_token).")
        return 0

    base_url = f"https://api.cloudflare.com/client/v4/accounts/{account_id}/r2/buckets/{bucket}/objects"
    req = urllib.request.Request(f"{base_url}?prefix=assets/&per_page=1000", headers={"Authorization": f"Bearer {token}"})
    try:
        objs = json.loads(urllib.request.urlopen(req).read().decode("utf-8")).get("result", [])
    except Exception as e:
        print(f"[r2-prune] Skipped (could not list objects: {e}).")
        return 0

    live_refs = get_live_asset_refs()
    groups = {"app": [], "pages_data": []}
    for o in objs:
        k = o.get("key", "")
        if re.match(r"^assets/app\.[a-f0-9]+\.js$", k):
            groups["app"].append(o)
        elif re.match(r"^assets/pages_data\.[a-f0-9]+\.js$", k):
            groups["pages_data"].append(o)

    to_delete = []
    for name, items in groups.items():
        items.sort(key=lambda o: o.get("last_modified", ""), reverse=True)
        for o in items[KEEP:]:
            if o["key"] not in live_refs:
                to_delete.append(o)

    if not to_delete:
        print(f"[r2-prune] Already lean (keeping newest {KEEP} of each).")
        return 0

    freed_mb = 0.0
    deleted = 0
    for o in to_delete:
        key = o["key"]
        mb = (o.get("size", 0) or 0) / (1024 * 1024)
        del_req = urllib.request.Request(f"{base_url}/{key}", headers={"Authorization": f"Bearer {token}"}, method="DELETE")
        try:
            with urllib.request.urlopen(del_req) as resp:
                if resp.status in (200, 204):
                    freed_mb += mb
                    deleted += 1
        except Exception as e:
            print(f"[r2-prune] ERROR deleting {key}: {e}")

    print(f"[r2-prune] Deleted {deleted} old hashed file(s), freeing ~{freed_mb:.1f} MB (kept newest {KEEP} of each).")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
