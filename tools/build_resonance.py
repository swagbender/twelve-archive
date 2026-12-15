#!/usr/bin/env python3
"""Compute cross-corpus resonance neighbors across all pages into src/00_resonance_data.js."""
import json
import math
import re
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

STOPWORDS = {
    "the", "and", "for", "are", "but", "not", "you", "all", "can", "her", "was", "one",
    "our", "out", "day", "get", "has", "him", "his", "how", "man", "new", "now", "old",
    "see", "two", "way", "who", "boy", "did", "its", "let", "put", "say", "she", "too",
    "use", "with", "have", "this", "will", "your", "from", "they", "know", "want", "been",
    "good", "much", "some", "time", "very", "when", "come", "here", "just", "like", "long",
    "make", "many", "more", "over", "such", "take", "than", "them", "well", "were", "what",
    "into", "only", "other", "then", "also", "back", "after", "first", "even", "most", "made",
    "find", "give", "hand", "high", "keep", "last", "left", "life", "live", "look", "need",
    "part", "real", "same", "seem", "show", "tell", "turn", "used", "work", "year", "book",
    "page", "volume", "remembrance", "twelve", "chapter", "verse", "that", "there",
    "their", "which", "would", "could", "should", "about", "where", "while", "through",
    "between", "under", "again", "being", "thing", "things", "upon", "each", "both",
    "does", "done", "ever", "few", "own", "shall", "unto", "thee", "thou", "thy", "hath",
    "doth", "may", "might", "must", "canst", "art", "whose", "whom"
}

TOKEN_RE = re.compile(r"[a-z]{3,}")


def load_pages_from_js(path: Path) -> list[dict]:
    raw = path.read_text(encoding="utf-8")
    m = re.search(r"(?:const|var|let)\s+PAGES\s*=\s*(\[[\s\S]*?\])\s*;?\s*(?://.*)?$", raw)
    if not m:
        m = re.search(r"(?:const|var|let)\s+PAGES\s*=\s*(\[[\s\S]*\])\s*;?", raw)
    if not m:
        raise ValueError(f"Could not parse PAGES array from {path}")
    return json.loads(m.group(1))


def load_window_json(path: Path, var_name: str) -> dict:
    if not path.is_file():
        return {}
    raw = path.read_text(encoding="utf-8")
    m = re.search(rf"window\.{re.escape(var_name)}\s*=\s*(\{{[\s\S]*\}})\s*;?\s*$", raw)
    if not m:
        return {}
    return json.loads(m.group(1))


def tokenize(text: str) -> list[str]:
    return [t for t in TOKEN_RE.findall(str(text or "").lower()) if t not in STOPWORDS]


def extract_year(date_str: str) -> str:
    m = re.search(r"\b(202[1-6])\b", str(date_str or ""))
    return m.group(1) if m else ""


