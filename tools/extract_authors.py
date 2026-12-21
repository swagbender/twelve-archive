#!/usr/bin/env python3
"""Scan VLM-cleaned Twelve Archive pages for known authors and discover new candidates."""
import json
import os
import re
import sqlite3
from collections import Counter, defaultdict
from pathlib import Path


AUTHOR_BIOS = {'Carl Jung': 'Swiss psychiatrist and founder of analytical psychology; explored the collective unconscious, archetypes, shadow work, and individuation.', 'Helena Blavatsky': 'Co-founder of the Theosophical Society; synthesized Eastern philosophy, comparative religion, and Western esotericism in Isis Unveiled and The Secret Doctrine.', 'Plato': 'Athenian philosopher and student of Socrates; authored the Republic, Phaedo, and Symposium, shaping Western metaphysics and the theory of Forms.', 'Anna Kingsford': 'English physician, mystic, and anti-vivisectionist; co-authored The Perfect Way, interpreting Christianity through esoteric and Neoplatonic symbolism.', 'Baruch Spinoza': 'Dutch rationalist philosopher; argued in Ethics for a unified substance (God or Nature) and grounded freedom in understanding necessity.', 'Aldous Huxley': 'English writer and philosopher; bridged literature, mysticism, and science in The Perennial Philosophy and The Doors of Perception.', 'Aristotle': 'Greek philosopher and polymath; founded formal logic, virtue ethics, and empirical metaphysics in the Nicomachean Ethics and Metaphysics.', 'Socrates': "Classical Athenian philosopher; pioneered the Socratic method of dialectical questioning and ethics as preserved in Plato's dialogues.", 'Sigmund Freud': 'Austrian neurologist and founder of psychoanalysis; introduced the unconscious mind, repression, dream interpretation, and the id/ego/superego.', 'Paracelsus': 'Swiss Renaissance physician and alchemist; pioneered medical chemistry and framed healing through microcosm-macrocosm correspondences.', 'Friedrich Nietzsche': 'German philosopher and cultural critic; examined values, will to power, eternal recurrence, and self-overcoming in Thus Spoke Zarathustra.', 'Hermes Trismegistus': 'Mythic sage of late antiquity attributed as author of the Corpus Hermeticum and Emerald Tablet; foundational figure of Western Hermeticism.', 'Pico della Mirandola': 'Italian Renaissance humanist; sought to harmonize Platonism, Kabbalah, and Christianity in his Oration on the Dignity of Man.', 'Origen': 'Early Christian theologian and Alexandrian scholar; pioneered allegorical biblical exegesis and systematic theology in On First Principles.', 'Kahlil Gibran': 'Lebanese-American poet and philosopher; best known for The Prophet, blending mystical insight with aphorisms on love, work, and freedom.', 'Immanuel Kant': 'German Enlightenment philosopher; reshaped epistemology and ethics in the Critique of Pure Reason by defining the limits and categories of reason.', 'Jordan Peterson': 'Canadian clinical psychologist and author; synthesizes Jungian archetypes, mythology, and evolutionary psychology in Maps of Meaning and 12 Rules for Life.', 'Malcolm X': 'American Muslim minister and human rights activist; traced personal transformation and racial justice in his autobiography.', 'Walter Russell': 'American polymath and sculptor; proposed a light- and wave-based cosmology of rhythmic balanced interchange in The Universal One.', 'Emanuel Swedenborg': 'Swedish scientist and Christian mystic; described spiritual correspondences between the material and heavenly realms in Heaven and Hell.', 'Seneca': 'Roman Stoic philosopher and statesman; wrote practical essays and letters on resilience, mortality, anger, and living well.', 'Dante Alighieri': "Italian poet and theologian; mapped the soul's moral and spiritual ascent through Inferno, Purgatorio, and Paradiso in The Divine Comedy.", 'Meister Eckhart': 'German Dominican theologian and mystic; preached radical interior detachment and direct union of the soul with the divine ground.', 'Cicero': 'Roman statesman, orator, and philosopher; transmitted Greek philosophical schools into Latin and shaped Western rhetoric and civic ethics.', 'Marcus Aurelius': 'Roman emperor and Stoic philosopher; recorded private reflections on duty, self-command, and impermanence in his Meditations.', 'René Descartes': "French philosopher and mathematician; initiated modern philosophy through methodical doubt, mind-body dualism, and 'I think, therefore I am.'", 'Arthur Schopenhauer': 'German philosopher; cast the world as blind striving Will and drew on Eastern thought in exploring suffering, art, and compassion.', 'Mani': '3rd-century Persian prophet and founder of Manichaeism; taught a cosmic dualism between Light and Darkness and the redemption of trapped light.', 'Sophocles': 'Classical Athenian tragedian; explored fate, moral law, and self-knowledge in Oedipus Rex and Antigone.', 'Albert Einstein': 'German-born theoretical physicist; revolutionized concepts of space, time, and energy through relativity and reflected on science and religion.', 'Fyodor Dostoevsky': 'Russian novelist; probed free will, guilt, faith, and nihilism in Crime and Punishment, The Idiot, and The Brothers Karamazov.', 'Epictetus': 'Greek Stoic philosopher born into slavery; taught in Discourses and the Enchiridion to separate what is within our control from what is not.', 'Rainer Maria Rilke': 'Bohemian-Austrian poet; explored solitude, inwardness, and artistic devotion in Letters to a Young Poet and the Duino Elegies.', 'Voltaire': 'French Enlightenment writer and satirist; championed tolerance and reason while lampooning dogma and naive optimism in Candide.', 'Confucius': 'Chinese philosopher; emphasized moral cultivation, filial piety, ritual propriety, and humane governance in the Analects.', 'G.W.F. Hegel': 'German idealist philosopher; analyzed the dialectical unfolding of history and self-consciousness in the Phenomenology of Spirit.', 'Søren Kierkegaard': 'Danish philosopher and theologian; father of Christian existentialism, focusing on anxiety, subjectivity, and the leap of faith.', 'Thomas Hobbes': 'English political philosopher; argued in Leviathan that a strong sovereign social contract prevents a chaotic state of nature.', 'Lao Tzu': 'Ancient Chinese sage credited with the Tao Te Ching; foundational voice of Taoism teaching harmony with the Tao and effortless action (wu wei).', 'Manly P. Hall': 'Canadian author and esoteric scholar; compiled comparative symbolism, mythology, and mystery traditions in The Secret Teachings of All Ages.', 'C.S. Lewis': 'British scholar, novelist, and Christian apologist; explored ethics, myth, and theology in Mere Christianity and The Screwtape Letters.', 'David Hume': 'Scottish Enlightenment empiricist; challenged causality, induction, and rationalist metaphysics through skeptical inquiry.', 'John Locke': 'English philosopher and physician; foundational thinker of empiricism, tabula rasa, and liberal theories of natural rights and government.'}

