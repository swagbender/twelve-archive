#!/usr/bin/env zsh
zmodload zsh/datetime
UP12_START_TS=$EPOCHREALTIME
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export ROOT="${0:A:h}"
if [ -f "$ROOT/.env" ]; then
  set -a
  source "$ROOT/.env"
  set +a
fi
: "${TWELVE_GDRIVE_TARGET:?Set TWELVE_GDRIVE_TARGET in .env or your shell environment}"
set -euo pipefail
cd "$ROOT"
zsh -n "$ROOT/update_archive.sh"
python3 -m py_compile "$ROOT/ocr_index.py" "$ROOT/build_app.py" "$ROOT/test_ui.py" "$ROOT/tools/"*.py
# Pre-build syntax gate for src/*.js
for _js in "$ROOT/src/"*.js; do
  node --check "$_js" || { echo "Syntax check failed: $_js" >&2; exit 1; }
done

FAST=0
SKIP_TESTS=0
UI_ONLY=0
PUBLISH=0
VERBOSE="${TWELVE_VERBOSE:-0}"
for arg in "$@"; do
  case "$arg" in
    --fast) FAST=1 ;;
    --ui|--ui-only) UI_ONLY=1 ;;
    --publish) PUBLISH=1 ;;
    --skip-tests) SKIP_TESTS=1 ;;
    -v|--verbose) VERBOSE=1 ;;
    *) echo "Unknown flag: $arg (supported: --fast, --ui, --publish, --skip-tests, -v/--verbose)" >&2; exit 1 ;;
  esac
done
export TWELVE_VERBOSE="$VERBOSE"

_TWELVE_STEP_LOG=$(mktemp -t twelve_build.XXXXXX)
trap 'rm -f "$_TWELVE_STEP_LOG"' EXIT

_twelve_progress() {
  local pct="$1" label="$2"
  [ "$VERBOSE" -eq 1 ] && return 0
  python3 - "$pct" "$label" "${UP12_START_TS:-}" <<'BAR_PY'
import sys, time
pct = max(0, min(100, int(sys.argv[1])))
label = sys.argv[2]
start_arg = sys.argv[3] if len(sys.argv) > 3 else ""
filled = round(20 * pct / 100)
bar = "█" * filled + "░" * (20 - filled)
eta_str = ""
def _fmt(sec):
    s = int(round(sec))
    return f"{s // 60}m {s % 60:02d}s" if s >= 60 else f"{s}s"

if 0 < pct < 100 and start_arg:
    try:
        elapsed = max(0.0, time.time() - float(start_arg))
        if elapsed >= 1.0:
            rem = elapsed * (100 - pct) / pct
            eta_str = f"  {_fmt(elapsed)} elapsed  ETA ~{_fmt(rem)}"
        else:
            eta_str = f"  {_fmt(elapsed)} elapsed"
    except ValueError:
        pass
sys.stdout.write(f"\r\033[K[{bar}] {pct:3d}%{eta_str}  {label}")
sys.stdout.flush()
BAR_PY
}

_twelve_run() {
  local pct="$1" label="$2"
  shift 2
  if [ "$VERBOSE" -eq 1 ]; then
    "$@"
    return $?
  fi
  _twelve_progress "$pct" "$label"
  if ! "$@" >"$_TWELVE_STEP_LOG" 2>&1; then
    printf "\r\033[K[FAIL %s%%] %s\n" "$pct" "$label" >&2
    cat "$_TWELVE_STEP_LOG" >&2
    if command -v pbcopy >/dev/null 2>&1; then
      { printf "[FAIL %s%%] %s\n\n" "$pct" "$label"; cat "$_TWELVE_STEP_LOG"; } | pbcopy
      echo "(Error copied to clipboard — Cmd+V to paste)" >&2
    fi
    return 1
  fi
  _twelve_progress 100 "$label"
  echo ""
}


run_highlights_extractor_if_changed() {
  local stamp="$HOME/.cache/twelve/highlights_extract.stamp"
  local fp
  fp=$(python3 - <<'FP_PY'
import hashlib, os
from pathlib import Path

root = Path(os.environ["ROOT"])
cache = Path.home() / ".cache/twelve"
db = cache / "twelve_search.db"
h = hashlib.sha256()
astamp = cache / "archive_build.stamp"
if astamp.exists():
    h.update(astamp.read_bytes())
if db.exists():
    import sqlite3
    with sqlite3.connect(f"file:{db}?mode=ro", uri=True) as conn:
        row = conn.execute(
            "SELECT COUNT(*), COALESCE(MAX(updated_at),''), COALESCE(SUM(LENGTH(ocr_text)),0), COALESCE(SUM(LENGTH(boxes_json)),0) FROM pages"
        ).fetchone()
    h.update(f"db:{row[0]}:{row[1]}:{row[2]}:{row[3]}".encode())
for rel in ["data/ocr_fixes.json", "tools/extract_highlights.py"]:
    p = root / rel
    if p.exists():
        h.update(rel.encode())
        h.update(p.read_bytes())
print(h.hexdigest())
FP_PY
)
  if [[ -f "$stamp" && -f "$ROOT/src/00_highlights_data.js" && "$(cat "$stamp")" == "$fp" ]]; then
    echo "Highlighted passages unchanged — skipped scan."
    return 0
  fi
  python3 "$ROOT/tools/extract_highlights.py"
  mkdir -p "$(dirname "$stamp")"
  printf '%s' "$fp" > "$stamp"
}

