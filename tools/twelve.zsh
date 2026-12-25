setopt interactive_comments
# Twelve Archive shell helpers
# Sourced from ~/.zshrc; version-controlled in the Twelve repository.

: "${TWELVE_DIR:=$HOME/Desktop/Twelve}"

_require_twelve_dir() {
  if [[ ! -d "$TWELVE_DIR" ]]; then
    echo "Error: TWELVE_DIR not found at $TWELVE_DIR" >&2
    return 1
  fi
}

log12() {
  _require_twelve_dir || return 1
  if [ "$#" -lt 1 ]; then
    echo "Usage: log12 'Description of change' [optional_regex_for_pages]"
    return 1
  fi
  _log_twelve_changelog "UI" "$1" "${2:-}"
  echo "Logged to data/changelog.json (will build into UI & CHANGELOG.md on next up12/pub12)."
}

changelog12() {
  _require_twelve_dir || return 1
  python3 "$TWELVE_DIR/tools/build_changelog.py" >/dev/null
  head -n 45 "$TWELVE_DIR/CHANGELOG.md"
}

fix-ocr() {
  _require_twelve_dir || return 1
  if [ "$#" -lt 2 ]; then
    echo "Usage: fix-ocr 'bad ocr text' 'corrected text'"
    return 1
  fi
  local pat_out
  pat_out=$(python3 - "$1" "$2" <<'PYEOF'
import json, os, re, sys
from pathlib import Path

bad, good = sys.argv[1], sys.argv[2]
fixes_path = Path(os.environ["TWELVE_DIR"]) / "data" / "ocr_fixes.json"
data = json.loads(fixes_path.read_text(encoding="utf-8"))
data.setdefault("custom_words", [])
data.setdefault("replacements", [])

parts = [re.escape(tok) for tok in bad.strip().split()]
pat = r"\s+".join(parts)

existing = {pair[0]: i for i, pair in enumerate(data["replacements"])}
if pat in existing:
    data["replacements"][existing[pat]] = [pat, good]
else:
    data["replacements"].append([pat, good])

fixes_path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
print(pat)
PYEOF
)
  echo "Saved OCR rule: $1 -> $2"
  _log_twelve_changelog "OCR Fix" "Fixed OCR: $1 → $2" "$pat_out"
  "$TWELVE_DIR/update_archive.sh" --fast --skip-tests --publish && \
  (cd "$TWELVE_DIR" && git add data/ocr_fixes.json data/changelog.json CHANGELOG.md && git commit -m "Fix OCR: $1 -> $2" && git push)
}

