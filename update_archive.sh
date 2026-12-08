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
cd /Users/cooleyo/Desktop/Twelve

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
/Users/cooleyo/Desktop/Twelve/embed_ocr_layer.py --volumes I II III --splits

echo "5/5 Syncing one-way to Google Drive..."
if [ -n "${TWELVE_R2_BASE_URL:-}" ]; then
  "$ROOT/ocr_index.py" --reclean --base-url "$TWELVE_R2_BASE_URL" --out "$ROOT/docs/index.html"
fi

if [ -n "${TWELVE_R2_BUCKET:-}" ]; then
  export RCLONE_CONFIG_R2_TYPE="s3"
  export RCLONE_CONFIG_R2_PROVIDER="Cloudflare"
  export RCLONE_CONFIG_R2_ACCESS_KEY_ID="$(security find-generic-password -a "$USER" -s "twelve-archive-r2-access-key-id" -w)"
  export RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="$(security find-generic-password -a "$USER" -s "twelve-archive-r2-secret-access-key" -w)"
  export RCLONE_CONFIG_R2_ENDPOINT="$(security find-generic-password -a "$USER" -s "twelve-archive-r2-endpoint" -w)"
  export RCLONE_CONFIG_R2_NO_CHECK_BUCKET="true"
  rclone sync "$ROOT/web_ready/searchable_volumes" "$TWELVE_R2_BUCKET/web_ready/searchable_volumes" --s3-no-check-bucket --progress
  rclone sync "$ROOT/web_ready/searchable_pdfs" "$TWELVE_R2_BUCKET/web_ready/searchable_pdfs" --s3-no-check-bucket --progress
fi

rsync -avh --progress \
  --exclude='.git/' \
  --exclude='.gitignore' \
  --exclude='.DS_Store' \
  /Users/cooleyo/Desktop/Twelve/ \
  "$TWELVE_GDRIVE_TARGET"

echo "Google Drive one-way push complete."

if [[ "${1:-}" == "--publish" ]]; then
  echo "6/6 Publishing updated index to GitHub Pages..."
  git -C "$ROOT" add docs/index.html docs/manifest.webmanifest docs/icon.svg docs/sw.js
  if ! git -C "$ROOT" diff --cached --quiet; then
    git -C "$ROOT" commit -m "Update Twelve searchable archive index"
    git -C "$ROOT" push
    echo "GitHub Pages publish complete."
  else
    echo "No docs changes to commit."
  fi
fi