run_meta_extractors_if_changed() {
  local stamp="$HOME/.cache/twelve/meta_extract.stamp"
  local fp
  fp=$(python3 - <<'FP_PY'
import hashlib, os
from pathlib import Path

root = Path(os.environ["ROOT"])
db = Path.home() / ".cache/twelve/twelve_search.db"
h = hashlib.sha256()
if db.exists():
    import sqlite3
    with sqlite3.connect(f"file:{db}?mode=ro", uri=True) as conn:
        row = conn.execute(
            "SELECT COUNT(*), COALESCE(MAX(updated_at),''), COALESCE(SUM(LENGTH(ocr_text)),0), COALESCE(SUM(LENGTH(boxes_json)),0) FROM pages"
        ).fetchone()
    h.update(f"db:{row[0]}:{row[1]}:{row[2]}:{row[3]}".encode())
for rel in ["tools/extract_authors.py", "tools/extract_figures.py", "tools/extract_themes.py", "tools/extract_dates.py"]:
    p = root / rel
    if p.exists():
        h.update(rel.encode())
        h.update(p.read_bytes())
outputs_ok = all((root / out).exists() for out in ["authors_data.js", "src/00_figures_data.js", "src/00_themes_data.js", "src/00_page_meta.js", "src/00_resonance_data.js"])
print(h.hexdigest() if outputs_ok else "MISSING")
FP_PY
)
  if [ "$fp" != "MISSING" ] && [ -f "$stamp" ] && [ "$(cat "$stamp")" = "$fp" ]; then
    echo "Authors, themes & dates unchanged — skipped re-extraction."
  else
    python3 "$ROOT/tools/extract_authors.py"
    python3 "$ROOT/tools/extract_figures.py"
    python3 "$ROOT/tools/extract_themes.py"
  python3 "$ROOT/tools/build_resonance.py"
    python3 "$ROOT/tools/extract_dates.py"
    mkdir -p "$(dirname "$stamp")"
    printf '%s' "$fp" > "$stamp"
  fi
}

if [[ "$FAST" -eq 0 && "$UI_ONLY" -eq 0 ]]; then
  ARCHIVE_STAMP="$HOME/.cache/twelve/archive_build.stamp"
  ARCHIVE_FP=$(python3 - <<'ARC_PY'
import hashlib, os
from pathlib import Path

root = Path(os.environ["ROOT"])
h = hashlib.sha256()
origs = sorted((root / "Originals").glob("*.pdf"))
if not origs:
    print("MISSING")
    raise SystemExit(0)
for p in origs:
    st = p.stat()
    h.update(f"orig:{p.name}:{st.st_size}:{st.st_mtime_ns}".encode())
for rel in ["tools/build_global_archive.py", "tools/verify_manifest.py", "tools/build_index.py"]:
    p = root / rel
    if p.exists():
        h.update(rel.encode())
        h.update(p.read_bytes())

num_vols = list((root / "numbered_originals").glob("*.pdf"))
num_splits = list((root / "web_ready/numbered_pdfs").glob("**/*.pdf"))
outputs_ok = (
    (root / "manifest.json").exists()
    and (root / "INDEX.md").exists()
    and len(num_vols) == len(origs)
    and len(num_splits) >= 36
)
print(h.hexdigest() if outputs_ok else "MISSING")
ARC_PY
)
  if [ "$ARCHIVE_FP" != "MISSING" ] && [ -f "$ARCHIVE_STAMP" ] && [ "$(cat "$ARCHIVE_STAMP")" = "$ARCHIVE_FP" ]; then
    echo "1–3/4 Originals, numbered volumes & INDEX.md unchanged — skipped rebuild."
  else
    echo "1/4 Building numbered volumes & split PDFs..."
    ./tools/build_global_archive.py

    echo "2/4 Generating SHA-256 integrity manifest..."
    ./tools/verify_manifest.py

    echo "3/4 Rebuilding Master Archive Index (INDEX.md)..."
    ./tools/build_index.py

    mkdir -p "$(dirname "$ARCHIVE_STAMP")"
    printf '%s' "$ARCHIVE_FP" > "$ARCHIVE_STAMP"
  fi

  run_meta_extractors_if_changed
