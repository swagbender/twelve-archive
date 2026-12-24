#!/usr/bin/env python3
"""Infer per-page dates (handling spaced handwritten slashes, range validation, and -> cont) + Scripture refs."""
import json
import re
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC_JS_PATH = ROOT / "src/00_page_meta.js"
OVERRIDES_PATH = ROOT / "data/date_overrides.json"

# Ignore spelled-out dates cited inline in prose rather than used as entry headers
PROSE_DATE_PREFIX_RE = re.compile(
    r"(?:\b(?:posted|published|delivered|written|born|died|filed|announced|eliminated|created|updated)\s+on"
    r"|\b(?:dated|since|as\s+of))\s+$",
    re.IGNORECASE,
)

MONTHS = {
    "january": 1, "jan": 1, "february": 2, "feb": 2, "march": 3, "mar": 3,
    "april": 4, "apr": 4, "may": 5, "june": 6, "jun": 6, "july": 7, "jul": 7,
    "august": 8, "aug": 8, "september": 9, "sep": 9, "sept": 9,
    "october": 10, "oct": 10, "november": 11, "nov": 11, "december": 12, "dec": 12
}

MONTH_NAME_RE = re.compile(
    r"\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|"
    r"Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)"
    r"\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,\s*|\s+)(202[0-6])\b",
    re.IGNORECASE
)

# Matches 9/5/21, 9 / 5 / 21, 09-05-2021, etc.
SLASH_DATE_RE = re.compile(
    r"(?<![\d/])(0?[1-9]|1[0-2])\s*[/\-]\s*(0?[1-9]|[12]\d|3[01])\s*[/\-]\s*(202[0-6]|2[0-6])(?![\d/])"
)

CONT_RE = re.compile(r"(?:->|→|\bcont\.?\s*$)", re.IGNORECASE)

SCRIPTURE_RE = re.compile(
    r"\b((?:1|2|3|I|II|III)?\s*(?:Genesis|Exodus|Leviticus|Numbers|Deuteronomy|Joshua|Judges|Ruth|"
    r"Samuel|Kings|Chronicles|Ezra|Nehemiah|Esther|Job|Psalms?|Proverbs|Ecclesiastes|"
    r"Isaiah|Jeremiah|Lamentations|Ezekiel|Daniel|Hosea|Joel|Amos|Obadiah|Jonah|Micah|"
    r"Nahum|Habakkuk|Zephaniah|Haggai|Zechariah|Malachi|Matthew|Mark|Luke|John|Acts|"
    r"Romans|Corinthians|Galatians|Ephesians|Philippians|Colossians|Thessalonians|"
    r"Timothy|Titus|Philemon|Hebrews|James|Peter|Jude|Revelation|Quran|Surah))\s+"
    r"(\d{1,3}:\d{1,3}(?:[-–]\d{1,3})?)\b"
)

def load_pages():
    raw = (ROOT / "pages_data.js").read_text(encoding="utf-8")
    idx = raw.find("[")
    return json.loads(raw[idx:].rstrip(" ;\n"))

def parse_range_bounds(range_str):
    # Parses "2021-08-25 to 2021-09-15" with +/- 7 days tolerance
    m = re.findall(r"(202[0-6]-\d{2}-\d{2})", range_str or "")
    if len(m) >= 2:
        try:
            d1 = datetime.strptime(m[0], "%Y-%m-%d")
            d2 = datetime.strptime(m[1], "%Y-%m-%d")
            return (d1.toordinal() - 7, d2.toordinal() + 7)
        except ValueError:
            pass
    return None

def parse_page_dates(text, bounds):
    # Check top 500 chars first (header area), then full page; preserve distinct dates in order
    for zone in (text[:500], text):
        candidates = []
        for m in MONTH_NAME_RE.finditer(zone):
            prefix = zone[max(0, m.start() - 32):m.start()]
            if PROSE_DATE_PREFIX_RE.search(prefix):
                continue
            mon = MONTHS[m.group(1).lower().rstrip(".")]
            day = int(m.group(2))
            yr = int(m.group(3))
            candidates.append((m.start(), yr, mon, day))
        for m2 in SLASH_DATE_RE.finditer(zone):
            mon = int(m2.group(1))
            day = int(m2.group(2))
            yr = int(m2.group(3))
            if yr < 100:
                yr += 2000
            candidates.append((m2.start(), yr, mon, day))
        candidates.sort(key=lambda item: item[0])
        seen = []
        for _pos, yr, mon, day in candidates:
            try:
                dt = datetime(yr, mon, day)
            except ValueError:
                continue
            if bounds and not (bounds[0] <= dt.toordinal() <= bounds[1]):
                continue
            label = dt.strftime("%b %-d, %Y")
            if label not in seen:
                seen.append(label)
        if seen:
            return seen
    return []

def main():
    pages = load_pages()
    meta_by_page = {}
    last_date_by_vol = {}
    prev_was_cont_by_vol = {}
    explicit_count = 0
    carried_count = 0

    for p in pages:
        g = p["g"]
        vol = p.get("v", "")
        txt = p.get("x") or ""
        range_str = p.get("d", "")
        bounds = parse_range_bounds(range_str)

        found_dates = parse_page_dates(txt, bounds)
        found = found_dates[0] if found_dates else None
        if found:
            last_date_by_vol[vol] = found_dates[-1]
            date_label = found
            date_exact = True
            explicit_count += 1
        elif vol in last_date_by_vol:
            is_cont = prev_was_cont_by_vol.get(vol, False)
            date_label = f"{last_date_by_vol[vol]} (cont.)" if is_cont else last_date_by_vol[vol]
            date_exact = is_cont
            carried_count += 1
        else:
            date_label = range_str
            date_exact = False

        tail = txt[-120:] if txt else ""
        prev_was_cont_by_vol[vol] = bool(CONT_RE.search(tail))

        refs = []
        seen_refs = set()
        for sm in SCRIPTURE_RE.finditer(txt):
            ref = f"{sm.group(1).strip()} {sm.group(2)}"
            if ref not in seen_refs:
                seen_refs.add(ref)
                refs.append(ref)

        entry = {}
        if date_label:
            entry["dt"] = date_label
            entry["ex"] = 1 if date_exact else 0
            if found and len(found_dates) > 1:
                entry["dts"] = found_dates
        if refs:
            entry["sc"] = refs[:6]
        if entry:
            meta_by_page[str(g)] = entry

    if OVERRIDES_PATH.exists():
        overrides = json.loads(OVERRIDES_PATH.read_text(encoding="utf-8"))
        for k, ov in overrides.items():
            meta_by_page.setdefault(str(k), {}).update(ov)

    js_blob = "window.PAGE_META = " + json.dumps(meta_by_page, separators=(",", ":"), ensure_ascii=False) + ";\n"
    SRC_JS_PATH.write_text(js_blob, encoding="utf-8")
    print(f"Resolved dates for {len(pages)} pages ({explicit_count} explicit, {carried_count} carried forward) -> {SRC_JS_PATH}.")

if __name__ == "__main__":
    main()
