#!/usr/bin/env python3
"""Check GitHub REST API and Gist sync rate-limit quotas via macOS Keychain."""
import datetime
import json
import os
import subprocess
import sys
import urllib.request


def keychain_secret(service: str, required: bool = True):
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


def fetch_json_with_headers(url: str, token: str):
    req = urllib.request.Request(
        url,
        headers={
            "Authorization": "Bearer " + token,
            "Accept": "application/vnd.github+json",
        },
    )
    with urllib.request.urlopen(req, timeout=10) as resp:
        return json.loads(resp.read().decode("utf-8")), dict(resp.headers)


def main():
    def gh_cli_token():
        try:
            return subprocess.check_output(
                ["gh", "auth", "token"],
                stderr=subprocess.DEVNULL,
                text=True,
            ).strip()
        except Exception:
            return None

    token = (
        os.environ.get("GITHUB_TOKEN")
        or gh_cli_token()
        or keychain_secret("twelve-archive-gist-token", required=False)
    )
    if not token:
        raise RuntimeError("Missing Keychain 'twelve-archive-gist-token' or GITHUB_TOKEN")
    gist_id = keychain_secret("twelve-archive-gist-id", required=False)

    limits, rl_headers = fetch_json_with_headers("https://api.github.com/rate_limit", token)
    exp = rl_headers.get("github-authentication-token-expiration")
    if not exp and gist_id:
        _, gist_headers = fetch_json_with_headers(f"https://api.github.com/gists/{gist_id}", token)
        exp = gist_headers.get("github-authentication-token-expiration")

    resources = {}
    for name in ("core", "search", "graphql"):
        r = limits["resources"][name]
        reset_ts = int(r["reset"])
        reset_dt = datetime.datetime.fromtimestamp(reset_ts)
        used = int(r["used"])
        limit = int(r["limit"])
        remaining = int(r["remaining"])
        resources[name] = {
            "used": used,
            "limit": limit,
            "remaining": remaining,
            "pctUsed": round((used / limit) * 100, 1) if limit else 0.0,
            "resetUnix": reset_ts,
            "resetLocal": reset_dt.strftime("%I:%M:%S %p"),
            "resetIso": datetime.datetime.fromtimestamp(reset_ts, tz=datetime.timezone.utc).isoformat(),
        }

    days_left = None
    if exp:
        try:
            exp_dt = datetime.datetime.strptime(exp.replace(" UTC", ""), "%Y-%m-%d %H:%M:%S").replace(
                tzinfo=datetime.timezone.utc
            )
            days_left = max(0, (exp_dt - datetime.datetime.now(datetime.timezone.utc)).days)
        except ValueError:
            pass

    if "--json" in sys.argv:
        print(
            json.dumps(
                {
                    "resources": resources,
                    "tokenExpiration": exp or "unknown",
                    "daysUntilExpiration": days_left,
                }
            )
        )
        return

    for name in ("core", "search", "graphql"):
        r = resources[name]
        print("%-8s: %4d/%4d used (%4d left) | resets %s" % (name, r["used"], r["limit"], r["remaining"], r["resetLocal"]))
    print("Token exp: " + (exp or "unknown"))


if __name__ == "__main__":
    main()