run_highlights_extractor_if_changed
  python3 "$ROOT/tools/build_changelog.py" && "$ROOT/build_app.py"
  node --check "$ROOT/app.js"
  echo "4/4 Updating incremental Vision OCR & index.html..."
  ./ocr_index.py

  DICT_STAMP="$HOME/.cache/twelve/dict_build.stamp"
  DICT_FP=$(python3 - <<'DICT_PY'
import hashlib, os
from pathlib import Path
root = Path(os.environ["ROOT"])
db = Path.home() / ".cache/twelve/twelve_search.db"
h = hashlib.sha256()
if db.exists():
    import sqlite3
    with sqlite3.connect(f"file:{db}?mode=ro", uri=True) as conn:
        row = conn.execute(
            "SELECT COUNT(*), COALESCE(MAX(updated_at),''), COALESCE(SUM(LENGTH(ocr_text)),0), COALESCE(SUM(LENGTH(boxes_json)),0) FROM pages"
        ).fetchone()
    h.update(f"db:{row[0]}:{row[1]}:{row[2]}:{row[3]}".encode())
for rel in ["data/ocr_fixes.json", "tools/build_dictionary.py"]:
    p = root / rel
    if p.exists():
        h.update(p.read_bytes())
ok = (root / "ref/dict.json").exists() and (root / "docs/ref/dict.json").exists()
print(h.hexdigest() if ok else "MISSING")
DICT_PY
)
  if [ "$DICT_FP" != "MISSING" ] && [ -f "$DICT_STAMP" ] && [ "$(cat "$DICT_STAMP")" = "$DICT_FP" ]; then
    echo "4.2/5 Offline lexicon (ref/dict.json) unchanged — skipped."
  else
    echo "4.2/5 Rebuilding offline lexicon (ref/dict.json)..."
    ./tools/build_dictionary.py
    mkdir -p "$(dirname "$DICT_STAMP")"
    printf '%s' "$DICT_FP" > "$DICT_STAMP"
  fi

  echo "All 4 stages complete."

  SEARCH_PDF_STAMP="$HOME/.cache/twelve/searchable_pdfs.stamp"
  SEARCH_PDF_FP=$(python3 - <<'SPDF_PY'
import hashlib, os
from pathlib import Path

root = Path(os.environ["ROOT"])
db = Path.home() / ".cache/twelve/twelve_search.db"
arc_stamp = Path.home() / ".cache/twelve/archive_build.stamp"
h = hashlib.sha256()
if arc_stamp.exists():
    h.update(arc_stamp.read_bytes())
if db.exists():
    import sqlite3
    with sqlite3.connect(f"file:{db}?mode=ro", uri=True) as conn:
        row = conn.execute(
            "SELECT COUNT(*), COALESCE(MAX(updated_at),''), COALESCE(SUM(LENGTH(ocr_text)),0), COALESCE(SUM(LENGTH(boxes_json)),0) FROM pages"
        ).fetchone()
    h.update(f"db:{row[0]}:{row[1]}:{row[2]}:{row[3]}".encode())
for rel in ["data/ocr_fixes.json", "tools/embed_ocr_layer.py"]:
    p = root / rel
    if p.exists():
        h.update(rel.encode())
        h.update(p.read_bytes())

s_vols = list((root / "web_ready/searchable_volumes").glob("*.pdf"))
s_splits = list((root / "web_ready/searchable_pdfs").glob("**/*.pdf"))
outputs_ok = len(s_vols) == 3 and len(s_splits) >= 36
print(h.hexdigest() if outputs_ok else "MISSING")
SPDF_PY
)
  if [ "$SEARCH_PDF_FP" != "MISSING" ] && [ -f "$SEARCH_PDF_STAMP" ] && [ "$(cat "$SEARCH_PDF_STAMP")" = "$SEARCH_PDF_FP" ]; then
    echo "4.5–4.6/5 Searchable OCR PDFs & Fast Web View linearization unchanged — skipped."
  else
    echo "4.5/5 Embedding coordinate-aligned OCR text layer into searchable volumes..."
    "$ROOT/tools/embed_ocr_layer.py" --volumes I II III --splits
  python3 "$ROOT/tools/sync_split_meta.py"
    if command -v qpdf >/dev/null 2>&1; then
      echo "4.6/5 Linearizing PDFs for Fast Web View (qpdf)..."
      python3 - <<'PY_LIN'
import os, subprocess
from pathlib import Path

root = Path(os.environ.get("ROOT", ".")) / "web_ready"
pdfs = sorted(root.glob("searchable_volumes/*.pdf")) + sorted(root.glob("searchable_pdfs/**/*.pdf"))
for p in pdfs:
    tmp = p.with_suffix(".lin.pdf")
    subprocess.run(["qpdf", "--linearize", str(p), str(tmp)], check=True)
    tmp.replace(p)