ROOT = Path(__file__).resolve().parent.parent
DB_PATH = Path(os.environ.get("TWELVE_DB_PATH", Path.home() / ".cache/twelve/twelve_search.db"))
KNOWN_PATH = ROOT / "data" / "known_authors.json"
CANDIDATES_PATH = ROOT / "data" / "author_candidates.json"
OUT_JS_PATH = ROOT / "authors_data.js"
SRC_JS_PATH = ROOT / "src/00_authors_data.js"
DOCS_JS_PATH = ROOT / "docs/authors_data.js"

# Ambiguous single words that need capitalized context or explicit author names
CASE_SENSITIVE_ALIASES = {"Republic", "Apology", "Meditations", "Discourses", "Locke", "Kant", "Hume", "Jung"}

STOP_BIGRAMS = {
    "The", "God", "Quran", "Qur", "Genesis", "Isaiah", "John", "World", "Matthew",
    "Exodus", "Self", "Mark", "Luke", "This", "Meaning", "Deception", "Jeremiah",
    "Jesus", "One", "You", "Critique", "Man", "Christian", "The Republic", "Christ",
    "And", "Psalms", "For", "Revelation", "That", "Ezekiel", "Not", "Acts", "Courage",
    "All", "There", "When", "Proverbs", "Romans", "Gang", "Only", "They", "Buddha",
    "Wisdom", "Amos", "Zechariah", "Book Of", "Volume I", "Volume II", "Volume III",
    "New York", "Los Angeles", "United States", "Holy Spirit", "Jesus Christ",
    "Lord God", "Old Testament", "New Testament", "San Francisco", "Orange County",
    "Santa Monica", "Huntington Beach", "First Corinthians", "Second Corinthians",
    "Saint Paul", "King James", "God Himself"
}