def main() -> None:
    pages = load_pages_from_js(ROOT / "pages_data.js")
    themes_data = load_window_json(ROOT / "src" / "00_themes_data.js", "THEMES_DATA")
    figures_data = load_window_json(ROOT / "src" / "00_figures_data.js", "FIGURES_DATA")

    themes_by_page = themes_data.get("byPage") or {}
    figures_by_page = figures_data.get("byPage") or {}

    n_docs = len(pages)
    if n_docs == 0:
        raise RuntimeError("No pages found in pages_data.js")

    doc_tokens: list[Counter] = []
    doc_motifs: list[list[str]] = []
    df: Counter = Counter()

    for p in pages:
        g_key = str(p.get("g"))
        toks = tokenize(p.get("x", ""))
        cnt = Counter(toks)
        doc_tokens.append(cnt)
        for term in cnt:
            df[term] += 1

        motifs: list[str] = []
        for th in themes_by_page.get(g_key, []):
            short_th = re.sub(r"\s*\([^)]*\)", "", str(th)).strip()
            if short_th and short_th not in motifs:
                motifs.append(short_th)
        for fg in figures_by_page.get(g_key, []):
            fg_s = str(fg).strip()
            if fg_s and fg_s not in motifs:
                motifs.append(fg_s)
        doc_motifs.append(motifs[:5])

    idf = {
        term: math.log((1.0 + n_docs) / (1.0 + freq)) + 1.0
        for term, freq in df.items()
    }

    vectors: list[dict[str, float]] = []
    posting: defaultdict[str, list[tuple[int, float]]] = defaultdict(list)

    for idx, cnt in enumerate(doc_tokens):
        if not cnt:
            vectors.append({})
            continue
        max_tf = max(cnt.values())
        weights: dict[str, float] = {}
        norm_sq = 0.0
        for term, freq in cnt.items():
            tf = 0.25 + 0.75 * (freq / max_tf)
            w = tf * idf[term]
            weights[term] = w
            norm_sq += w * w
        norm = math.sqrt(norm_sq) or 1.0
        for term in list(weights.keys()):
            nw = weights[term] / norm
            weights[term] = nw
            posting[term].append((idx, nw))
        vectors.append(weights)

    resonance_map: dict[str, list[list]] = {}
    top_k = 8

    for i, p_i in enumerate(pages):
        g_i = int(p_i["g"])
        v_i = str(p_i.get("v") or "")
        yr_i = extract_year(p_i.get("d") or "")
        vec_i = vectors[i]
        motifs_i = set(doc_motifs[i])

        if not vec_i and not motifs_i:
            resonance_map[str(g_i)] = []
            continue

        scores: defaultdict[int, float] = defaultdict(float)
        for term, w_i in vec_i.items():
            for j, w_j in posting.get(term, ()):
                if i == j:
                    continue
                scores[j] += w_i * w_j

        scored_candidates: list[tuple[float, int, list[str]]] = []
        for j, base_sim in scores.items():
            if base_sim <= 0.02:
                continue
            shared = [m for m in doc_motifs[j] if m in motifs_i]
            motif_bonus = min(0.24, 0.06 * len(shared))
            prox_penalty = 0.78 if abs(i - j) <= 3 else 1.0
            final_sim = (base_sim + motif_bonus) * prox_penalty
            scored_candidates.append((final_sim, j, shared))

        scored_candidates.sort(key=lambda item: item[0], reverse=True)

        picked: list[tuple[float, int, list[str]]] = []
        picked_indices: set[int] = set()

        for sim, j, shared in scored_candidates[:5]:
            picked.append((sim, j, shared))
            picked_indices.add(j)

        distant_added = 0
        for sim, j, shared in scored_candidates[5:]:
            if distant_added >= 3 or len(picked) >= top_k:
                break
            p_j = pages[j]
            yr_j = extract_year(p_j.get("d") or "")
            v_j = str(p_j.get("v") or "")
            if (yr_i and yr_j and yr_i != yr_j) or (v_i and v_j and v_i != v_j):
                picked.append((sim, j, shared))
                picked_indices.add(j)
                distant_added += 1

        for sim, j, shared in scored_candidates:
            if len(picked) >= top_k:
                break
            if j not in picked_indices:
                picked.append((sim, j, shared))
                picked_indices.add(j)

        picked.sort(key=lambda item: item[0], reverse=True)
        max_s = picked[0][0] if picked else 1.0
        entries = []
        for sim, j, shared in picked[:top_k]:
            pct = max(1, min(99, int(round((sim / max(max_s, 1e-6)) * 96))))
            entries.append([int(pages[j]["g"]), pct, shared[:3]])

        resonance_map[str(g_i)] = entries

    out_path = ROOT / "src" / "00_resonance_data.js"
    out_path.write_text(
        "// Auto-generated by tools/build_resonance.py — Cross-Corpus Resonance neighbors\n"
        f"window.TWELVE_RESONANCE = {json.dumps(resonance_map, separators=(',', ':'))};\n",
        encoding="utf-8",
    )
    print(f"Wrote resonance index for {len(resonance_map)} pages -> {out_path.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