print(f"Linearized {len(pdfs)} PDFs.")
PY_LIN
    fi
    mkdir -p "$(dirname "$SEARCH_PDF_STAMP")"
    printf '%s' "$SEARCH_PDF_FP" > "$SEARCH_PDF_STAMP"
  fi

  echo "5/5 Syncing R2 and one-way to Google Drive..."
  if [ -n "${TWELVE_R2_BASE_URL:-}" ]; then
    if [ -f "$ROOT/pages_data.js" ] && ! cmp -s "$ROOT/pages_data.js" "$ROOT/docs/pages_data.js"; then
      cp -f "$ROOT/pages_data.js" "$ROOT/docs/pages_data.js"
    fi
    "$ROOT/ocr_index.py" --ui-only
    "$ROOT/ocr_index.py" --ui-only --base-url "$TWELVE_R2_BASE_URL" --out "$ROOT/docs/index.html"
    mkdir -p "$ROOT/docs/vendor/pdfjs" && cp -f "$ROOT/vendor/pdfjs/"* "$ROOT/docs/vendor/pdfjs/"
  fi

  if [ -n "${TWELVE_R2_BUCKET:-}" ]; then
    R2_STAMP="$HOME/.cache/twelve/r2_sync.stamp"
    if [ -f "$SEARCH_PDF_STAMP" ] && [ -f "$R2_STAMP" ] && [ "$(cat "$R2_STAMP")" = "$(cat "$SEARCH_PDF_STAMP")" ]; then
      echo "Cloudflare R2 searchable PDFs unchanged — skipped rclone sync."
    else
      export RCLONE_CONFIG_R2_TYPE="s3"
      export RCLONE_CONFIG_R2_PROVIDER="Cloudflare"
      export RCLONE_CONFIG_R2_ACCESS_KEY_ID="$(security find-generic-password -a "$USER" -s "twelve-archive-r2-access-key-id" -w)"
      export RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="$(security find-generic-password -a "$USER" -s "twelve-archive-r2-secret-access-key" -w)"
      export RCLONE_CONFIG_R2_ENDPOINT="$(security find-generic-password -a "$USER" -s "twelve-archive-r2-endpoint" -w)"
      export RCLONE_CONFIG_R2_NO_CHECK_BUCKET="true"
      rclone sync "$ROOT/web_ready/searchable_volumes" "$TWELVE_R2_BUCKET/web_ready/searchable_volumes" --checksum --s3-no-check-bucket --contimeout 15s --timeout 30s --low-level-retries 2 --retries 2 --header-upload "Cache-Control: public, max-age=31536000" --progress
      rclone sync "$ROOT/web_ready/searchable_pdfs" "$TWELVE_R2_BUCKET/web_ready/searchable_pdfs" --checksum --s3-no-check-bucket --contimeout 15s --timeout 30s --low-level-retries 2 --retries 2 --header-upload "Cache-Control: public, max-age=31536000" --progress
      cp -f "$SEARCH_PDF_STAMP" "$R2_STAMP"
    fi
  fi

  GDRIVE_PDF_STAMP="$HOME/.cache/twelve/gdrive_pdfs.stamp"
  RSYNC_PDF_EXCLUDES=()
  if [ -f "$SEARCH_PDF_STAMP" ] && [ -f "$GDRIVE_PDF_STAMP" ] && [ "$(cat "$GDRIVE_PDF_STAMP")" = "$(cat "$SEARCH_PDF_STAMP")" ]; then
    echo "Google Drive PDF directories unchanged — excluding numbered_originals/ and web_ready/ from rsync scan."
    RSYNC_PDF_EXCLUDES=(--exclude='numbered_originals/' --exclude='web_ready/')
  fi

  rsync -avh --inplace --delete-before --progress \
    --exclude='.git/' \
    --exclude='.gitignore' \
    --exclude='.DS_Store' \
    --exclude='.env' \
    --exclude='__pycache__/' \
    "${RSYNC_PDF_EXCLUDES[@]}" \
    "$ROOT/" \
    "$TWELVE_GDRIVE_TARGET"

  if [ -f "$SEARCH_PDF_STAMP" ]; then
    cp -f "$SEARCH_PDF_STAMP" "$GDRIVE_PDF_STAMP"
  fi

  echo "Google Drive one-way push complete."
elif [[ "$UI_ONLY" -eq 1 ]]; then
  echo "[--ui] Rebuilding lightweight UI shells (index.html + app.js + docs/)..."
  run_meta_extractors_if_changed
  python3 "$ROOT/tools/build_changelog.py"
  python3 "$ROOT/build_app.py"
  node --check "$ROOT/app.js"
  "$ROOT/ocr_index.py" --ui-only
  if [ -n "${TWELVE_R2_BASE_URL:-}" ]; then
    if [ -f "$ROOT/pages_data.js" ] && ! cmp -s "$ROOT/pages_data.js" "$ROOT/docs/pages_data.js"; then
      cp -f "$ROOT/pages_data.js" "$ROOT/docs/pages_data.js"
    fi
    "$ROOT/ocr_index.py" --ui-only --base-url "$TWELVE_R2_BASE_URL" --out "$ROOT/docs/index.html"
  fi