def load_pages():
    pdata = ROOT / "pages_data.js"
    if pdata.exists():
        raw = pdata.read_text(encoding="utf-8")
        idx = raw.find("[")
        if idx >= 0:
            return json.loads(raw[idx:].rstrip(" ;\n"))
    if DB_PATH.exists():
        conn = sqlite3.connect(str(DB_PATH))
        cols = [r[1] for r in conn.execute("PRAGMA table_info(pages)").fetchall()]
        g_col = next((c for c in ("g", "global_page", "page_id", "id", "rowid") if c in cols), "rowid")
        text_col = next((c for c in ("clean_text", "text", "ocr_text", "raw_text", "x") if c in cols), cols[-1])
        vol_col = next((c for c in ("vol", "volume", "v") if c in cols), "''")
        local_col = next((c for c in ("local_page", "page", "page_num", "l") if c in cols), "0")
        date_col = next((c for c in ("date_str", "date", "d") if c in cols), "''")
        rows = conn.execute(
            f"SELECT {g_col}, {vol_col}, {local_col}, {date_col}, {text_col} FROM pages ORDER BY {g_col} ASC"
        ).fetchall()
        conn.close()
        return [
            {"g": int(r[0]), "v": str(r[1] or ""), "l": int(r[2] or 0), "d": str(r[3] or ""), "x": str(r[4] or "")}
            for r in rows
        ]
    raise FileNotFoundError("Neither pages_data.js nor twelve_search.db was found.")

def main():
    known = json.loads(KNOWN_PATH.read_text(encoding="utf-8"))
    pages = load_pages()

    compiled = {}
    all_known_tokens = set()
    for author, meta in known.items():
        aliases = meta.get("aliases") or [author]
        pats = []
        for al in aliases:
            all_known_tokens.add(al.lower())
            flags = 0 if al in CASE_SENSITIVE_ALIASES else re.IGNORECASE
            pats.append(re.compile(r"\b" + re.escape(al) + r"\b", flags))
        compiled[author] = (meta, pats)

    author_pages = defaultdict(list)
    page_authors = defaultdict(list)
    citation_candidates = Counter()
    cit_re = re.compile(r"(?:[—–]\s*|\bby\s+)([A-Z][a-z]{2,}(?:\s+(?:[A-Z]\.|de|del|della|von|van|al-))?\s+[A-Z][a-z]{2,})")

    for p in pages:
        g = p["g"]
        txt = p.get("x") or ""
        if not txt:
            continue

        for author, (meta, pats) in compiled.items():
            matched_alias = None
            for pat in pats:
                m = pat.search(txt)
                if m:
                    matched_alias = m.group(0)
                    break
            if matched_alias:
                author_pages[author].append({
                    "g": g,
                    "v": p.get("v", ""),
                    "l": p.get("l", 0),
                    "d": p.get("d", ""),
                    "m": matched_alias,
                })
                page_authors[str(g)].append(author)

        for cm in cit_re.finditer(txt):
            cand = cm.group(1).strip()
            if cand not in STOP_BIGRAMS and cand.lower() not in all_known_tokens:
                citation_candidates[cand] += 1

    authors_list = []
    for author, (meta, _pats) in compiled.items():
        hits = author_pages.get(author, [])
        vol_counts = Counter(h["v"] for h in hits)
        authors_list.append({
            "name": author,
            "era": meta.get("era", ""),
            "domain": meta.get("domain", ""),
            "bio": meta.get("bio") or AUTHOR_BIOS.get(author, ""),
            "aliases": meta.get("aliases", [author]),
            "count": len(hits),
            "vols": {
                "I": vol_counts.get("I", 0),
                "II": vol_counts.get("II", 0),
                "III": vol_counts.get("III", 0),
            },
            "pages": hits,
        })

    authors_list.sort(key=lambda item: (-item["count"], item["name"]))

    payload = {
        "totalPagesScanned": len(pages),
        "authors": authors_list,
        "byPage": dict(page_authors),
    }

    js_blob = "window.AUTHORS_DATA = " + json.dumps(payload, separators=(",", ":"), ensure_ascii=False) + ";\n"
    OUT_JS_PATH.write_text(js_blob, encoding="utf-8")
    SRC_JS_PATH.write_text(js_blob, encoding="utf-8")
    if DOCS_JS_PATH.parent.exists():
        DOCS_JS_PATH.write_text(js_blob, encoding="utf-8")

    top_cands = [
        {"candidate": name, "mentions": cnt}
        for name, cnt in citation_candidates.most_common(120)
        if cnt >= 2
    ]
    CANDIDATES_PATH.write_text(json.dumps(top_cands, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    matched_authors = sum(1 for a in authors_list if a["count"] > 0)
    print(f"Extracted {matched_authors}/{len(authors_list)} known authors across {len(pages)} pages -> {OUT_JS_PATH.name} ({OUT_JS_PATH.stat().st_size:,} bytes).")
    print(f"Wrote {len(top_cands)} unindexed citation candidates -> {CANDIDATES_PATH.name}.")

if __name__ == "__main__":
    main()
