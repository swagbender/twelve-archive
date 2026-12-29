#!/usr/bin/env python3
import argparse, base64, difflib, json, os, re, subprocess, sys, urllib.request
from pathlib import Path
import Quartz
from Foundation import NSURL

ROOT = Path(os.environ.get("TWELVE_DIR") or Path(__file__).resolve().parent.parent)
PAGES_JS = ROOT / "pages_data.js"
OVERRIDES_PATH = ROOT / "data" / "vlm_overrides.json"

PROMPT = (
    "Transcribe this handwritten journal page verbatim. "
    "Preserve original line breaks, punctuation, bullet points, and exact book or scripture citations "
    "(e.g. 'Quran 21:10', 'John 3:16'). "
    "Keep standalone quote attributions starting with a hyphen or dash (e.g., - Jung) as - Name, not as a bullet point (•). "
    "If the page contains a hand-drawn figure, diagram, chart, or sketch, insert a brief bracketed placeholder "
    "on its own line where it appears (such as [diagram] or [sketch], or [diagram: brief 2-4 word label] if clearly titled), "
    "without attempting ASCII art. Use plain Unicode symbols (such as →, ←, ↔, •) rather than LaTeX math markup like $\rightarrow$. "
    "Do not summarize, explain, or wrap the output in markdown code fences—return only the transcribed text."
)

def get_api_key():
    if os.environ.get("GEMINI_API_KEY"):
        return os.environ["GEMINI_API_KEY"].strip()
    try:
        res = subprocess.run(
            ["security", "find-generic-password", "-a", os.environ["USER"], "-s", "twelve-archive-gemini-api-key", "-w"],
            capture_output=True, text=True, check=True
        )
        return res.stdout.strip()
    except Exception:
        raise SystemExit(
            "Missing Gemini API key. Store it in Keychain:\n"
            '  security add-generic-password -U -a "$USER" -s "twelve-archive-gemini-api-key" -w "YOUR_KEY"'
        )

def load_pages():
    raw = PAGES_JS.read_text(encoding="utf-8")
    m = re.search(r"PAGES\s*=\s*(\[.*\]);?\s*$", raw, re.S)
    if not m:
        raise SystemExit("Could not parse PAGES from pages_data.js")
    return {int(p["g"]): p for p in json.loads(m.group(1))}

def render_page_png(pdf_path: Path, local_page_1based: int, scale: float = 1.5) -> bytes:
    doc = Quartz.PDFDocument.alloc().initWithURL_(NSURL.fileURLWithPath_(str(pdf_path)))
    if not doc:
        raise RuntimeError(f"Could not open PDF: {pdf_path}")
    page = doc.pageAtIndex_(local_page_1based - 1)
    if not page:
        raise RuntimeError(f"Page {local_page_1based} out of range in {pdf_path}")
    bounds = page.boundsForBox_(Quartz.kCGPDFMediaBox)
    w = int(bounds.size.width * scale)
    h = int(bounds.size.height * scale)
    cs = Quartz.CGColorSpaceCreateDeviceRGB()
    ctx = Quartz.CGBitmapContextCreate(None, w, h, 8, w * 4, cs, Quartz.kCGImageAlphaPremultipliedLast)
    Quartz.CGContextSetRGBFillColor(ctx, 1.0, 1.0, 1.0, 1.0)
    Quartz.CGContextFillRect(ctx, Quartz.CGRectMake(0, 0, w, h))
    Quartz.CGContextScaleCTM(ctx, scale, scale)
    page.drawWithBox_toContext_(Quartz.kCGPDFMediaBox, ctx)
    cg_img = Quartz.CGBitmapContextCreateImage(ctx)
    data = Quartz.CFDataCreateMutable(None, 0)
    dest = Quartz.CGImageDestinationCreateWithData(data, "public.png", 1, None)
    Quartz.CGImageDestinationAddImage(dest, cg_img, None)
    Quartz.CGImageDestinationFinalize(dest)
    return bytes(data)


USAGE_PATH = ROOT / "data" / "vlm_usage.json"

def record_usage(model_name: str, usage: dict):
    if not usage:
        return
    in_tok = int(usage.get("promptTokenCount", 0))
    out_tok = int(usage.get("candidatesTokenCount", 0)) + int(usage.get("thoughtsTokenCount", 0))
    # Gemini 3 Flash Preview pricing per 1M tokens ($0.50 input / $3.00 output)
    cost = (in_tok * 0.50 + out_tok * 3.00) / 1_000_000
    data = json.loads(USAGE_PATH.read_text(encoding="utf-8")) if USAGE_PATH.exists() else {
        "calls": 0, "prompt_tokens": 0, "output_tokens": 0, "estimated_usd": 0.0
    }
    data["calls"] += 1
    data["prompt_tokens"] += in_tok
    data["output_tokens"] += out_tok
    data["estimated_usd"] = round(data["estimated_usd"] + cost, 6)
    USAGE_PATH.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")