else
  [ "$VERBOSE" -eq 1 ] && echo "[--fast] Rebuilding UI (skipping unchanged OCR & metadata extractors)..."
  _twelve_run 10 "Verifying archive manifest..." python3 "$ROOT/tools/verify_manifest.py" --verify
  _twelve_run 20 "Checking metadata extractors..." run_meta_extractors_if_changed
  _twelve_run 30 "Building changelog & app.js..." bash -c 'python3 "$ROOT/tools/build_changelog.py" && python3 "$ROOT/build_app.py" && node --check "$ROOT/app.js"'
  RECLEAN_STAMP="$HOME/.cache/twelve/reclean.stamp"
  RECLEAN_FP=$(python3 - <<'REC_PY'
import hashlib, os
from pathlib import Path

root = Path(os.environ["ROOT"])
db = Path.home() / ".cache/twelve/twelve_search.db"
h = hashlib.sha256()
if db.exists():
    import sqlite3
    with sqlite3.connect(f"file:{db}?mode=ro", uri=True) as conn:
        row = conn.execute(
            "SELECT COUNT(*), COALESCE(MAX(updated_at),''), COALESCE(SUM(LENGTH(ocr_text)),0), COALESCE(SUM(LENGTH(boxes_json)),0) FROM pages"
        ).fetchone()
    h.update(f"db:{row[0]}:{row[1]}:{row[2]}:{row[3]}".encode())
for rel in ["data/ocr_fixes.json", "data/vlm_overrides.json"]:
    f = root / rel
    if f.exists():
        h.update(rel.encode())
        h.update(f.read_bytes())
ok = (root / "pages_data.js").exists() and (root / "index.html").exists()
print(h.hexdigest() if ok else "MISSING")
REC_PY
)
  if [ "$RECLEAN_FP" != "MISSING" ] && [ -f "$RECLEAN_STAMP" ] && [ "$(cat "$RECLEAN_STAMP")" = "$RECLEAN_FP" ]; then
    _twelve_run 45 "Rebuilding UI shell (index.html)..." "$ROOT/ocr_index.py" --ui-only
  else
    _twelve_run 45 "Applying OCR/VLM overrides (--reclean)..." "$ROOT/ocr_index.py" --reclean
    _twelve_run 48 "Rebuilding UI shell (index.html)..." "$ROOT/ocr_index.py" --ui-only
    mkdir -p "$(dirname "$RECLEAN_STAMP")"
    printf '%s' "$RECLEAN_FP" > "$RECLEAN_STAMP"
  fi
  if [ -n "${TWELVE_R2_BASE_URL:-}" ]; then
    if [ -f "$ROOT/pages_data.js" ] && ! cmp -s "$ROOT/pages_data.js" "$ROOT/docs/pages_data.js"; then
      cp -f "$ROOT/pages_data.js" "$ROOT/docs/pages_data.js"
    fi
    _twelve_run 55 "Syncing GitHub Pages shell (docs/index.html)..." "$ROOT/ocr_index.py" --ui-only --base-url "$TWELVE_R2_BASE_URL" --out "$ROOT/docs/index.html"
  fi
fi

[ -f "$ROOT/index.html" ] && cp -f "$ROOT/index.html" "$ROOT/search.html"

if [[ "$PUBLISH" -eq 1 ]]; then
  if [ -f "$ROOT/pages_data.js" ] && [ -d "$ROOT/docs" ] && ! cmp -s "$ROOT/pages_data.js" "$ROOT/docs/pages_data.js"; then
    cp -f "$ROOT/pages_data.js" "$ROOT/docs/pages_data.js"
  fi
_PUB_T0=$SECONDS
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

    # Only true cross-module shared globals belong here
    allowed_shared_globals = {"PAGE_BY_G", "PAGES"}

    def strip_strings_and_comments(code):
        out = []
        i, n = 0, len(code)
        prev_sig = ""
        tpl_brace_stack = []  # Tracks open '{' depth inside active `${...}` template expressions

        def read_template_text():
            nonlocal i, prev_sig
            while i < n:
                ch = code[i]
                if ch == "\\":
                    i += 2
                    continue
                if ch == "`":
                    i += 1
                    prev_sig = "`"
                    return
                if ch == "$" and i + 1 < n and code[i + 1] == "{":
                    i += 2
                    out.append(" ")
                    tpl_brace_stack.append(1)
                    prev_sig = "{"
                    return
                if ch == "\n":
                    out.append("\n")
                i += 1

        while i < n:
            ch = code[i]
            nxt = code[i + 1] if i + 1 < n else ""
            # Line comment
            if ch == "/" and nxt == "/":
                while i < n and code[i] != "\n":
                    i += 1
                continue
            # Block comment
            if ch == "/" and nxt == "*":
                i += 2
                while i < n and not (code[i] == "*" and i + 1 < n and code[i + 1] == "/"):
                    if code[i] == "\n":
                        out.append("\n")
                    i += 1
                i += 2
                continue
            # Single/double quoted strings
            if ch in ("'", '"'):
                quote = ch
                out.append(" ")
                i += 1
                while i < n and code[i] != quote:
                    if code[i] == "\\":
                        i += 2
                        continue
                    if code[i] == "\n":
                        out.append("\n")
                    i += 1
                i += 1
                prev_sig = quote
                continue
            # Template literal start
            if ch == "`":
                out.append(" ")
                i += 1
                read_template_text()
                continue
            # Track braces inside active template expressions `${...}`
            if tpl_brace_stack:
                if ch == "{":
                    tpl_brace_stack[-1] += 1
                elif ch == "}":
                    tpl_brace_stack[-1] -= 1
                    if tpl_brace_stack[-1] == 0:
                        tpl_brace_stack.pop()
                        out.append(" ")
                        i += 1
                        read_template_text()
                        continue
            # Regex literal heuristic
            if ch == "/" and prev_sig in ("", "(", ",", "=", ":", "[", "!", "&", "|", "?", "{", "}", ";", "\n"):
                j = i + 1
                in_cls = False
                valid_re = False
                while j < n and code[j] != "\n":
                    if code[j] == "\\":
                        j += 2
                        continue
                    if code[j] == "[":
                        in_cls = True
                    elif code[j] == "]":
                        in_cls = False
                    elif code[j] == "/" and not in_cls:
                        valid_re = True
                        break
                    j += 1
                if valid_re and j > i + 1:
                    out.append(" ")
                    i = j + 1
                    while i < n and code[i].isalpha():
                        i += 1
                    prev_sig = "/"
                    continue
            out.append(ch)
            if not ch.isspace():
                prev_sig = ch
            elif ch == "\n":
                prev_sig = "\n"
            i += 1
        return "".join(out)

    errors = []
    for f in src_files:
        raw_txt = f.read_text(encoding="utf-8")
        clean_txt = strip_strings_and_comments(raw_txt)
        local_decls = set(re.findall(r"\b(?:let|const|var|function)\s+([A-Za-z_$][\w$]*)", clean_txt))
        local_decls.update(re.findall(r"\bcatch\s*\(\s*([A-Za-z_$][\w$]*)\s*\)", clean_txt))
        local_decls.update(re.findall(r"\b([A-Za-z_$][\w$]*)\s*=>", clean_txt))
        for params in re.findall(r"\(([^()]{1,160})\)\s*=>", clean_txt):
            for p_tok in re.findall(r"\b([A-Za-z_$][\w$]*)\b", params):
                local_decls.add(p_tok)
        for fn_params in re.findall(r"\bfunction(?:\s+[A-Za-z_$][\w$]*)?\s*\(([^()]{1,200})\)", clean_txt):
            for p_tok in re.findall(r"\b([A-Za-z_$][\w$]*)\b", fn_params):
                local_decls.add(p_tok)

        for lineno, line in enumerate(clean_txt.splitlines(), 1):
            no_props = re.sub(r"\.[A-Za-z_$][\w$]*", "", line)
            no_obj_keys = re.sub(r"\b([A-Za-z_$][\w$]*)\s*:", "", no_props)
            for tok in re.findall(r"\b([A-Za-z_$][\w$]*)\b", no_obj_keys):
                if tok in declared and f.name not in declared[tok] and tok not in local_decls and tok not in allowed_shared_globals:
                    errors.append(f"  {f.name}:{lineno}: references private var '{tok}' declared in {sorted(declared[tok])}")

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

  if [ "$SKIP_TESTS" -eq 1 ]; then
    echo "[--skip-tests] Skipping Playwright browser suite (text/data-only update)."
  else
    _twelve_progress 65 "Running Playwright browser suite (test_ui.py)..."
    echo ""
    python3 -u - "$ROOT/test_ui.py" <<'TEST_ETA_PY'
