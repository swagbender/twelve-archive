#!/usr/bin/env python3
import argparse, collections, json, os, re, sqlite3

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB_PATH = os.path.expanduser("~/.cache/twelve/twelve_search.db")
FIXES_PATH = os.path.join(ROOT, "data", "ocr_fixes.json")

DIGIT_SUBS = str.maketrans({"0": "o", "1": "l", "5": "s", "6": "b", "8": "b", "9": "g", "3": "e", "7": "t"})

def edit_dist_le2(a, b):
    if abs(len(a) - len(b)) > 2:
        return False
    dp = list(range(len(a) + 1))
    for j, cb in enumerate(b, 1):
        prev, dp[0] = dp[0], j
        for i, ca in enumerate(a, 1):
            tmp = dp[i]
            dp[i] = prev if ca == cb else 1 + min(prev, dp[i], dp[i - 1])
            prev = tmp
    return dp[-1] <= 2

def load_dict_words(extra_words=()):
    words = set()
    dict_path = "/usr/share/dict/words"
    if os.path.exists(dict_path):
        with open(dict_path, "r", encoding="utf-8", errors="ignore") as f:
            for line in f:
                w = line.strip().lower()
                if w:
                    words.add(w)
    ref_dict = os.path.join(ROOT, "ref", "dict.json")
    if os.path.exists(ref_dict):
        try:
            with open(ref_dict, "r", encoding="utf-8") as f:
                words.update(k.strip().lower() for k in json.load(f).keys() if k.strip())
        except Exception:
            pass
    for w in extra_words:
        if w and isinstance(w, str):
            words.add(w.strip().lower())
    return words

def is_known_word(lw, dict_words):
    if lw in dict_words or lw in {"won't", "won’t", "can't", "can’t", "shan't", "shan’t", "ain't", "ain’t"}:
        return True
    for apos in ("'s", "’s", "n't", "n’t", "'re", "'ve", "'ll", "'d"):
        if lw.endswith(apos) and len(lw) > len(apos) + 2:
            base = lw[:-len(apos)]
            if base in dict_words or (base + "e") in dict_words:
                return True
    for apos in ("'s", "’s", "n't", "n’t", "'re", "'ve", "'ll", "'d"):
        if lw.endswith(apos) and len(lw) > len(apos) + 2:
            base = lw[:-len(apos)]
            if base in dict_words or (base + "e") in dict_words:
                return True
    if lw.endswith("ies") and len(lw) > 5 and (lw[:-3] + "y") in dict_words:
        return True
    for suf in ("s", "es", "ed", "ing", "ly", "er", "est", "eth", "ness", "ment", "tion", "ions"):
        if lw.endswith(suf) and len(lw) > len(suf) + 2:
            stem = lw[:-len(suf)]
            if stem in dict_words or (stem + "e") in dict_words:
                return True
    return False

def load_fixes():
    if os.path.exists(FIXES_PATH):
        with open(FIXES_PATH, "r", encoding="utf-8") as f:
            data = json.load(f)
        raw_reps = data.get("replacements", [])
        rep_map = {}
        if isinstance(raw_reps, dict):
            rep_map = dict(raw_reps)
        else:
            for item in raw_reps:
                if isinstance(item, (list, tuple)) and len(item) == 2:
                    key = re.sub(r"^\\b|\\b$", "", item[0])
                    rep_map[key] = item[1]
        return {
            "custom_words": list(data.get("custom_words", [])),
            "replacements": rep_map,
            "_raw_list": raw_reps if isinstance(raw_reps, list) else [],
        }
    return {"custom_words": [], "replacements": {}, "_raw_list": []}

