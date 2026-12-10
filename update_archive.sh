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

if [[ "$FAST" -eq 0 && "$UI_ONLY" -eq 0 ]]; then
  echo "1/4 Building numbered volumes & split PDFs..."
  ./build_global_archive.py

  echo "2/4 Generating SHA-256 integrity manifest..."
  ./verify_manifest.py

  echo "3/4 Rebuilding Master Archive Index (INDEX.md)..."
  ./build_index.py

  python3 "$ROOT/build_app.py"
  node --check "$ROOT/app.js"
  echo "4/4 Updating incremental Vision OCR & search.html..."
  ./ocr_index.py

  echo "4.2/5 Rebuilding offline lexicon (ref/dict.json)..."
  ./build_dictionary.py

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
    rclone sync "$ROOT/web_ready/searchable_volumes" "$TWELVE_R2_BUCKET/web_ready/searchable_volumes" --checksum --s3-no-check-bucket --header-upload "Cache-Control: public, max-age=31536000" --progress
    rclone sync "$ROOT/web_ready/searchable_pdfs" "$TWELVE_R2_BUCKET/web_ready/searchable_pdfs" --checksum --s3-no-check-bucket --header-upload "Cache-Control: public, max-age=31536000" --progress
  fi

  rsync -avh --delete --progress \
    --exclude='.git/' \
    --exclude='.gitignore' \
    --exclude='.DS_Store' \
    --exclude='.env' \
    --exclude='__pycache__/' \
    "$ROOT/" \
    "$TWELVE_GDRIVE_TARGET"

  echo "Google Drive one-way push complete."
elif [[ "$UI_ONLY" -eq 1 ]]; then
  echo "[--ui] Rebuilding lightweight UI shells (search.html + app.js + docs/)..."
  python3 "$ROOT/build_app.py"
  node --check "$ROOT/app.js"
  "$ROOT/ocr_index.py" --ui-only
  if [ -n "${TWELVE_R2_BASE_URL:-}" ]; then
    "$ROOT/ocr_index.py" --ui-only --base-url "$TWELVE_R2_BASE_URL" --out "$ROOT/docs/index.html"
  fi
else
  echo "[--fast] Verifying archive manifest, re-cleaning OCR & rebuilding UI..."
  python3 "$ROOT/verify_manifest.py" --verify
  python3 "$ROOT/build_app.py"
  node --check "$ROOT/app.js"
  "$ROOT/ocr_index.py" --reclean
  if [ -n "${TWELVE_R2_BASE_URL:-}" ]; then
    cp -f "$ROOT/pages_data.js" "$ROOT/docs/pages_data.js"
    "$ROOT/ocr_index.py" --ui-only --base-url "$TWELVE_R2_BASE_URL" --out "$ROOT/docs/index.html"
  fi
fi

if [[ "$PUBLISH" -eq 1 ]]; then
  echo "5.9/6 Running pre-publish integrity & browser UI checks..."
# Static cross-module scope lint: catch IIFE private variables referenced across src/*.js
python3 - <<'LINT_PY'
import re
from pathlib import Path