import re, subprocess, sys, time

t0 = time.time()
proc = subprocess.Popen(
    [sys.executable, "-u", sys.argv[1]],
    stdout=subprocess.PIPE,
    stderr=subprocess.STDOUT,
    text=True,
    bufsize=1,
)
pat = re.compile(r"\b(\d+)\s*/\s*(\d+)\b")
for line in proc.stdout:
    line = line.rstrip("\n")
    m = pat.search(line)
    if m:
        cur, total = int(m.group(1)), int(m.group(2))
        if 0 < cur < total:
            elapsed = time.time() - t0
            rem = elapsed * (total - cur) / cur
            e_s = int(round(elapsed))
            r_s = int(round(rem))
            el_str = f"{e_s // 60}m {e_s % 60:02d}s" if e_s >= 60 else f"{e_s}s"
            eta_str = f"{r_s // 60}m {r_s % 60:02d}s" if r_s >= 60 else f"{r_s}s"
            print(f"{line}  [{el_str} elapsed | ETA ~{eta_str}]", flush=True)
            continue
    print(line, flush=True)
sys.exit(proc.wait())
TEST_ETA_PY
  fi
  cp -f "$ROOT/app.js" "$ROOT/docs/app.js" && cp -f "$ROOT/sw.js" "$ROOT/docs/sw.js"
  [ -f "$ROOT/sw.js" ] && cp -f "$ROOT/sw.js" "$ROOT/docs/sw.js"
  [ -f "$ROOT/manifest.webmanifest" ] && cp -f "$ROOT/manifest.webmanifest" "$ROOT/docs/manifest.webmanifest"
  [ -f "$ROOT/icon.svg" ] && cp -f "$ROOT/icon.svg" "$ROOT/docs/icon.svg"
  for req_file in docs/index.html docs/robots.txt docs/app.js docs/pages_data.js docs/manifest.webmanifest docs/icon.svg docs/sw.js docs/offline_manifest.json; do
    if [ ! -s "$ROOT/$req_file" ]; then
      echo "ERROR: Missing or empty required publish artifact: $req_file" >&2
      exit 1
    fi
  done
  cmp -s "$ROOT/app.js" "$ROOT/docs/app.js" || { echo "ERROR: docs/app.js out of sync with app.js" >&2; exit 1; }
  cmp -s "$ROOT/pages_data.js" "$ROOT/docs/pages_data.js" || { echo "ERROR: docs/pages_data.js out of sync with pages_data.js" >&2; exit 1; }
  ROOT_DIR="$ROOT" python3 - <<'PY_VERIFY'
import hashlib, json, os, re
from pathlib import Path

root = Path(os.environ["ROOT_DIR"])
pd_bytes = (root / "docs/pages_data.js").read_bytes()
pd = pd_bytes.decode("utf-8")
assert "PAGES =" in pd and len(pd) > 1_000_000, "docs/pages_data.js failed sanity check"

