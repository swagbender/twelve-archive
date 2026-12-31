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


import calendar


def fetch_private_repos(token: str):
    try:
        repos, _ = fetch_json_with_headers(
            "https://api.github.com/user/repos?visibility=private&affiliation=owner&per_page=100",
            token,
        )
        return {r["name"] for r in repos}
    except Exception:
        return None


def fetch_actions_usage(token: str, username: str = "swagbender"):
    now = datetime.datetime.now(datetime.timezone.utc)
    url = f"https://api.github.com/users/{username}/settings/billing/usage?year={now.year}&month={now.month}"
    try:
        data, _ = fetch_json_with_headers(url, token)
    except Exception:
        return None
    items = [i for i in data.get("usageItems", []) if i.get("product") == "actions"]
    private_repos = fetch_private_repos(token)
    if private_repos is not None:
        storage_items = [i for i in items if i.get("repositoryName") in private_repos]
    else:
        storage_items = [i for i in items if i.get("repositoryName") != "twelve-archive"]
    hours_in_month = calendar.monthrange(now.year, now.month)[1] * 24
    gb_hrs = sum(float(i.get("quantity", 0)) for i in storage_items if str(i.get("unitType", "")).lower() == "gigabytehours")
    mins = sum(float(i.get("quantity", 0)) for i in items if str(i.get("unitType", "")).lower() == "minutes")
    gross = sum(float(i.get("grossAmount", 0)) for i in items)
    net = sum(float(i.get("netAmount", 0)) for i in items)
    return {
        "storageGbMo": round(gb_hrs / hours_in_month, 3),
        "storageGbHours": round(gb_hrs, 2),
        "storageLimitGb": 0.5,
        "computeMinutes": round(mins, 1),
        "grossAmount": round(gross, 2),
        "netAmount": round(net, 2),
    }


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

    actions = fetch_actions_usage(token)

    if "--json" in sys.argv:
        print(
            json.dumps(
                {
                    "resources": resources,
                    "tokenExpiration": exp or "unknown",
                    "daysUntilExpiration": days_left,
                    "actions": actions,
                }
            )
        )
        return

    for name in ("core", "search", "graphql"):
        r = resources[name]
        print("%-8s: %4d/%4d used (%4d left) | resets %s" % (name, r["used"], r["limit"], r["remaining"], r["resetLocal"]))
    print("Token exp: " + (exp or "unknown"))
    if actions is not None:
        print(
            "storage : %4.2f/%4.2f GB  (%.1f GB-hrs accrued)"
            % (actions["storageGbMo"], actions["storageLimitGb"], actions["storageGbHours"])
        )
        print(
            "actions : %4.0f min | $%.2f gross / $%.2f net"
            % (actions["computeMinutes"], actions["grossAmount"], actions["netAmount"])
        )
    else:
        print("actions : unavailable (check gh auth scope 'user')")


if __name__ == "__main__":
    main()