fix-ocr-batch() {
  _require_twelve_dir || return 1
  if [ "$#" -lt 1 ]; then
    echo "Usage: fix-ocr-batch '<base64-json-pairs>'"
    return 1
  fi
  python3 - "$1" <<'PYEOF'
import base64, json, os, re, sqlite3, sys
from datetime import datetime
from pathlib import Path

raw_b64 = sys.argv[1]
pairs = json.loads(base64.b64decode(raw_b64).decode("utf-8"))
root = Path(os.environ["TWELVE_DIR"])
fixes_path = root / "data" / "ocr_fixes.json"
cl_path = root / "data" / "changelog.json"
db_path = Path.home() / ".cache" / "twelve" / "twelve_search.db"

data = json.loads(fixes_path.read_text(encoding="utf-8"))
data.setdefault("custom_words", [])
data.setdefault("replacements", [])

existing = {pair[0]: i for i, pair in enumerate(data["replacements"])}
added, updated = 0, 0
compiled = []
vlm_path = root / "data" / "vlm_overrides.json"
vlm_data = json.loads(vlm_path.read_text(encoding="utf-8")) if vlm_path.exists() else {}
vlm_changed = 0
explicit_pages = {}
def _subn_with_lb_fallback(rx, bad, good, txt):
    new_txt, n = rx.subn(good, txt)
    if n or len(re.sub(r"\W+", "", bad)) < 6:
        return new_txt, n
    parts = [re.escape(c) if c.isalnum() else re.escape(c) for c in bad.strip()]
    # Allow optional hyphen + whitespace/newline between word characters
    soft = []
    for i, ch in enumerate(bad.strip()):
        if ch.isspace():
            soft.append(r"\s+")
        elif ch == "-":
            soft.append(r"-\s*")
        else:
            if i > 0 and bad.strip()[i - 1].isalnum() and ch.isalnum():
                soft.append(r"(?:-\s*)?")
            soft.append(re.escape(ch))
    soft_pat = "".join(soft)
    if bad.strip() and bad.strip()[0].isalnum():
        soft_pat = r"\b" + soft_pat
    if bad.strip() and bad.strip()[-1].isalnum():
        soft_pat = soft_pat + r"\b"
    return re.compile(soft_pat).subn(good, txt)


for idx, entry in enumerate(pairs):
    bad, good = entry[0], entry[1]
    pg = entry[2] if len(entry) > 2 else None
    parts = [re.escape(tok) for tok in bad.strip().split()]
    pat = r"\s+".join(parts)
    if parts:
        first_tok = bad.strip().split()[0]
        last_tok = bad.strip().split()[-1]
        if first_tok and (first_tok[0].isalnum() or first_tok[0] == "_"):
            pat = r"\b" + pat
        if last_tok and (last_tok[-1].isalnum() or last_tok[-1] == "_"):
            pat = pat + r"\b"
    rx = re.compile(pat)
    compiled.append((bad, good, rx))
    if pat in existing:
        data["replacements"][existing[pat]] = [pat, good]
        updated += 1
    else:
        existing[pat] = len(data["replacements"])
        data["replacements"].append([pat, good])
        added += 1

    # Apply directly to VLM overrides so the reader actually reflects the fix
    if pg is not None:
        explicit_pages.setdefault(idx, []).append({"label": f"p.{pg}", "g": int(pg)})
    if pg is not None and str(pg) in vlm_data:
        key = str(pg)
        if isinstance(vlm_data[key], str):
            new_txt, n = _subn_with_lb_fallback(rx, bad, good, vlm_data[key])
            if n:
                vlm_data[key] = new_txt
                vlm_changed += n
                if not any(x.get("g") == int(key) for x in explicit_pages.get(idx, [])): explicit_pages.setdefault(idx, []).append({"label": f"p.{key}", "g": int(key)})
        elif isinstance(vlm_data[key], dict) and "text" in vlm_data[key]:
            new_txt, n = _subn_with_lb_fallback(rx, bad, good, vlm_data[key]["text"])
            if n:
                vlm_data[key]["text"] = new_txt
                vlm_changed += n
                if not any(x.get("g") == int(key) for x in explicit_pages.get(idx, [])): explicit_pages.setdefault(idx, []).append({"label": f"p.{key}", "g": int(key)})
    else:
        for key, val in vlm_data.items():
            if isinstance(val, str) and rx.search(val):
                new_txt, n = rx.subn(good, val)
                if n:
                    vlm_data[key] = new_txt
                    vlm_changed += n
                    if not any(x.get("g") == int(key) for x in explicit_pages.get(idx, [])): explicit_pages.setdefault(idx, []).append({"label": f"p.{key}", "g": int(key)})
            elif isinstance(val, dict) and isinstance(val.get("text"), str) and rx.search(val["text"]):
                new_txt, n = rx.subn(good, val["text"])
                if n:
                    val["text"] = new_txt
                    vlm_changed += n
                    if not any(x.get("g") == int(key) for x in explicit_pages.get(idx, [])): explicit_pages.setdefault(idx, []).append({"label": f"p.{key}", "g": int(key)})

if vlm_changed:
    vlm_path.write_text(json.dumps(vlm_data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Applied {vlm_changed} replacement(s) to data/vlm_overrides.json")

fixes_path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

rule_pages = {i: list(explicit_pages.get(i, [])) for i in range(len(compiled))}
if db_path.exists():
    con = sqlite3.connect(str(db_path))
    cols = [r[1] for r in con.execute("PRAGMA table_info(pages)").fetchall()]
    g_col = next((c for c in ("global_page", "g", "id") if c in cols), cols[0])
    v_col = next((c for c in ("volume", "vol") if c in cols), None)
    p_col = next((c for c in ("page_num", "page", "vol_page", "local_page") if c in cols), g_col)
    t_col = next((c for c in ("text", "clean_text", "raw_text", "content") if c in cols), None)
    if t_col:
        sel = f"SELECT {g_col}, {v_col or 'NULL'}, {p_col}, {t_col} FROM pages ORDER BY {g_col}"
        for g, vol, pnum, txt in con.execute(sel):
            if not txt:
                continue
            for i, (_, _, rx) in enumerate(compiled):
                if len(rule_pages[i]) < 8 and rx.search(txt):
                    label = f"Vol {vol} p.{pnum}" if vol else f"Page {pnum}"
                    rule_pages[i].append({"label": label, "g": int(g)})
    con.close()

cl_data = json.loads(cl_path.read_text(encoding="utf-8")) if cl_path.exists() else {"entries": []}
today = datetime.now().strftime("%Y-%m-%d")
for i, (bad, good, _) in reversed(list(enumerate(compiled))):
    cl_data.setdefault("entries", []).insert(0, {
        "id": f"{datetime.now().strftime('%Y%m%d%H%M%S')}-{i}",
        "date": today,
        "time": datetime.now().strftime("%-I:%M %p"),
        "category": "OCR Fix",
        "summary": f"Fixed OCR: {bad} → {good}",
        "pages": rule_pages[i],
    })
cl_path.write_text(json.dumps(cl_data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
print(f"Batch applied to ocr_fixes.json & changelog.json: {added} added, {updated} updated (total rules: {len(data['replacements'])}).")
PYEOF
  "$TWELVE_DIR/update_archive.sh" --fast --skip-tests --publish
}

up12() { _require_twelve_dir && "$TWELVE_DIR/update_archive.sh" --fast "$@"; }
qpub12 () {
	_require_twelve_dir || return 1
	local prev_sha skip_flag="--skip-tests"
	prev_sha=$(git -C "$TWELVE_DIR" rev-parse HEAD 2>/dev/null)
	if git -C "$TWELVE_DIR" status --porcelain 2>/dev/null | grep -qE ' (src/[0-9][0-9]|ocr_index\.py|build_app\.py|sw\.js|update_archive\.sh|test_ui\.py)'; then
		skip_flag=""
		echo "[qpub12] UI/build code changed — running Playwright suite before publish..."
	fi
	"$TWELVE_DIR/update_archive.sh" --fast ${skip_flag:+$skip_flag} --publish "$@" || return $?
	_watch_twelve_deploy "$prev_sha" "qpub12"
}

sync12 () {
	_require_twelve_dir || return 1
	local prev_sha
	prev_sha=$(git -C "$TWELVE_DIR" rev-parse HEAD 2>/dev/null)
	python3 "$TWELVE_DIR/tools/export_archive.py" || return $?
	"$TWELVE_DIR/update_archive.sh" --publish "$@" || return $?
	_watch_twelve_deploy "$prev_sha" "sync12"
}

pub12 () {
	_require_twelve_dir || return 1
	local prev_sha
	prev_sha=$(git -C "$TWELVE_DIR" rev-parse HEAD 2>/dev/null)
	rm -f "$HOME/.cache/twelve/meta_extract.stamp"
	"$TWELVE_DIR/update_archive.sh" --fast --publish "$@" || return $?
	_watch_twelve_deploy "$prev_sha" "pub12"
}

read12() {
  _require_twelve_dir || return 1
  local pid
  pid=$(lsof -iTCP:8712 -sTCP:LISTEN -t 2>/dev/null)
  if [ -z "$pid" ]; then
    nohup python3 "$TWELVE_DIR/tools/serve_reader.py" 8712 >/tmp/twelve_http.log 2>&1 &
    sleep 0.3
    pid=$(lsof -iTCP:8712 -sTCP:LISTEN -t 2>/dev/null)
    echo "Twelve local server started on http://127.0.0.1:8712/ (PID: $pid)"
  else
    echo "Twelve local server already running on http://127.0.0.1:8712/ (PID: $pid)"
  fi
  open "http://127.0.0.1:8712/"
}

stop12() {
  local pid
  pid=$(lsof -iTCP:8712 -sTCP:LISTEN -t 2>/dev/null)
  if [ -n "$pid" ]; then
    kill "$pid" && echo "Stopped Twelve local server (PID: $pid) on port 8712."
  else
    echo "No Twelve local server running on port 8712."
  fi
}

vlm-page() {
  if [[ -z "${TWELVE_DIR:-}" || ! -d "$TWELVE_DIR" ]]; then
    echo "TWELVE_DIR is not set or missing" >&2
    return 1
  fi
  python3 "$TWELVE_DIR/tools/vlm_transcribe.py" -y "$@"
  local rc=$?
  local -a page_nums=()
  for arg in "$@"; do
    [[ "$arg" == <-> ]] && page_nums+=("$arg")
  done
  if (( ${#page_nums[@]} > 0 )); then
    python3 "$TWELVE_DIR/ocr_index.py" --patch-pages "${page_nums[@]}"
  fi
  return $rc
}

vlm-range() {
  if [[ $# -lt 2 ]]; then
    echo "Usage: vlm-range <start_page> <end_page> [flags...]" >&2
    return 1
  fi
  local start=$1 end=$2
  shift 2
  local -a targets=()
  for ((g=start; g<=end; g++)); do
    targets+=("$g")
  done
  vlm-page "$@" "${targets[@]}"
}

vlm-next() {
  _require_twelve_dir || return 1
  local count=${1:-10}
  local next_start
  next_start=$(python3 "$TWELVE_DIR/tools/vlm_report.py" next) || return 1
  vlm-range "$next_start" $((next_start + count - 1))
}

vlm-status() {
  _require_twelve_dir || return 1
  python3 "$TWELVE_DIR/tools/vlm_report.py" status
}

vlm-spend() {
  _require_twelve_dir || return 1
  python3 "$TWELVE_DIR/tools/vlm_report.py" spend
}

vlm-backup() {
  _require_twelve_dir || return 1
  python3 - "$TWELVE_DIR" <<'PY_VBAK'
import datetime, hashlib, shutil, sys
from pathlib import Path

vp = Path(sys.argv[1]) / "data" / "vlm_overrides.json"
if not vp.exists():
    print("No data/vlm_overrides.json found.")
    sys.exit(1)
bak_dir = Path.home() / ".cache" / "twelve" / "vlm_backups"
bak_dir.mkdir(parents=True, exist_ok=True)
ts = datetime.datetime.now().strftime("%Y-%m-%d_%H%M%S")
dst = bak_dir / f"vlm_overrides_{ts}.json"
shutil.copy2(vp, dst)
for old in sorted(bak_dir.glob("vlm_overrides_*.json"))[:-30]:
    old.unlink(missing_ok=True)
print(f"Backed up {vp.stat().st_size:,} bytes -> {dst}")
PY_VBAK
}

_log_twelve_changelog() {
  _require_twelve_dir || return 1
  python3 "$TWELVE_DIR/tools/log_changelog.py" "$1" "$2" "$3"
}

gver() {
  _require_twelve_dir || return 1
  git -C "$TWELVE_DIR" status -s -b && echo "v2.$(git -C "$TWELVE_DIR" rev-list --count HEAD) · $(git -C "$TWELVE_DIR" rev-parse --short HEAD)$(git -C "$TWELVE_DIR" diff-index --quiet HEAD -- || echo "+") — $(git -C "$TWELVE_DIR" log -1 --format="%cs: %s")"
}

# Patch a single page in vlm_overrides.json without touching ocr_fixes.json or other VLM pages
fix-vlm() {
  _require_twelve_dir || return 1
  if [ $# -lt 3 ]; then
    echo "Usage: fix-vlm <global_page> '<old_text>' '<new_text>'"
    return 1
  fi
  local page_label
  page_label=$(python3 "$TWELVE_DIR/tools/fix_vlm.py" "$1" "$2" "$3") || return 1
  python3 "$TWELVE_DIR/ocr_index.py" --patch-pages "$1"
  python3 "$TWELVE_DIR/tools/fix_vlm.py" --log "$1" "$page_label" "$2" "$3"
  local _ans
  printf "Run qpub12 now? [y/N]: "
  read -r _ans
  if [[ "$_ans" =~ ^[Yy]$ ]]; then
    qpub12
  else
    echo "Queued locally — run qpub12 when ready to push."
  fi
}
