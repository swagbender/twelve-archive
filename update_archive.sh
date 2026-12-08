#!/usr/bin/env zsh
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
