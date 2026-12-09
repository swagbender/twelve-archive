#!/usr/bin/env python3
import ctypes, json, re, shutil, sqlite3
from ctypes import c_void_p, c_long, Structure
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DB_PATH = Path.home() / ".cache" / "twelve" / "twelve_search.db"
OUT_PATH = ROOT / "ref" / "dict.json"
DOCS_OUT_PATH = ROOT / "docs" / "ref" / "dict.json"

cs = ctypes.CDLL("/System/Library/Frameworks/CoreServices.framework/CoreServices")
cf = ctypes.CDLL("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")

class CFRange(Structure):
    _fields_ = [("location", c_long), ("length", c_long)]

cf.CFStringCreateWithCString.argtypes = [c_void_p, ctypes.c_char_p, ctypes.c_uint32]
cf.CFStringCreateWithCString.restype = c_void_p
cf.CFStringGetLength.argtypes = [c_void_p]
cf.CFStringGetLength.restype = c_long
cf.CFStringGetCString.argtypes = [c_void_p, ctypes.c_char_p, c_long, ctypes.c_uint32]
cf.CFStringGetCString.restype = ctypes.c_bool
cf.CFRelease.argtypes = [c_void_p]
cs.DCSCopyTextDefinition.argtypes = [c_void_p, c_void_p, CFRange]
cs.DCSCopyTextDefinition.restype = c_void_p

kCFStringEncodingUTF8 = 0x08000100

def lookup_macos(word: str) -> str:
    cf_word = cf.CFStringCreateWithCString(None, word.encode("utf-8"), kCFStringEncodingUTF8)
    if not cf_word:
        return ""
    try:
        length = cf.CFStringGetLength(cf_word)
        cf_def = cs.DCSCopyTextDefinition(None, cf_word, CFRange(0, length))
        if not cf_def:
            return ""
        try:
            buf_size = cf.CFStringGetLength(cf_def) * 4 + 16
            buf = ctypes.create_string_buffer(buf_size)
            if cf.CFStringGetCString(cf_def, buf, buf_size, kCFStringEncodingUTF8):
                return buf.value.decode("utf-8", errors="ignore").strip()
            return ""
        finally:
            cf.CFRelease(cf_def)
    finally:
        cf.CFRelease(cf_word)

def clean_definition(raw: str) -> str:
    if not raw:
        return ""
    txt = re.sub(r"\s+", " ", raw).strip()
    if len(txt) > 950:
        cut = txt[:950].rsplit(".", 1)[0]
        txt = (cut + ".") if len(cut) > 200 else (txt[:950] + "...")
    return txt

def main():
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    words = set()
    if DB_PATH.exists():
        conn = sqlite3.connect(str(DB_PATH))
        cur = conn.cursor()
        for (ocr_txt,) in cur.execute("SELECT ocr_text FROM pages WHERE ocr_text IS NOT NULL"):
            for tok in re.findall(r"[A-Za-z]{3,24}", ocr_txt):
                words.add(tok.lower())
        conn.close()

    print(f"Scanning {len(words)} unique archive tokens against macOS Dictionary...")
    entries = {}
    for w in sorted(words):
        raw = lookup_macos(w)
        if raw:
            entries[w] = clean_definition(raw)

    OUT_PATH.write_text(json.dumps(entries, ensure_ascii=False, separators=(",", ":")))
    if DOCS_OUT_PATH.parent.exists():
        shutil.copy2(OUT_PATH, DOCS_OUT_PATH)
    size_mb = OUT_PATH.stat().st_size / (1024 * 1024)
    print(f"Saved {len(entries)} definitions to {OUT_PATH} ({size_mb:.2f} MB) and synced to docs/ref/dict.json")

if __name__ == "__main__":
    main()
