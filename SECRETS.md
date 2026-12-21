# Twelve Archive — Secrets & External Services Map

No secret values belong in this file. This only tracks what exists and where it lives.

| Name / Credential | Service | Where It Lives | Used By |
| :--- | :--- | :--- | :--- |
| `CLOUDFLARE_API_TOKEN` | Cloudflare (API / R2 / Workers) | macOS Keychain (`twelve-cloudflare-api-token`), loaded via `~/.zshrc` | `tools/r2_kpi.py`, `tools/r2_prune.py` |
| `TWELVE_DIR` | Local repo path | `~/.zshrc` (defaults to `~/Desktop/Twelve`) | `tools/twelve.zsh` |
| GitHub SSH key / `gh` auth | GitHub (`swagbender/twelve-archive`) | macOS `~/.ssh` / `gh auth` | `git push`, `qpub12`, `pub12` |
| Cloud Sync token | Cloudflare Worker / KV (`api.twelvearchive.org`) | Browser `localStorage` + Cloudflare Worker | Cross-device reading progress sync |

## Not Used by Twelve
- **TiDB Cloud / Render:** Used by separate apps (`job-tracker`, `ff-warroom`, `relocation-hub`), not Twelve Archive.