FALLBACK_MODELS = ["gemini-3-flash-preview"]

def call_gemini_vlm(png_bytes: bytes, api_key: str, model: str = "gemini-3-flash-preview", prompt_override=None):
    candidates = [model] + [m for m in FALLBACK_MODELS if m != model]
    last_err = ""
    for idx, m_name in enumerate(candidates):
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{m_name}:generateContent?key={api_key}"
        cfgs = [{"temperature": 0.1, "thinkingConfig": {"thinkingBudget": 0}}, {"temperature": 0.1}] if ("flash" in m_name and "lite" not in m_name) else [{"temperature": 0.1}]
        for gen_cfg in cfgs:
            payload = {
                "contents": [{
                    "parts": [
                        {"text": prompt_override or PROMPT},
                        {"inline_data": {"mime_type": "image/png", "data": base64.b64encode(png_bytes).decode("ascii")}}
                    ]
                }],
                "generationConfig": gen_cfg,
            }
            req = urllib.request.Request(
                url,
                data=json.dumps(payload).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            try:
                with urllib.request.urlopen(req, timeout=120) as resp:
                    body = json.loads(resp.read().decode("utf-8"))
                record_usage(m_name, body.get("usageMetadata", {}))
                if idx > 0:
                    print(f"  [fallback -> {m_name}]")
                cands = body.get("candidates") or []
                if not cands:
                    fb = body.get("promptFeedback", {})
                    raise RuntimeError(f"No candidates returned (promptFeedback={fb})")
                cand = cands[0]
                reason = cand.get("finishReason", "UNKNOWN")
                parts = cand.get("content", {}).get("parts")
                if not parts:
                    if reason == "STOP":
                        print(f"  [!] Empty response (finishReason=STOP — likely blank or drawing-only page)")
                        return "[blank / non-text page]"
                    if reason == "RECITATION":
                        return "__RECITATION__"
                    raise RuntimeError(f"Candidate missing 'parts' (finishReason={reason}, safety={cand.get('safetyRatings')})")
                return "".join(p.get("text", "") for p in parts).strip()
            except urllib.error.HTTPError as e:
                err_body = e.read().decode("utf-8", errors="replace")
                last_err = f"Gemini API HTTP {e.code} ({m_name}): {err_body}"
                if e.code == 400 and "thinkingConfig" in gen_cfg:
                    continue
                if e.code in (429, 404, 400) and idx + 1 < len(candidates):
                    print(f"  [!] {m_name} hit HTTP {e.code}, switching to {candidates[idx + 1]}...")
                    break
                raise SystemExit(last_err)
    raise SystemExit(last_err)

def main():
    ap = argparse.ArgumentParser(description="Transcribe Twelve pages via Gemini Vision into vlm_overrides.json")
    ap.add_argument("pages", nargs="+", type=int, help="Global page numbers (e.g. 3294)")
    ap.add_argument("--model", default="gemini-3-flash-preview", help="Gemini model ID")
    ap.add_argument("--dry-run", action="store_true", help="Print diff without saving")
    ap.add_argument("-y", "--yes", action="store_true", help="Save without confirmation prompt")
    ap.add_argument("--force", action="store_true", help="Re-transcribe even if already in vlm_overrides.json")
    args = ap.parse_args()

    api_key = get_api_key()
    pages_by_g = load_pages()
    overrides = json.loads(OVERRIDES_PATH.read_text(encoding="utf-8")) if OVERRIDES_PATH.exists() else {}
    recitation_blocked = []

    for g in args.pages:
        if not args.force and str(g) in overrides:
            print(f"[skip] Page {g} already in vlm_overrides.json (use --force to re-run).")
            continue
        p = pages_by_g.get(g)
        if not p:
            print(f"[!] Global page {g} not found.", file=sys.stderr)
            continue
        rel_pdf = p["f"].replace("web_ready/numbered_pdfs/", "web_ready/searchable_pdfs/")
        pdf_path = ROOT / rel_pdf
        if not pdf_path.exists():
            pdf_path = ROOT / p["f"]
        print(f"Rendering page {g} (Vol {p['v']} p. {p['l']}) -> {args.model}...")
        png = render_page_png(pdf_path, int(p["sp"]))
        vlm_text = call_gemini_vlm(png, api_key, model=args.model)
        if vlm_text == "__RECITATION__":
            print(f"  [!] Page {g} hit RECITATION filter — retrying with line-numbered pass...")
            retry_prompt = (
                "Transcribe this handwritten journal page verbatim, prefixing each line with its line number "
                "(e.g. 'L01: ', 'L02: '). Preserve original line breaks, punctuation, bullet points, and citations. "
                "Keep standalone quote attributions starting with a hyphen or dash (e.g., - Jung) as - Name, not as a bullet point (•). "
                "Use plain Unicode symbols (such as →, ←, ↔, •) rather than LaTeX math markup. Return only the numbered lines."
            )
            vlm_text = call_gemini_vlm(png, api_key, model=args.model, prompt_override=retry_prompt)
            if vlm_text and vlm_text != "__RECITATION__":
                import re as _re
                vlm_text = "\n".join(_re.sub(r"^L\d+:\s*", "", ln) for ln in vlm_text.splitlines())
            else:
                out_dir = Path.home() / "Desktop" / "Recitation"
                out_dir.mkdir(parents=True, exist_ok=True)
                out_png = out_dir / f"twelve_page_{g}.png"
                out_png.write_bytes(png)
                print(f"  [ACTION NEEDED] Page {g} still blocked by RECITATION filter.")
                print(f"                  Saved page image to: {out_png}")
                print(f"                  Drop that image into Gemini chat to transcribe and save it.")
                recitation_blocked.append((g, out_png))
                continue

        diff = "\n".join(difflib.unified_diff(
            p["x"].splitlines(),
            vlm_text.splitlines(),
            fromfile=f"ocr:{g}",
            tofile=f"vlm:{g}",
            lineterm=""
        ))
        if diff:
            colored = []
            for ln in diff.splitlines():
                if ln.startswith("---") or ln.startswith("+++"):
                    colored.append(f"\033[1m{ln}\033[0m")
                elif ln.startswith("@@"):
                    colored.append(f"\033[36m{ln}\033[0m")
                elif ln.startswith("-"):
                    colored.append(f"\033[31m{ln}\033[0m")
                elif ln.startswith("+"):
                    colored.append(f"\033[32m{ln}\033[0m")
                else:
                    colored.append(ln)
            print("\n".join(colored))
        else:
            print("(No text changes)")
        if not args.dry_run:
            if not args.yes:
                ans = input(f"Save VLM transcription for page {g}? [y/N]: ").strip().lower()
                if ans not in ("y", "yes"):
                    print(f"Skipped page {g}.")
                    continue
            prev_count = len(json.loads(OVERRIDES_PATH.read_text(encoding="utf-8"))) if OVERRIDES_PATH.exists() else 0
            overrides[str(g)] = vlm_text
            if len(overrides) < prev_count:
                raise RuntimeError(f"Refusing to shrink vlm_overrides.json ({len(overrides)} < {prev_count})")
            if OVERRIDES_PATH.exists():
                import datetime as _dt, shutil as _shutil
                _bak_dir = Path.home() / ".cache" / "twelve" / "vlm_backups"
                _bak_dir.mkdir(parents=True, exist_ok=True)
                _ts = _dt.datetime.now().strftime("%Y%m%d_%H%M%S_%f")
                _shutil.copy2(OVERRIDES_PATH, _bak_dir / f"vlm_overrides_{_ts}.json")
                for _old in sorted(_bak_dir.glob("vlm_overrides_*.json"))[:-20]:
                    _old.unlink(missing_ok=True)
            tmp_ov = OVERRIDES_PATH.with_suffix(".json.tmp")
            tmp_ov.write_text(json.dumps(overrides, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
            tmp_ov.replace(OVERRIDES_PATH)
            print(f"Saved page {g} to {OVERRIDES_PATH.name}.")
            try:
                cl_p = ROOT / "data" / "changelog.json"
                cl_d = json.loads(cl_p.read_text(encoding="utf-8")) if cl_p.exists() else {"entries": []}
                from datetime import datetime as _dt
                vol_lbl = f"Vol {p.get('v', '?')} p.{p.get('l', g)}" if isinstance(p, dict) else f"Global p.{int(g)}"
                cl_d.setdefault("entries", []).insert(0, {
                    "id": f"{_dt.now().strftime('%Y%m%d%H%M%S-%f')}-vlm",
                    "date": _dt.now().strftime("%Y-%m-%d"),
                    "time": _dt.now().strftime("%-I:%M %p"),
                    "category": "OCR Fix",
                    "summary": f"Applied Gemini Vision VLM transcription override ({vol_lbl})",
                    "pages": [{"label": vol_lbl, "g": int(g)}],
                })
                cl_p.write_text(json.dumps(cl_d, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
            except Exception:
                pass

    if recitation_blocked:
        print("\n=== Pages Saved to ~/Desktop/Recitation for Manual Chat Transcription ===")
        for gp, img_path in recitation_blocked:
            print(f"  - Page {gp}: {img_path}")

if __name__ == "__main__":
    main()