src_files = sorted(Path("src").glob("*.js"))
if src_files:
    declared = {}
    for f in src_files:
        txt = f.read_text(encoding="utf-8")
        # Collect module-top-level private bindings (2-space indented inside IIFE)
        for m in re.finditer(r"^  (?:let|const|var|function)\s+([A-Za-z_$][\w$]*)", txt, re.M):
            declared.setdefault(m.group(1), set()).add(f.name)

    # Ignore intentional globals and common loop/parameter/DOM helper names
    common_locals = {
        "PAGE_BY_G", "PAGES", "el", "btn", "box", "row", "div", "span", "item", "val", "res", "data",
        "err", "msg", "url", "key", "idx", "len", "out", "txt", "html", "css", "hits", "term", "t",
        "cfg", "opt", "opts", "map", "set", "arr", "list", "node", "rect", "p", "g"
    }

    errors = []
    for f in src_files:
        txt = f.read_text(encoding="utf-8")
        local_decls = set(re.findall(r"\b(?:let|const|var|function)\s+([A-Za-z_$][\w$]*)", txt))
        # Also include function parameter names so `(term) =>` or `function(t)` aren't flagged
        for params in re.findall(r"\(([^()]{1,120})\)\s*(?:=>|\{)", txt):
            for param in re.findall(r"\b([A-Za-z_$][\w$]*)\b", params):
                local_decls.add(param)
        for idx, line in enumerate(txt.splitlines(), 1):
            stripped = line.strip()
            if stripped.startswith("//") or stripped.startswith("/*") or stripped.startswith("*"):
                continue
            # Strip string literals & typeof safety checks (e.g. typeof fn === "function")
            cleaned = re.sub(r'(["\x27`])(?:\\.|(?!\1).)*\1', '""', line)
            cleaned = re.sub(r'\btypeof\s+[A-Za-z_$][\w$]*\b', '""', cleaned)
            for var, owners in declared.items():
                if var in common_locals or f.name in owners or var in local_decls:
                    continue
                # Match standalone identifier not preceded by '.' or object-key ':'
                for m in re.finditer(rf"(?<![.\w$]){re.escape(var)}\b(?!\s*:)", cleaned):
                    errors.append(f"{f.name}:{idx}: references private var '{var}' declared in {sorted(owners)}")
                    break

    if errors:
        raise SystemExit("Cross-module scope lint failed:\n  " + "\n  ".join(errors))
    for f in src_files:
        if f.name == "03_drawer_and_fixes.js":
            continue
        for idx, line in enumerate(f.read_text(encoding="utf-8").splitlines(), 1):
            if re.search(r"\bwindow\.openPeekDrawer\s*=(?!=)", line):
                errors.append(f"{f.name}:{idx}: monkey-patches window.openPeekDrawer (use twelve:pagechange event instead)")

    if errors:
        raise SystemExit("Cross-module scope lint failed:\n  " + "\n  ".join(errors))
    print(f"Cross-module scope lint passed across {len(src_files)} modules (0 cross-module leaks, 0 monkey-patches).")
LINT_PY

  python3 "$ROOT/test_ui.py"
  cp -f "$ROOT/app.js" "$ROOT/docs/app.js"
  [ -f "$ROOT/sw.js" ] && cp -f "$ROOT/sw.js" "$ROOT/docs/sw.js"
  [ -f "$ROOT/manifest.webmanifest" ] && cp -f "$ROOT/manifest.webmanifest" "$ROOT/docs/manifest.webmanifest"
  [ -f "$ROOT/icon.svg" ] && cp -f "$ROOT/icon.svg" "$ROOT/docs/icon.svg"
  for req_file in docs/index.html docs/app.js docs/pages_data.js docs/manifest.webmanifest docs/icon.svg docs/sw.js; do
    if [ ! -s "$ROOT/$req_file" ]; then
      echo "ERROR: Missing or empty required publish artifact: $req_file" >&2
      exit 1
    fi
  done
  cmp -s "$ROOT/app.js" "$ROOT/docs/app.js" || { echo "ERROR: docs/app.js out of sync with app.js" >&2; exit 1; }
  ROOT_DIR="$ROOT" python3 - <<'PY_VERIFY'
import os
from pathlib import Path
pd = (Path(os.environ["ROOT_DIR"]) / "docs/pages_data.js").read_text()
assert "PAGES =" in pd and len(pd) > 1_000_000, "docs/pages_data.js failed sanity check"
print(f"Pre-publish check passed (docs/pages_data.js = {len(pd):,} bytes).")
PY_VERIFY
  echo "6/6 Publishing updated index to GitHub Pages..."
  cp -f "$ROOT/app.js" "$ROOT/docs/app.js"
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