manifest_path = root / "manifest.json"
if manifest_path.exists():
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    expected_pages = int(
        manifest.get("grand_total_pages")
        or manifest.get("total_pages")
        or manifest.get("page_count")
        or manifest.get("pages")
        or (sum(int(v.get("pages") or v.get("page_count") or 0) for v in manifest.get("volumes", [])) if isinstance(manifest.get("volumes"), list) else 0)
        or (len(manifest["entries"]) if isinstance(manifest.get("entries"), list) else 0)
        or 0
    )
    actual_pages = len(re.findall(r'"g":\s*\d+', pd))
    assert expected_pages > 0 and actual_pages == expected_pages, (
        f"Page count mismatch: docs/pages_data.js has {actual_pages}, manifest.json expects {expected_pages}"
    )

vlm_path = root / "data/vlm_overrides.json"
if vlm_path.exists():
    vlm_data = json.loads(vlm_path.read_text(encoding="utf-8"))
    assert len(vlm_data) >= 9000, f"Refusing publish: data/vlm_overrides.json only has {len(vlm_data)} entries"

app_h = hashlib.sha256((root / "docs/app.js").read_bytes()).hexdigest()[:8]
pd_h = hashlib.sha256(pd_bytes).hexdigest()[:8]
for html_rel in ["index.html", "docs/index.html"]:
    html = (root / html_rel).read_text(encoding="utf-8")
    assert f"app.js?v={app_h}" in html, f"{html_rel} missing app.js?v={app_h}"
    assert f"pages_data.js?v={pd_h}" in html, f"{html_rel} missing pages_data.js?v={pd_h}"

print(f"Pre-publish check passed (docs/pages_data.js = {len(pd):,} bytes, app={app_h}, pages_data={pd_h}).")
PY_VERIFY
  echo "[timing] 5.9/6 pre-publish checks: $((SECONDS - _PUB_T0))s"
  _PUB_T1=$SECONDS
  echo "6/6 Publishing updated index to GitHub Pages..."
  python3 "$ROOT/tools/verify_archive.py"
  python3 "$ROOT/tools/build_changelog.py" --stamp-publish
  python3 "$ROOT/build_app.py"
  "$ROOT/ocr_index.py" --ui-only
  [ -f "$ROOT/index.html" ] && cp -f "$ROOT/index.html" "$ROOT/search.html"
  if [ -n "${TWELVE_R2_BASE_URL:-}" ]; then
    "$ROOT/ocr_index.py" --ui-only --base-url "$TWELVE_R2_BASE_URL" --out "$ROOT/docs/index.html"
    grep -Fq "$TWELVE_R2_BASE_URL" "$ROOT/docs/index.html" || { echo "ERROR: docs/index.html missing TWELVE_R2_BASE_URL" >&2; exit 1; }
    if [ -n "${TWELVE_R2_BUCKET:-}" ] && command -v rclone >/dev/null 2>&1; then
      if [ -z "${RCLONE_CONFIG_R2_ACCESS_KEY_ID:-}" ]; then
        export RCLONE_CONFIG_R2_TYPE="s3"
        export RCLONE_CONFIG_R2_PROVIDER="Cloudflare"
        export RCLONE_CONFIG_R2_ACCESS_KEY_ID="$(security find-generic-password -a "$USER" -s "twelve-archive-r2-access-key-id" -w)"
        export RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="$(security find-generic-password -a "$USER" -s "twelve-archive-r2-secret-access-key" -w)"
        export RCLONE_CONFIG_R2_ENDPOINT="$(security find-generic-password -a "$USER" -s "twelve-archive-r2-endpoint" -w)"
        export RCLONE_CONFIG_R2_NO_CHECK_BUCKET="true"
      fi
      PD_HASH=$(shasum -a 256 "$ROOT/docs/pages_data.js" | cut -c1-8)
      APP_HASH=$(shasum -a 256 "$ROOT/docs/app.js" | cut -c1-8)
      R2_BASE="${TWELVE_R2_BASE_URL%/}"
      _R2_T0=$SECONDS
      if ! rclone lsf "$TWELVE_R2_BUCKET/assets/pages_data.${PD_HASH}.js" --s3-no-check-bucket --contimeout 15s --timeout 30s --low-level-retries 2 --retries 2 2>/dev/null | grep -Fq "pages_data.${PD_HASH}.js"; then
        rclone copyto "$ROOT/docs/pages_data.js" "$TWELVE_R2_BUCKET/assets/pages_data.${PD_HASH}.js"           --s3-no-check-bucket --contimeout 15s --timeout 30s --low-level-retries 2 --retries 2 --header-upload "Cache-Control: public, max-age=31536000, immutable"           --header-upload "Content-Type: application/javascript; charset=utf-8"
      fi
      if ! rclone lsf "$TWELVE_R2_BUCKET/assets/app.${APP_HASH}.js" --s3-no-check-bucket --contimeout 15s --timeout 30s --low-level-retries 2 --retries 2 2>/dev/null | grep -Fq "app.${APP_HASH}.js"; then
        rclone copyto "$ROOT/docs/app.js" "$TWELVE_R2_BUCKET/assets/app.${APP_HASH}.js"           --s3-no-check-bucket --contimeout 15s --timeout 30s --low-level-retries 2 --retries 2 --header-upload "Cache-Control: public, max-age=31536000, immutable"           --header-upload "Content-Type: application/javascript; charset=utf-8"
      fi
      echo "[timing] R2 check/upload: $((SECONDS - _R2_T0))s"
      python3 - "$ROOT/docs/index.html" "$R2_BASE" "$PD_HASH" "$APP_HASH" <<'PYEOF'
