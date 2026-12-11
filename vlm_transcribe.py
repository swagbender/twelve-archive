#!/usr/bin/env python3
import argparse, base64, difflib, json, os, re, subprocess, sys, urllib.request
from pathlib import Path
import Quartz
from Foundation import NSURL

ROOT = Path(os.environ.get("TWELVE_DIR") or Path(__file__).resolve().parent)
PAGES_JS = ROOT / "pages_data.js"
OVERRIDES_PATH = ROOT / "vlm_overrides.json"

PROMPT = (
    "Transcribe this handwritten journal page verbatim. "
    "Preserve original line breaks, punctuation, bullet points, and exact book or scripture citations "
    "(e.g. 'Quran 21:10', 'John 3:16'). "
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

def call_gemini_vlm(png_bytes: bytes, api_key: str, model: str = "gemini-3-flash-preview") -> str:
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
    payload = {
        "contents": [{
            "parts": [
                {"text": PROMPT},
                {"inline_data": {"mime_type": "image/png", "data": base64.b64encode(png_bytes).decode("ascii")}}
            ]
        }],
        "generationConfig": {"temperature": 0.1, "thinkingConfig": {"thinkingBudget": 0}}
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
    except urllib.error.HTTPError as e:
        raise SystemExit(f"Gemini API HTTP {e.code}: {e.read().decode('utf-8', errors='replace')}")
    parts = body["candidates"][0]["content"]["parts"]
    return "".join(p.get("text", "") for p in parts).strip()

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
            overrides[str(g)] = vlm_text
            OVERRIDES_PATH.write_text(json.dumps(overrides, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
            print(f"Saved page {g} to {OVERRIDES_PATH.name}.")

if __name__ == "__main__":
    main()