def save_fixes(data):
    existing_pats = {item[0]: item[1] for item in data.get("_raw_list", []) if isinstance(item, (list, tuple)) and len(item) == 2}
    for k, v in data["replacements"].items():
        pat = k if k.startswith("\\b") else rf"\b{re.escape(k)}\b"
        existing_pats[pat] = v
    out = {
        "custom_words": sorted(set(data["custom_words"]), key=str.lower),
        "replacements": [[p, r] for p, r in existing_pats.items()],
    }
    with open(FIXES_PATH, "w", encoding="utf-8") as f:
        json.dump(out, f, indent=2, ensure_ascii=False)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=30, help="Max candidates to review")
    ap.add_argument("--list-only", action="store_true", help="Print candidates without prompting")
    ap.add_argument("--max-freq", type=int, default=15, help="Max token frequency to flag as OCR error (default 15)")
    args = ap.parse_args()

    conn = sqlite3.connect(DB_PATH)
    rows = conn.execute("SELECT volume, local_page, ocr_text FROM pages").fetchall()
    conn.close()

    counts = collections.Counter()
    examples = {}
    for vol, lp, txt in rows:
        for line in (txt or "").splitlines():
            for w in re.findall(r"\b[A-Za-z0-9][A-Za-z0-9'-]{3,}\b", line):
                counts[w] += 1
                if w not in examples:
                    examples[w] = (vol, lp, line.strip())

    common_lower = {}
    for w, c in counts.items():
        if c >= 12 and w.isalpha():
            lw = w.lower()
            if lw not in common_lower or c > common_lower[lw][1]:
                common_lower[lw] = (w, c)

    fixes = load_fixes()
    dict_words = load_dict_words(fixes.get("custom_words", []))
    existing_reps = fixes["replacements"]

    candidates = []
    for w, c in counts.items():
        if w in existing_reps or c > args.max_freq:
            continue
        # Skip valid hyphenated/ordinal codes like mid-20th, pg-26, 19th
        if re.fullmatch(r"(?:mid-)?\d+(?:st|nd|rd|th)|pg-\d+|[A-Z]-\d+", w, re.I):
            continue

        suggestion = None
        if any(ch.isalpha() for ch in w) and any(ch.isdigit() for ch in w):
            norm = w.lower().translate(DIGIT_SUBS)
            if norm in common_lower:
                suggestion = common_lower[norm][0]
            elif re.fullmatch(r"l\d+(?:st|nd|rd|th)", w):
                suggestion = "1" + w[1:]
        elif w.islower() and len(w) >= 5 and w not in common_lower and not is_known_word(w, dict_words):
            lw = w.lower()
            best = None
            for clw, (orig, cc) in common_lower.items():
                if abs(len(lw) - len(clw)) <= 1 and lw[0] == clw[0] and edit_dist_le2(lw, clw):
                    if best is None or cc > best[1]:
                        best = (orig, cc)
            if best:
                suggestion = best[0]

        if suggestion and suggestion.lower() != w.lower():
            if w[0].isupper() and suggestion[0].islower():
                suggestion = suggestion.capitalize()
            candidates.append((c, w, suggestion))

    candidates.sort(key=lambda x: (-x[0], x[1].lower()))
    candidates = candidates[:args.limit]

    if args.list_only:
        for c, w, sug in candidates:
            vol, lp, line = examples[w]
            print(f"[{c}x] {w:18s} -> {sug:18s} | Vol {vol} p.{lp}: {line[:70]}")
        return

    added = 0
    for c, w, sug in candidates:
        vol, lp, line = examples[w]
        print(f"\n[{c}x] {w}  -->  {sug}")
        print(f"  Context (Vol {vol} p.{lp}): {line}")
        ans = input(f"Accept '{w}' -> '{sug}'? [y]es / [n]o / or type custom replacement / [q]uit: ").strip()
        if ans.lower() == "q":
            break
        elif ans.lower() == "y":
            fixes["replacements"][w] = sug
            fixes["custom_words"].append(sug)
            added += 1
        elif ans and ans.lower() != "n":
            fixes["replacements"][w] = ans
            fixes["custom_words"].append(ans)
            added += 1

    if added:
        save_fixes(fixes)
        print(f"\nSaved {added} new fix(es) to {FIXES_PATH}.")
        print("Run `~/Desktop/Twelve/ocr_index.py --reclean` to apply them across all 9,610 pages.")
    else:
        print("\nNo changes saved.")

if __name__ == "__main__":
    main()