import sys, pathlib
p = pathlib.Path(sys.argv[1])
r2, pd_h, app_h = sys.argv[2], sys.argv[3], sys.argv[4]
html = p.read_text(encoding="utf-8")
html = html.replace(
    f'<script src="pages_data.js?v={pd_h}" defer></script>',
    f'<script src="{r2}/assets/pages_data.{pd_h}.js" defer onerror="this.onerror=null;this.src=\'pages_data.js?v={pd_h}\'"></script>'
)
html = html.replace(
    f'<script src="app.js?v={app_h}" defer></script>',
    f'<script src="{r2}/assets/app.{app_h}.js" defer onerror="this.onerror=null;this.src=\'app.js?v={app_h}\'"></script>'
)
p.write_text(html, encoding="utf-8")
PYEOF
    fi
  else
    echo "ERROR: TWELVE_R2_BASE_URL is not set; refusing to publish broken PDF links" >&2
    exit 1
  fi
  cp -f "$ROOT/app.js" "$ROOT/docs/app.js"
  cp -f "$ROOT/sw.js" "$ROOT/docs/sw.js"
  for pair in "app.js:docs/app.js" "sw.js:docs/sw.js"; do
    src_f="$ROOT/${pair%%:*}"
    dst_f="$ROOT/${pair##*:}"
    cmp -s "$src_f" "$dst_f" || { echo "ERROR: Parity mismatch between $src_f and $dst_f" >&2; exit 1; }
  done
  if [ -d "$ROOT/ref" ]; then
    mkdir -p "$ROOT/docs/ref" && rsync -a --exclude="dict.json" "$ROOT/ref/" "$ROOT/docs/ref/" && rm -f "$ROOT/docs/ref/dict.json"
  fi
  [ -f "$ROOT/tools/build_offline_manifest.py" ] && python3 "$ROOT/tools/build_offline_manifest.py"
  git -C "$ROOT" add ocr_index.py update_archive.sh build_app.py tools/ data/ test_ui.py CHANGELOG.md INDEX.md manifest.json app.js pages_data.js sw.js src docs/index.html docs/app.js docs/pages_data.js docs/manifest.webmanifest docs/icon.svg docs/sw.js docs/offline_manifest.json ref docs/ref docs/data
  if ! git -C "$ROOT" diff --cached --quiet; then
    git -C "$ROOT" commit -m "Update Twelve searchable archive index"
    _GIT_T0=$SECONDS
    git -C "$ROOT" push
    echo "[timing] git push: $((SECONDS - _GIT_T0))s"
    echo "GitHub Pages publish complete."
  else
    echo "No docs changes to commit."
  fi
fi

mkdir -p "$ROOT/backups/shell"
_shell_backed=0
for _dotfile in "$HOME/.zshrc" "$HOME/.zprofile" "$HOME/.zshenv" "$HOME/.p10k.zsh" "$HOME/.gitconfig"; do
  if [ -f "$_dotfile" ]; then
    cp -a "$_dotfile" "$ROOT/backups/shell/"
    _shell_backed=$((_shell_backed + 1))
  fi
done
[ -d "$HOME/.oh-my-zsh/custom" ] && rsync -a --delete "$HOME/.oh-my-zsh/custom/" "$ROOT/backups/shell/oh-my-zsh-custom/"
echo "Backed up $_shell_backed shell dotfiles -> backups/shell/"
echo "Backing up Cloudflare KV state (JSON)..."
python3 "$ROOT/tools/backup_gist_state.py"
_twelve_run 97 "Backing up VLM overrides..." python3 - <<'VLM_BAK_PY'
import datetime, hashlib, os, shutil
from pathlib import Path

vp = Path(os.environ["ROOT"]) / "data" / "vlm_overrides.json"
if vp.exists() and vp.stat().st_size > 10:
    bak_dir = Path.home() / ".cache" / "twelve" / "vlm_backups"
    bak_dir.mkdir(parents=True, exist_ok=True)
    cur_h = hashlib.sha256(vp.read_bytes()).hexdigest()
    existing = sorted(bak_dir.glob("vlm_overrides_*.json"))
    last_h = hashlib.sha256(existing[-1].read_bytes()).hexdigest() if existing else ""
    if cur_h != last_h:
        ts = datetime.datetime.now().strftime("%Y-%m-%d_%H%M%S")
        shutil.copy2(vp, bak_dir / f"vlm_overrides_{ts}.json")
        for old in sorted(bak_dir.glob("vlm_overrides_*.json"))[:-30]:
            old.unlink(missing_ok=True)
VLM_BAK_PY

typeset -F 2 _up12_sec
_up12_sec=$(( EPOCHREALTIME - UP12_START_TS ))
if [ "$VERBOSE" -eq 1 ]; then
  echo "Total up12 run completed in ${_up12_sec}s."
else
  printf "\r\033[K[████████████████████] 100%%  Done in %ss\n" "${_up12_sec}"
fi

# Sync stamp override tracker to docs/data/
mkdir -p "$PWD/docs/data"
[ -f "$PWD/data/stamp_overrides.json" ] && cp "$PWD/data/stamp_overrides.json" "$PWD/docs/data/stamp_overrides.json"
