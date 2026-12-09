#!/usr/bin/env zsh
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
ROOT="/Users/cooleyo/Desktop/Twelve"
if [ -f "$ROOT/.env" ]; then
  set -a
  source "$ROOT/.env"
  set +a
fi
: "${TWELVE_GDRIVE_TARGET:?Set TWELVE_GDRIVE_TARGET in .env or your shell environment}"
set -euo pipefail
cd "$ROOT"

FAST=0
UI_ONLY=0
PUBLISH=0
for arg in "$@"; do
  case "$arg" in
    --fast) FAST=1 ;;
    --ui|--ui-only) UI_ONLY=1 ;;
    --publish) PUBLISH=1 ;;
    *) echo "Unknown flag: $arg (supported: --fast, --ui, --publish)" >&2; exit 1 ;;
  esac
done

if [[ "$FAST" -eq 0 ]]; then
  echo "1/4 Building numbered volumes & split PDFs..."
  ./build_global_archive.py

  echo "2/4 Generating SHA-256 integrity manifest..."
  ./verify_manifest.py

  echo "3/4 Rebuilding Master Archive Index (INDEX.md)..."
  ./build_index.py

  echo "4/4 Updating incremental Vision OCR & search.html..."
  ./ocr_index.py

  echo "All 4 stages complete."

  echo "4.5/5 Embedding coordinate-aligned OCR text layer into searchable volumes..."
  "$ROOT/embed_ocr_layer.py" --volumes I II III --splits
  if command -v qpdf >/dev/null 2>&1; then
    echo "4.6/5 Linearizing PDFs for Fast Web View (qpdf)..."
    python3 - <<'PY_LIN'
import subprocess
from pathlib import Path

root = Path("/Users/cooleyo/Desktop/Twelve/web_ready")
pdfs = sorted(root.glob("searchable_volumes/*.pdf")) + sorted(root.glob("searchable_pdfs/**/*.pdf"))
for p in pdfs:
    tmp = p.with_suffix(".lin.pdf")
    subprocess.run(["qpdf", "--linearize", str(p), str(tmp)], check=True)
    tmp.replace(p)
print(f"Linearized {len(pdfs)} PDFs.")
PY_LIN
  fi

  echo "5/5 Syncing R2 and one-way to Google Drive..."
  if [ -n "${TWELVE_R2_BASE_URL:-}" ]; then
    cp -f "$ROOT/pages_data.js" "$ROOT/docs/pages_data.js"
    "$ROOT/ocr_index.py" --ui-only --base-url "$TWELVE_R2_BASE_URL" --out "$ROOT/docs/index.html"
    mkdir -p "$ROOT/docs/vendor/pdfjs" && cp -f "$ROOT/vendor/pdfjs/"* "$ROOT/docs/vendor/pdfjs/"
  fi

  if [ -n "${TWELVE_R2_BUCKET:-}" ]; then
    export RCLONE_CONFIG_R2_TYPE="s3"
    export RCLONE_CONFIG_R2_PROVIDER="Cloudflare"
    export RCLONE_CONFIG_R2_ACCESS_KEY_ID="$(security find-generic-password -a "$USER" -s "twelve-archive-r2-access-key-id" -w)"
    export RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="$(security find-generic-password -a "$USER" -s "twelve-archive-r2-secret-access-key" -w)"
    export RCLONE_CONFIG_R2_ENDPOINT="$(security find-generic-password -a "$USER" -s "twelve-archive-r2-endpoint" -w)"
    export RCLONE_CONFIG_R2_NO_CHECK_BUCKET="true"
    rclone sync "$ROOT/web_ready/searchable_volumes" "$TWELVE_R2_BUCKET/web_ready/searchable_volumes" --s3-no-check-bucket --header-upload "Cache-Control: public, max-age=31536000" --progress
    rclone sync "$ROOT/web_ready/searchable_pdfs" "$TWELVE_R2_BUCKET/web_ready/searchable_pdfs" --s3-no-check-bucket --header-upload "Cache-Control: public, max-age=31536000" --progress
  fi

  rsync -avh --progress \
    --exclude='.git/' \
    --exclude='.gitignore' \
    --exclude='.DS_Store' \
    "$ROOT/" \
    "$TWELVE_GDRIVE_TARGET"

  echo "Google Drive one-way push complete."
elif [[ "$UI_ONLY" -eq 1 ]]; then
  echo "[--ui] Rebuilding lightweight UI shells (search.html + app.js + docs/)..."
  node --check "$ROOT/app.js"
  "$ROOT/ocr_index.py" --ui-only
  if [ -n "${TWELVE_R2_BASE_URL:-}" ]; then
    "$ROOT/ocr_index.py" --ui-only --base-url "$TWELVE_R2_BASE_URL" --out "$ROOT/docs/index.html"
  fi
else
  echo "[--fast] Re-cleaning cached OCR text & rebuilding pages_data.js + UI..."
  node --check "$ROOT/app.js"
  "$ROOT/ocr_index.py" --reclean
  if [ -n "${TWELVE_R2_BASE_URL:-}" ]; then
    cp -f "$ROOT/pages_data.js" "$ROOT/docs/pages_data.js"
    "$ROOT/ocr_index.py" --ui-only --base-url "$TWELVE_R2_BASE_URL" --out "$ROOT/docs/index.html"
  fi
fi

if [[ "$PUBLISH" -eq 1 ]]; then
  echo "6/6 Publishing updated index to GitHub Pages..."
  if [ -d "$ROOT/ref" ]; then
    mkdir -p "$ROOT/docs/ref" && cp -R "$ROOT/ref/." "$ROOT/docs/ref/"
  fi
  git -C "$ROOT" add docs/index.html docs/app.js docs/pages_data.js docs/manifest.webmanifest docs/icon.svg docs/sw.js docs/ref
  if ! git -C "$ROOT" diff --cached --quiet; then
    git -C "$ROOT" commit -m "Update Twelve searchable archive index"
    git -C "$ROOT" push
    echo "GitHub Pages publish complete."
  else
    echo "No docs changes to commit."
  fi
fi
