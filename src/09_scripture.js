// Scripture Citation Detector, Inline Verse Verifier & Offline Bible/Quran Reader
(function initTwelveScripture() {
  if (typeof PAGES === "undefined" || !PAGES.length) return;
  const PAGE_BY_G = (window.Twelve && window.Twelve.PAGE_BY_G) || new Map(PAGES.map(p => [Number(p.g), p]));
  const drawer = document.getElementById("peek-drawer");
  const peekBodyEl = document.getElementById("peek-body");
  const peekSub = document.getElementById("peek-sub");

  // --- M. Scripture Citation Detector & Inline Verse Verifier (Bible & Quran) ---
  const scriptureCache = new Map();

  const BIBLE_BOOKS = [
    ["Genesis", ["Genesis", "Gen", "Gn"]],
    ["Exodus", ["Exodus", "Exod", "Ex"]],
    ["Leviticus", ["Leviticus", "Lev", "Lv"]],
    ["Numbers", ["Numbers", "Num", "Nm"]],
    ["Deuteronomy", ["Deuteronomy", "Deut", "Dt"]],
    ["Joshua", ["Joshua", "Josh", "Jos"]],
    ["Judges", ["Judges", "Judg", "Jdg"]],
    ["Ruth", ["Ruth", "Ru"]],
    ["1 Samuel", ["1 Samuel", "1 Sam", "1Sa", "I Samuel", "I Sam"]],
    ["2 Samuel", ["2 Samuel", "2 Sam", "2Sa", "II Samuel", "II Sam"]],
    ["1 Kings", ["1 Kings", "1 Kgs", "1Ki", "I Kings", "I Kgs"]],
    ["2 Kings", ["2 Kings", "2 Kgs", "2Ki", "II Kings", "II Kgs"]],
    ["1 Chronicles", ["1 Chronicles", "1 Chron", "1Ch", "I Chronicles", "I Chron"]],
    ["2 Chronicles", ["2 Chronicles", "2 Chron", "2Ch", "II Chronicles", "II Chron"]],
    ["Ezra", ["Ezra", "Ezr"]],
    ["Nehemiah", ["Nehemiah", "Neh", "Ne"]],
    ["Esther", ["Esther", "Esth", "Est"]],
    ["Job", ["Job", "Jb"]],
    ["Psalms", ["Psalms", "Psalm", "Ps", "Psa"]],
    ["Proverbs", ["Proverbs", "Prov", "Prv", "Pr"]],
    ["Ecclesiastes", ["Ecclesiastes", "Eccles", "Eccl", "Ecc"]],
    ["Song of Solomon", ["Song of Solomon", "Song of Songs", "Song", "SoS"]],
    ["Isaiah", ["Isaiah", "Isa", "Is"]],
    ["Jeremiah", ["Jeremiah", "Jer", "Je"]],
    ["Lamentations", ["Lamentations", "Lam", "La"]],
    ["Ezekiel", ["Ezekiel", "Ezek", "Eze"]],
    ["Daniel", ["Daniel", "Dan", "Dn"]],
    ["Hosea", ["Hosea", "Hos", "Ho"]],
    ["Joel", ["Joel", "Jl"]],
    ["Amos", ["Amos", "Am"]],
    ["Obadiah", ["Obadiah", "Obad", "Ob"]],
    ["Jonah", ["Jonah", "Jon"]],
    ["Micah", ["Micah", "Mic", "Mi"]],
    ["Nahum", ["Nahum", "Nah", "Na"]],
    ["Habakkuk", ["Habakkuk", "Hab", "Hb"]],
    ["Zephaniah", ["Zephaniah", "Zeph", "Zep"]],
    ["Haggai", ["Haggai", "Hag", "Hg"]],
    ["Zechariah", ["Zechariah", "Zech", "Zec"]],
    ["Malachi", ["Malachi", "Mal", "Ml"]],
    ["Matthew", ["Matthew", "Matt", "Mt"]],
    ["Mark", ["Mark", "Mk", "Mrk"]],
    ["Luke", ["Luke", "Lk", "Luk"]],
    ["John", ["John", "Jn", "Jhn"]],
    ["Acts", ["Acts", "Ac"]],
    ["Romans", ["Romans", "Rom", "Ro", "Rm"]],
    ["1 Corinthians", ["1 Corinthians", "1 Cor", "1Co", "I Corinthians", "I Cor"]],
    ["2 Corinthians", ["2 Corinthians", "2 Cor", "2Co", "II Corinthians", "II Cor"]],
    ["Galatians", ["Galatians", "Gal", "Ga"]],
    ["Ephesians", ["Ephesians", "Eph", "Ep"]],
    ["Philippians", ["Philippians", "Phil", "Php"]],
    ["Colossians", ["Colossians", "Col"]],
    ["1 Thessalonians", ["1 Thessalonians", "1 Thess", "1Th", "I Thessalonians", "I Thess"]],
    ["2 Thessalonians", ["2 Thessalonians", "2 Thess", "2Th", "II Thessalonians", "II Thess"]],
    ["1 Timothy", ["1 Timothy", "1 Tim", "1Ti", "I Timothy", "I Tim"]],
    ["2 Timothy", ["2 Timothy", "2 Tim", "2Ti", "II Timothy", "II Tim"]],
    ["Titus", ["Titus", "Tit", "Ti"]],
    ["Philemon", ["Philemon", "Phlm", "Phm"]],
    ["Hebrews", ["Hebrews", "Heb"]],
    ["James", ["James", "Jas", "Jm"]],
    ["1 Peter", ["1 Peter", "1 Pet", "1Pe", "I Peter", "I Pet"]],
    ["2 Peter", ["2 Peter", "2 Pet", "2Pe", "II Peter", "II Pet"]],
    ["1 John", ["1 John", "1 Jn", "1Jn", "I John", "I Jn"]],
    ["2 John", ["2 John", "2 Jn", "2Jn", "II John", "II Jn"]],
    ["3 John", ["3 John", "3 Jn", "3Jn", "III John", "III Jn"]],
    ["Jude", ["Jude", "Jud"]],
    ["Revelation", ["Revelation", "Revelations", "Rev", "Rv"]],
  ];

  const ALIAS_TO_BOOK = new Map();
  const ALL_ALIASES = [];
  for (const [canon, aliases] of BIBLE_BOOKS) {
    for (const a of aliases) {
      ALIAS_TO_BOOK.set(a.toLowerCase().replace(/\s+/g, " "), canon);
      ALL_ALIASES.push(a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+"));
    }
  }
  ALL_ALIASES.sort((a, b) => b.length - a.length);
  const BIBLE_REGEX = new RegExp(
    `(?:^|[^A-Za-z0-9_])(${ALL_ALIASES.join("|")})(?:\\.|\\b)\\s*(\\d{1,3})\\s*[:;.]\\s*(\\d{1,3})(?:\\s*[-–—]\\s*(\\d{1,3}))?\\b`,
    "gi"
  );

  const SURAH_NAMES = {
    "fatihah": 1, "baqarah": 2, "imran": 3, "nisa": 4, "maidah": 5, "anam": 6,
    "araf": 7, "anfal": 8, "tawbah": 9, "yunus": 10, "hud": 11, "yusuf": 12,
    "rad": 13, "ibrahim": 14, "hijr": 15, "nahl": 16, "isra": 17, "kahf": 18,
    "maryam": 19, "taha": 20, "anbiya": 21, "hajj": 22, "muminun": 23, "nur": 24,
    "furqan": 25, "shuara": 26, "naml": 27, "qasas": 28, "ankabut": 29, "rum": 30,
    "luqman": 31, "sajdah": 32, "ahzab": 33, "saba": 34, "fatir": 35, "yasin": 36,
    "saffat": 37, "sad": 38, "zumar": 39, "ghafir": 40, "fussilat": 41, "shura": 42,
    "zukhruf": 43, "dukhan": 44, "jathiyah": 45, "ahqaf": 46, "muhammad": 47,
    "fath": 48, "hujurat": 49, "qaf": 50, "dhariyat": 51, "tur": 52, "najm": 53,
    "qamar": 54, "rahman": 55, "waqiah": 56, "hadid": 57, "mujadila": 58,
    "hashr": 59, "mumtahanah": 60, "saff": 61, "jumuah": 62, "munafiqun": 63,
    "taghabun": 64, "talaq": 65, "tahrim": 66, "mulk": 67, "qalam": 68, "haqqah": 69,
    "maarij": 70, "nuh": 71, "jinn": 72, "muzzammil": 73, "muddaththir": 74,
    "qiyamah": 75, "insan": 76, "mursalat": 77, "naba": 78, "naziat": 79, "abasa": 80,
    "takwir": 81, "infitar": 82, "mutaffifin": 83, "inshiqaq": 84, "buruj": 85,
    "tariq": 86, "ala": 87, "ghashiyah": 88, "fajr": 89, "balad": 90, "shams": 91,
    "layl": 92, "duha": 93, "sharh": 94, "tin": 95, "alaq": 96, "qadr": 97,
    "bayyinah": 98, "zalzalah": 99, "adiyat": 100, "qariah": 101, "takathur": 102,
    "asr": 103, "humazah": 104, "fil": 105, "quraysh": 106, "maun": 107,
    "kawthar": 108, "kafirun": 109, "nasr": 110, "masad": 111, "ikhlas": 112,
    "falaq": 113, "nas": 114
  };
  const QURAN_NUM_REGEX = /\b(?:Qu['’]?r['’]?[aeo][nm]|Quraan|Surah|Sura|Q\.?)\s*(\d{1,3})\s*[:.;]\s*(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?\b/gi;
  const QURAN_NAME_REGEX = /\b(?:Surah\s+|Sura\s+|Al-)?([A-Za-z'’]{3,14})\s+(\d{1,3})\s*[:.;]\s*(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?\b/gi;

  function detectScriptureCitations(text) {
    if (!text) return [];
    const found = new Map();

    // 1. Quran numeric references: Quran 2:255, Surah 112:1-4, Q. 24:35
    let m;
    QURAN_NUM_REGEX.lastIndex = 0;
    while ((m = QURAN_NUM_REGEX.exec(text)) !== null) {
      const surah = Number(m[1]);
      const startAyah = Number(m[2]);
      const endAyah = m[3] ? Number(m[3]) : startAyah;
      if (surah >= 1 && surah <= 114 && startAyah >= 1) {
        const range = endAyah > startAyah ? `${startAyah}-${endAyah}` : `${startAyah}`;
        const key = `quran:${surah}:${range}`;
        if (!found.has(key)) {
          found.set(key, {
            kind: "quran",
            key,
            label: `Quran ${surah}:${range}`,
            surah,
            startAyah,
            endAyah,
          });
        }
      }
    }

    // 2. Named Surah references: Al-Baqarah 2:255, Surah Maryam 19:16
    QURAN_NAME_REGEX.lastIndex = 0;
    while ((m = QURAN_NAME_REGEX.exec(text)) !== null) {
      const rawName = m[1].toLowerCase().replace(/['’]/g, "");
      const surah = Number(m[2]);
      const startAyah = Number(m[3]);
      const endAyah = m[4] ? Number(m[4]) : startAyah;
      if (SURAH_NAMES[rawName] === surah && startAyah >= 1) {
        const range = endAyah > startAyah ? `${startAyah}-${endAyah}` : `${startAyah}`;
        const key = `quran:${surah}:${range}`;
        if (!found.has(key)) {
          found.set(key, {
            kind: "quran",
            key,
            label: `Quran ${surah}:${range}`,
            surah,
            startAyah,
            endAyah,
          });
        }
      }
    }

    // 3. Bible references
    BIBLE_REGEX.lastIndex = 0;
    while ((m = BIBLE_REGEX.exec(text)) !== null) {
      const aliasKey = m[1].toLowerCase().replace(/\s+/g, " ");
      const book = ALIAS_TO_BOOK.get(aliasKey);
      const chapter = Number(m[2]);
      const startVerse = Number(m[3]);
      const endVerse = m[4] ? Number(m[4]) : startVerse;
      if (book && chapter >= 1 && startVerse >= 1) {
        // Avoid "John 1:1" false-positive on "1 John 1:1"
        const prefixSlice = text.slice(Math.max(0, m.index - 4), m.index);
        if (/^(?:1|2|3|I|II|III)\s+$/i.test(prefixSlice) && !/^(?:1|2|3|I)\s/i.test(book)) {
          continue;
        }
        const range = endVerse > startVerse ? `${startVerse}-${endVerse}` : `${startVerse}`;
        const key = `bible:${book}:${chapter}:${range}`;
        if (!found.has(key)) {
          found.set(key, {
            kind: "bible",
            key,
            label: `${book} ${chapter}:${range}`,
            book,
            chapter,
            startVerse,
            endVerse,
          });
        }
      }
    }

    return Array.from(found.values());
  }

  let localKjvPromise = null;
  let localQuranPromise = null;

  function loadLocalKjv() {
    if (!localKjvPromise) {
      localKjvPromise = fetch("./ref/kjv.json").then(r => r.ok ? r.json() : null).catch(() => null);
    }
    return localKjvPromise;
  }

  function loadLocalQuran() {
    if (!localQuranPromise) {
      localQuranPromise = fetch("./ref/quran.json").then(r => r.ok ? r.json() : null).catch(() => null);
    }
    return localQuranPromise;
  }

  async function fetchScripturePassage(cite, bibleVersion = "kjv") {
    const cacheKey = `${cite.key}:${bibleVersion}`;
    if (scriptureCache.has(cacheKey)) return scriptureCache.get(cacheKey);

    if (cite.kind === "bible") {
      if (bibleVersion === "kjv") {
        const kjv = await loadLocalKjv();
        const bookObj = kjv && (kjv[cite.book] || (cite.book === "Song of Solomon" ? kjv["Song of Solomon"] : null));
        const chObj = bookObj && bookObj[String(cite.chapter)];
        if (chObj) {
          const parts = [];
          const maxV = Math.min(cite.endVerse, cite.startVerse + 12);
          for (let v = cite.startVerse; v <= maxV; v++) {
            if (chObj[String(v)]) parts.push(cite.endVerse > cite.startVerse ? `[${v}] ${chObj[String(v)]}` : chObj[String(v)]);
          }
          if (parts.length) {
            const result = {
              reference: cite.label,
              translation: "King James Version (Offline Local)",
              english: parts.join(" "),
              arabic: "",
              extUrl: `https://www.biblegateway.com/passage/?search=${encodeURIComponent(cite.label)}&version=KJV`,
              lexUrl: `https://www.blueletterbible.org/search/preSearch.cfm?Criteria=${encodeURIComponent(cite.label)}&t=KJV`,
            };
            scriptureCache.set(cacheKey, result);
            return result;
          }
        }
      }
      const q = encodeURIComponent(cite.label);
      const resp = await fetch(`https://bible-api.com/${q}?translation=${encodeURIComponent(bibleVersion)}`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      const result = {
        reference: data.reference || cite.label,
        translation: data.translation_name || bibleVersion.toUpperCase(),
        english: (data.text || "").replace(/\s+/g, " ").trim(),
        arabic: "",
        extUrl: `https://www.biblegateway.com/passage/?search=${encodeURIComponent(cite.label)}&version=KJV`,
        lexUrl: `https://www.blueletterbible.org/search/preSearch.cfm?Criteria=${encodeURIComponent(cite.label)}&t=KJV`,
      };
      scriptureCache.set(cacheKey, result);
      return result;
    } else {
      const qData = await loadLocalQuran();
      const sObj = qData && qData[String(cite.surah)];
      if (sObj && sObj.ayahs) {
        const maxSpan = Math.min(cite.endAyah, cite.startAyah + 12);
        const enParts = [];
        const arParts = [];
        for (let a = cite.startAyah; a <= maxSpan; a++) {
          const ay = sObj.ayahs[String(a)];
          if (ay) {
            if (ay.en) enParts.push(`[${a}] ${ay.en}`);
            if (ay.ar) arParts.push(`${ay.ar} ﴿${a}﴾`);
          }
        }
        if (enParts.length) {
          const range = cite.endAyah > cite.startAyah ? `${cite.startAyah}-${cite.endAyah}` : `${cite.startAyah}`;
          const result = {
            reference: `Quran ${cite.surah}:${range} — ${sObj.name} (${cite.surah})`,
            translation: "Sahih International + Uthmani Arabic (Offline Local)",
            english: enParts.join(" "),
            arabic: arParts.join(" "),
            extUrl: `https://quran.com/${cite.surah}/${range}`,
            lexUrl: `https://corpus.quran.com/wordbyword.jsp?chapter=${cite.surah}&verse=${cite.startAyah}`,
          };
          scriptureCache.set(cacheKey, result);
          return result;
        }
      }
      const maxSpan = Math.min(cite.endAyah, cite.startAyah + 7);
      const enParts = [];
      const arParts = [];
      let surahName = `Surah ${cite.surah}`;
      for (let a = cite.startAyah; a <= maxSpan; a++) {
        const resp = await fetch(`https://api.alquran.cloud/v1/ayah/${cite.surah}:${a}/editions/en.sahih,quran-uthmani`);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const payload = await resp.json();
        const editions = Array.isArray(payload.data) ? payload.data : [];
        const enEd = editions.find(e => e.edition && e.edition.identifier === "en.sahih") || editions[0];
        const arEd = editions.find(e => e.edition && e.edition.identifier === "quran-uthmani");
        if (enEd && enEd.surah && enEd.surah.englishName) {
          surahName = `${enEd.surah.englishName} (${cite.surah})`;
        }
        if (enEd && enEd.text) enParts.push(`[${a}] ${enEd.text.trim()}`);
        if (arEd && arEd.text) arParts.push(`${arEd.text.trim()} ﴿${a}﴾`);
      }
      const range = cite.endAyah > cite.startAyah ? `${cite.startAyah}-${cite.endAyah}` : `${cite.startAyah}`;
      const result = {
        reference: `Quran ${cite.surah}:${range} — ${surahName}`,
        translation: "Sahih International + Uthmani Arabic",
        english: enParts.join(" "),
        arabic: arParts.join(" "),
        extUrl: `https://quran.com/${cite.surah}/${range}`,
        lexUrl: `https://corpus.quran.com/wordbyword.jsp?chapter=${cite.surah}&verse=${cite.startAyah}`,
      };
      scriptureCache.set(cacheKey, result);
      return result;
    }
  }

  function compareVerseWithOcr(verseText, ocrText) {
    const clean = (s) =>
      (s || "")
        .toLowerCase()
        .replace(/\[\d+\]/g, " ")
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 4);
    const verseWords = Array.from(new Set(clean(verseText)));
    const ocrSet = new Set(clean(ocrText));
    if (!verseWords.length) return { ratio: 0, matched: [], missing: [] };
    const matched = verseWords.filter((w) => ocrSet.has(w));
    const missing = verseWords.filter((w) => !ocrSet.has(w));
    return {
      ratio: matched.length / verseWords.length,
      matched,
      missing,
    };
  }

  function getPageOcrText(pg) {
    if (!pg) return "";
    if (typeof pg.x === "string") return pg.x;
    if (typeof pg.text === "string") return pg.text;
    if (typeof pg.ocr === "string") return pg.ocr;
    if (typeof pg.t === "string") return pg.t;
    return "";
  }

  function renderScriptureBarForPage(g) {
    if (typeof PAGE_BY_G === "undefined" || !peekBodyEl) return;
    const p = PAGE_BY_G.get(Number(g));
    if (!p) return;
    const spreadActive = typeof window.__twelveIsSpread === "function" ? window.__twelveIsSpread() : Boolean(drawer && drawer.classList.contains("is-wide"));
    const pNext = spreadActive ? PAGE_BY_G.get(Number(g) + 1) : null;
    const t1 = getPageOcrText(p);
    const t2 = getPageOcrText(pNext);
    const combinedText = t2 ? `${t1}\n${t2}` : t1;

    const existingBar = document.getElementById("peek-scripture-bar");
    if (existingBar) existingBar.remove();
    const existingCard = document.getElementById("peek-scripture-card");
    if (existingCard) existingCard.remove();
    const repositionZenMeta = () => {
      const subEl = document.getElementById("peek-sub");
      if (subEl && subEl.style.position === "fixed" && window.Twelve && typeof window.Twelve.setZenMetaPeek === "function") {
        window.Twelve.setZenMetaPeek(true, false);
      }
    };

    const citations = detectScriptureCitations(combinedText);
    if (!citations.length) { repositionZenMeta(); return; }

    const bar = document.createElement("div");
    bar.id = "peek-scripture-bar";
    bar.style.cssText =
      "display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:7px 12px;margin:0 0 8px 0;background:rgba(212,175,55,0.08);border:1px solid rgba(212,175,55,0.25);border-radius:8px;font-size:0.74rem;";
    bar.innerHTML = `<span style="color:#f5d77f;font-weight:600;">Scripture (${citations.length}):</span>`;

    const card = document.createElement("div");
    card.id = "peek-scripture-card";
    card.style.cssText =
      "display:none;margin:0 0 10px 0;padding:10px 12px;background:rgba(15,23,42,0.92);border:1px solid rgba(212,175,55,0.38);border-radius:8px;font-size:0.82rem;line-height:1.5;color:#f3efe6;";

    let activeKey = null;
    let bibleVersion = "kjv";

    async function showCitation(cite) {
      activeKey = cite.key;
      bar.querySelectorAll("button[data-sc-key]").forEach((b) => {
        b.classList.toggle("is-starred", b.dataset.scKey === cite.key);
      });
      card.style.display = "block";
        const subEl = document.getElementById("peek-sub");
        const metaBtn = document.getElementById("peek-meta-toggle-btn");
        if (subEl && !subEl.classList.contains("is-collapsed")) {
          subEl.classList.add("is-collapsed");
          if (metaBtn) {
            metaBtn.textContent = "Info";
            metaBtn.classList.remove("is-starred");
          }
          try { localStorage.setItem("twelve_peek_meta_open_v1", "0"); } catch (_e) {}
        }
      card.innerHTML = `<div style="color:#a8a29e;">Verifying <strong>${cite.label}</strong>...</div>`;

      try {
        const res = await fetchScripturePassage(cite, bibleVersion);
        if (activeKey !== cite.key) return;
        const cmp = compareVerseWithOcr(res.english, combinedText);
        const pct = Math.round(cmp.ratio * 100);
        let badge = `<span style="color:#a8a29e;">Reference only (${pct}% word overlap)</span>`;
        if (pct >= 75) {
          badge = `<span style="color:#81c995;font-weight:600;">Verbatim / close quote match (${pct}%)</span>`;
        } else if (pct >= 35) {
          badge = `<span style="color:#f5d77f;font-weight:600;">Partial quote / paraphrase (${pct}%)</span>`;
        }

        const missingHtml =
          pct >= 30 && cmp.missing.length && cmp.missing.length <= 10
            ? `<div style="margin-top:5px;font-size:0.73rem;color:#fca5a5;">Canonical words absent from OCR: <code>${cmp.missing.join(", ")}</code></div>`
            : "";

        const versionToggle =
          cite.kind === "bible"
            ? `<select id="peek-sc-ver" style="background:rgba(255,255,255,0.08);border:1px solid rgba(212,175,55,0.3);border-radius:5px;color:#f3efe6;font-size:0.71rem;padding:2px 5px;">
                 <option value="kjv" ${bibleVersion === "kjv" ? "selected" : ""}>KJV</option>
                 <option value="web" ${bibleVersion === "web" ? "selected" : ""}>WEB</option>
                 <option value="asv" ${bibleVersion === "asv" ? "selected" : ""}>ASV</option>
               </select>`
            : "";

        card.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
            <div>
              <strong style="color:#f5d77f;">${res.reference}</strong>
              <span style="font-size:0.71rem;color:#a8a29e;"> &bull; ${res.translation}</span>
            </div>
            <div style="display:flex;align-items:center;gap:6px;">
              ${versionToggle}
              <button type="button" id="peek-sc-open-reader" class="btn-card-act is-starred" style="padding:1px 7px;font-size:0.71rem;">Read Chapter</button>
              <a href="${res.extUrl}" target="_blank" rel="noopener" style="color:#8ab4f8;font-size:0.72rem;text-decoration:none;">Web &nearr;</a>
              <a href="${res.lexUrl}" target="_blank" rel="noopener" style="color:#81c995;font-size:0.72rem;text-decoration:none;">Original Lexicon &nearr;</a>
              <button type="button" id="peek-sc-close" class="btn-card-act" style="padding:1px 7px;">&times;</button>
            </div>
          </div>
          ${res.arabic ? `<div dir="rtl" lang="ar" style="font-size:1.05rem;line-height:1.85;color:#fde68a;margin-bottom:6px;padding:6px 8px;background:rgba(255,255,255,0.04);border-radius:6px;">${res.arabic}</div>` : ""}
          <div style="color:#e7e5e4;">${res.english}</div>
          <div style="margin-top:6px;font-size:0.73rem;">OCR Check: ${badge}</div>
          ${missingHtml}
        `;

        const openReaderBtn = document.getElementById("peek-sc-open-reader");
        if (openReaderBtn) {
          openReaderBtn.addEventListener("click", () => {
            if (window.openScriptureReader) window.openScriptureReader(cite);
          });
        }
        const closeBtnEl = document.getElementById("peek-sc-close");
        if (closeBtnEl) {
          closeBtnEl.addEventListener("click", () => {
            card.style.display = "none";
            activeKey = null;
            bar.querySelectorAll("button[data-sc-key]").forEach((b) => b.classList.remove("is-starred"));
          });
        }
        const verSel = document.getElementById("peek-sc-ver");
        if (verSel) {
          verSel.addEventListener("change", () => {
            bibleVersion = verSel.value;
            showCitation(cite);
          });
        }
      } catch (err) {
        if (activeKey !== cite.key) return;
        card.innerHTML = `<div style="color:#fca5a5;">Could not load ${cite.label} (${err && err.message ? err.message : "network error"}). <a href="https://www.google.com/search?q=${encodeURIComponent(cite.label)}" target="_blank" style="color:#8ab4f8;">Search externally &nearr;</a></div>`;
      }
    }

    for (const cite of citations) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn-card-act";
      btn.dataset.scKey = cite.key;
      btn.style.cssText = "padding:2px 8px;font-size:0.72rem;";
      btn.textContent = cite.label;
      btn.addEventListener("click", () => {
        if (activeKey === cite.key && card.style.display !== "none") {
          card.style.display = "none";
          activeKey = null;
          btn.classList.remove("is-starred");
        } else {
          showCitation(cite);
        }
      });
      bar.appendChild(btn);
    }

    bar.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:6px 14px;margin:0;background:rgba(212,175,55,0.10);border-bottom:1px solid rgba(212,175,55,0.28);font-size:0.75rem;flex-shrink:0;";
    card.style.cssText = "display:none;margin:0;padding:10px 14px;background:rgba(15,23,42,0.96);border-bottom:1px solid rgba(212,175,55,0.40);font-size:0.82rem;line-height:1.5;color:#f3efe6;flex-shrink:0;max-height:36vh;overflow-y:auto;";
    if (peekBodyEl && peekBodyEl.parentNode) {
      peekBodyEl.parentNode.insertBefore(bar, peekBodyEl);
      peekBodyEl.parentNode.insertBefore(card, peekBodyEl);
    }
  }

  window.addEventListener("twelve:pagechange", (e) => {
    const g = e.detail && e.detail.g;
    renderScriptureBarForPage(g);
  });


  // --- O. Full Offline Bible & Quran Reader + Verse Lookup Modal ('b') ---
  const scReaderBackdrop = document.createElement("div");
  scReaderBackdrop.id = "twelve-scripture-reader";
  scReaderBackdrop.className = "shortcut-modal-backdrop";
  scReaderBackdrop.innerHTML = `
    <div class="shortcut-modal" role="dialog" aria-modal="true" aria-label="Bible & Quran Reader" style="max-width:860px;width:94vw;max-height:88vh;display:flex;flex-direction:column;padding:14px 16px;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding-bottom:10px;border-bottom:1px solid rgba(255,255,255,0.1);">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <strong style="font-size:0.96rem;color:#f5d77f;">Scripture Reader</strong>
          <button type="button" id="scr-corpus-bible" class="btn-card-act is-starred" style="padding:3px 10px;font-size:0.75rem;">Bible (KJV)</button>
          <button type="button" id="scr-corpus-quran" class="btn-card-act" style="padding:3px 10px;font-size:0.75rem;">Quran (Sahih + Arabic)</button>
        </div>
        <div style="display:flex;align-items:center;gap:6px;">
          <input type="text" id="scr-quick-jump" placeholder="Jump (e.g. John 1:1, 6:18) or search text..." style="width:240px;max-width:46vw;background:rgba(255,255,255,0.08);border:1px solid rgba(212,175,55,0.35);border-radius:6px;color:#f3efe6;padding:4px 9px;font-family:'JetBrains Mono',monospace;font-size:0.76rem;" />
          <button type="button" id="scr-quick-go" class="btn-card-act is-starred" style="padding:4px 9px;font-size:0.75rem;">Go</button>
          <button type="button" id="scr-close" class="btn-card-act" style="padding:3px 9px;">&times;</button>
        </div>
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:8px 0;border-bottom:1px solid rgba(255,255,255,0.07);">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          <select id="scr-book-sel" style="background:rgba(255,255,255,0.08);border:1px solid rgba(212,175,55,0.3);border-radius:6px;color:#f3efe6;padding:4px 8px;font-size:0.78rem;max-width:220px;"></select>
          <select id="scr-chap-sel" style="background:rgba(255,255,255,0.08);border:1px solid rgba(212,175,55,0.3);border-radius:6px;color:#f3efe6;padding:4px 8px;font-size:0.78rem;"></select>
          <select id="scr-verse-sel" style="background:rgba(255,255,255,0.08);border:1px solid rgba(212,175,55,0.3);border-radius:6px;color:#f3efe6;padding:4px 8px;font-size:0.78rem;"></select>
          <label id="scr-ar-wrap" style="display:none;align-items:center;gap:4px;font-size:0.74rem;color:#d6d3d1;cursor:pointer;margin-left:4px;">
            <input type="checkbox" id="scr-show-ar" checked /> Arabic
          </label>
        </div>
        <div style="display:flex;align-items:center;gap:6px;">
          <button type="button" id="scr-prev-chap" class="btn-card-act" style="padding:3px 9px;font-size:0.74rem;">&larr; Prev</button>
          <button type="button" id="scr-next-chap" class="btn-card-act" style="padding:3px 9px;font-size:0.74rem;">Next &rarr;</button>
        </div>
      </div>

      <div id="scr-body" style="flex:1;overflow-y:auto;padding:12px 6px 8px 4px;line-height:1.72;font-size:0.9rem;color:#f3efe6;">
        <div style="color:#a8a29e;">Loading offline corpus...</div>
      </div>
    </div>
  `;
  document.body.appendChild(scReaderBackdrop);

  const scrBibleBtn = document.getElementById("scr-corpus-bible");
  const scrQuranBtn = document.getElementById("scr-corpus-quran");
  const scrBookSel = document.getElementById("scr-book-sel");
  const scrChapSel = document.getElementById("scr-chap-sel");
  const scrVerseSel = document.getElementById("scr-verse-sel");
  const scrArWrap = document.getElementById("scr-ar-wrap");
  const scrShowAr = document.getElementById("scr-show-ar");
  const scrBody = document.getElementById("scr-body");
  const scrQuickJump = document.getElementById("scr-quick-jump");
  const scrQuickGo = document.getElementById("scr-quick-go");
  const scrPrevBtn = document.getElementById("scr-prev-chap");
  const scrNextBtn = document.getElementById("scr-next-chap");

  let scrState = {
    corpus: "bible", // "bible" | "quran"
    book: "Genesis",
    chapter: 1,
    surah: 1,
    highlightVerse: null,
  };

  function syncScrCorpusButtons() {
    scrBibleBtn.classList.toggle("is-starred", scrState.corpus === "bible");
    scrQuranBtn.classList.toggle("is-starred", scrState.corpus === "quran");
    scrArWrap.style.display = scrState.corpus === "quran" ? "inline-flex" : "none";
  }

  async function renderScrView() {
    syncScrCorpusButtons();
    scrBody.innerHTML = `<div style="color:#a8a29e;">Loading...</div>`;

    if (scrState.corpus === "bible") {
      const kjv = await loadLocalKjv();
      if (!kjv) {
        scrBody.innerHTML = `<div style="color:#fca5a5;">Offline KJV corpus (<code>./ref/kjv.json</code>) not found.</div>`;
        return;
      }
      const books = Object.keys(kjv);
      if (!kjv[scrState.book]) scrState.book = books[0] || "Genesis";
      scrBookSel.innerHTML = books.map(b => `<option value="${esc(b)}" ${b === scrState.book ? "selected" : ""}>${esc(b)}</option>`).join("");

      const bookObj = kjv[scrState.book] || {};
      const chaps = Object.keys(bookObj).map(Number).sort((a, b) => a - b);
      if (!bookObj[String(scrState.chapter)]) scrState.chapter = chaps[0] || 1;
      scrChapSel.innerHTML = chaps.map(c => `<option value="${c}" ${c === scrState.chapter ? "selected" : ""}>Ch. ${c}</option>`).join("");

      const chObj = bookObj[String(scrState.chapter)] || {};
      const verses = Object.keys(chObj).map(Number).sort((a, b) => a - b);
      scrVerseSel.innerHTML = `<option value="">All (${verses.length} vv.)</option>` +
        verses.map(v => `<option value="${v}" ${v === scrState.highlightVerse ? "selected" : ""}>v. ${v}</option>`).join("");

      const extUrl = `https://www.biblegateway.com/passage/?search=${encodeURIComponent(scrState.book + " " + scrState.chapter)}&version=KJV`;
      let html = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <h3 style="margin:0;font-size:1.05rem;color:#f5d77f;">${esc(scrState.book)} ${scrState.chapter} <span style="font-size:0.75rem;color:#a8a29e;font-weight:400;">(King James Version)</span></h3>
        <a href="${extUrl}" target="_blank" rel="noopener" style="color:#8ab4f8;font-size:0.74rem;text-decoration:none;">BibleGateway &nearr;</a>
      </div>`;

      for (const v of verses) {
        const isHl = scrState.highlightVerse === v;
        html += `<div id="scr-v-${v}" style="padding:5px 8px;margin-bottom:4px;border-radius:6px;${isHl ? "background:rgba(212,175,55,0.2);border-left:3px solid #f5d77f;" : ""}">
          <span style="color:#f5d77f;font-family:'JetBrains Mono',monospace;font-size:0.75rem;margin-right:6px;">${v}</span>
          <span>${esc(chObj[String(v)])}</span>
        </div>`;
      }
      scrBody.innerHTML = html;
    } else {
      const qData = await loadLocalQuran();
      if (!qData) {
        scrBody.innerHTML = `<div style="color:#fca5a5;">Offline Quran corpus (<code>./ref/quran.json</code>) not found.</div>`;
        return;
      }
      const surahNums = Object.keys(qData).map(Number).sort((a, b) => a - b);
      if (!qData[String(scrState.surah)]) scrState.surah = 1;
      scrBookSel.innerHTML = surahNums.map(n => {
        const nm = (qData[String(n)] && qData[String(n)].name) || `Surah ${n}`;
        return `<option value="${n}" ${n === scrState.surah ? "selected" : ""}>${n}. ${esc(nm)}</option>`;
      }).join("");

      const sObj = qData[String(scrState.surah)];
      const ayahsObj = (sObj && sObj.ayahs) || {};
      const ayahNums = Object.keys(ayahsObj).map(Number).sort((a, b) => a - b);
      scrChapSel.innerHTML = `<option value="${scrState.surah}">Surah ${scrState.surah}</option>`;
      scrVerseSel.innerHTML = `<option value="">All (${ayahNums.length} ayahs)</option>` +
        ayahNums.map(a => `<option value="${a}" ${a === scrState.highlightVerse ? "selected" : ""}>Ayah ${a}</option>`).join("");

      const showAr = scrShowAr && scrShowAr.checked;
      const extUrl = `https://quran.com/${scrState.surah}`;
      let html = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <h3 style="margin:0;font-size:1.05rem;color:#f5d77f;">Surah ${scrState.surah}: ${esc(sObj.name || "")} <span style="font-size:0.75rem;color:#a8a29e;font-weight:400;">(Sahih International${showAr ? " + Uthmani" : ""})</span></h3>
        <a href="${extUrl}" target="_blank" rel="noopener" style="color:#8ab4f8;font-size:0.74rem;text-decoration:none;">Quran.com &nearr;</a>
      </div>`;

      for (const a of ayahNums) {
        const ay = ayahsObj[String(a)] || {};
        const isHl = scrState.highlightVerse === a;
        html += `<div id="scr-v-${a}" style="padding:7px 9px;margin-bottom:6px;border-radius:6px;border-bottom:1px solid rgba(255,255,255,0.05);${isHl ? "background:rgba(212,175,55,0.2);border-left:3px solid #f5d77f;" : ""}">
          ${showAr && ay.ar ? `<div dir="rtl" lang="ar" style="font-size:1.12rem;line-height:1.9;color:#fde68a;margin-bottom:4px;">${esc(ay.ar)} <span style="font-size:0.82rem;color:#f5d77f;">﴿${a}﴾</span></div>` : ""}
          <div><span style="color:#f5d77f;font-family:'JetBrains Mono',monospace;font-size:0.75rem;margin-right:6px;">${scrState.surah}:${a}</span><span>${esc(ay.en || "")}</span></div>
        </div>`;
      }
      scrBody.innerHTML = html;
    }

    if (scrState.highlightVerse) {
      const targetEl = document.getElementById(`scr-v-${scrState.highlightVerse}`);
      if (targetEl) {
        setTimeout(() => targetEl.scrollIntoView({ behavior: "smooth", block: "center" }), 40);
      }
    } else {
      scrBody.scrollTop = 0;
    }
  }

  async function runScrQuickQuery(raw) {
    const q = (raw || "").trim();
    if (!q) return;

    // 1. Try citation match first (e.g. "John 1:1", "Gen 3", "Quran 6:18", or bare "6:18" when in Quran mode)
    const cites = detectScriptureCitations(q);
    if (cites.length) {
      const c = cites[0];
      if (c.kind === "bible") {
        scrState.corpus = "bible";
        scrState.book = c.book;
        scrState.chapter = c.chapter;
        scrState.highlightVerse = c.startVerse;
      } else {
        scrState.corpus = "quran";
        scrState.surah = c.surah;
        scrState.highlightVerse = c.startAyah;
      }
      await renderScrView();
      return;
    }

    // Bare "Book Chapter" (e.g. "Romans 8" or "Psalms 23")
    const bookChapMatch = q.match(/^([1-3]?\s*[A-Za-z]+(?:\s+of\s+[A-Za-z]+)?)\s+(\d{1,3})$/i);
    if (bookChapMatch) {
      const canon = ALIAS_TO_BOOK.get(bookChapMatch[1].toLowerCase().replace(/\s+/g, " "));
      if (canon) {
        scrState.corpus = "bible";
        scrState.book = canon;
        scrState.chapter = Number(bookChapMatch[2]);
        scrState.highlightVerse = null;
        await renderScrView();
        return;
      }
    }

    // Bare "surah:ayah" (e.g. "6:18") or surah number (e.g. "112")
    const surahAyahMatch = q.match(/^(\d{1,3})\s*:\s*(\d{1,3})$/);
    if (surahAyahMatch && Number(surahAyahMatch[1]) >= 1 && Number(surahAyahMatch[1]) <= 114) {
      scrState.corpus = "quran";
      scrState.surah = Number(surahAyahMatch[1]);
      scrState.highlightVerse = Number(surahAyahMatch[2]);
      await renderScrView();
      return;
    }

    // 2. Otherwise perform full-text phrase/keyword search across Bible & Quran
    const needle = q.toLowerCase();
    scrBody.innerHTML = `<div style="color:#a8a29e;">Searching Bible &amp; Quran for "${esc(q)}"...</div>`;
    const [kjv, qData] = await Promise.all([loadLocalKjv(), loadLocalQuran()]);
    const hits = [];

    if (kjv) {
      for (const [bName, chaps] of Object.entries(kjv)) {
        for (const [cNum, verses] of Object.entries(chaps)) {
          for (const [vNum, txt] of Object.entries(verses)) {
            if (txt.toLowerCase().includes(needle)) {
              hits.push({ corpus: "bible", book: bName, chapter: Number(cNum), verse: Number(vNum), ref: `${bName} ${cNum}:${vNum}`, text: txt });
              if (hits.length >= 60) break;
            }
          }
          if (hits.length >= 60) break;
        }
        if (hits.length >= 60) break;
      }
    }
    if (qData && hits.length < 100) {
      for (const [sNum, sObj] of Object.entries(qData)) {
        for (const [aNum, ay] of Object.entries(sObj.ayahs || {})) {
          if ((ay.en || "").toLowerCase().includes(needle)) {
            hits.push({ corpus: "quran", surah: Number(sNum), verse: Number(aNum), ref: `Quran ${sNum}:${aNum} (${sObj.name})`, text: ay.en });
            if (hits.length >= 100) break;
          }
        }
        if (hits.length >= 100) break;
      }
    }

    if (!hits.length) {
      scrBody.innerHTML = `<div style="color:#fca5a5;">No verses matched "${esc(q)}".</div>`;
      return;
    }

    scrBody.innerHTML = `<div style="font-size:0.78rem;color:#a8a29e;margin-bottom:8px;">Showing ${hits.length}${hits.length >= 100 ? "+" : ""} matching verses (click any result to read in full chapter context):</div>` +
      hits.map((h, idx) => `
        <div data-scr-hit="${idx}" style="padding:7px 9px;margin-bottom:6px;background:rgba(255,255,255,0.04);border:1px solid rgba(212,175,55,0.2);border-radius:6px;cursor:pointer;">
          <strong style="color:#f5d77f;font-size:0.8rem;">${esc(h.ref)}</strong>
          <div style="font-size:0.85rem;color:#e7e5e4;margin-top:2px;">${esc(h.text)}</div>
        </div>
      `).join("");

    scrBody.querySelectorAll("[data-scr-hit]").forEach((el) => {
      el.addEventListener("click", async () => {
        const h = hits[Number(el.dataset.scrHit)];
        if (!h) return;
        if (h.corpus === "bible") {
          scrState.corpus = "bible";
          scrState.book = h.book;
          scrState.chapter = h.chapter;
          scrState.highlightVerse = h.verse;
        } else {
          scrState.corpus = "quran";
          scrState.surah = h.surah;
          scrState.highlightVerse = h.verse;
        }
        await renderScrView();
      });
    });
  }

  window.openScriptureReader = async function(initialCite = null) {
    if (initialCite) {
      if (initialCite.kind === "bible") {
        scrState.corpus = "bible";
        scrState.book = initialCite.book;
        scrState.chapter = initialCite.chapter;
        scrState.highlightVerse = initialCite.startVerse || null;
      } else if (initialCite.kind === "quran") {
        scrState.corpus = "quran";
        scrState.surah = initialCite.surah;
        scrState.highlightVerse = initialCite.startAyah || null;
      }
    }
    scReaderBackdrop.classList.add("open");
    await renderScrView();
  };

  scrBibleBtn.addEventListener("click", () => { scrState.corpus = "bible"; scrState.highlightVerse = null; renderScrView(); });
  scrQuranBtn.addEventListener("click", () => { scrState.corpus = "quran"; scrState.highlightVerse = null; renderScrView(); });
  scrBookSel.addEventListener("change", () => {
    scrState.highlightVerse = null;
    if (scrState.corpus === "bible") { scrState.book = scrBookSel.value; scrState.chapter = 1; }
    else { scrState.surah = Number(scrBookSel.value); }
    renderScrView();
  });
  scrChapSel.addEventListener("change", () => {
    scrState.highlightVerse = null;
    if (scrState.corpus === "bible") scrState.chapter = Number(scrChapSel.value);
    renderScrView();
  });
  scrVerseSel.addEventListener("change", () => {
    scrState.highlightVerse = scrVerseSel.value ? Number(scrVerseSel.value) : null;
    renderScrView();
  });
  if (scrShowAr) scrShowAr.addEventListener("change", () => renderScrView());
  scrPrevBtn.addEventListener("click", () => {
    scrState.highlightVerse = null;
    if (scrState.corpus === "bible") {
      scrState.chapter = Math.max(1, scrState.chapter - 1);
    } else {
      scrState.surah = Math.max(1, scrState.surah - 1);
    }
    renderScrView();
  });
  scrNextBtn.addEventListener("click", () => {
    scrState.highlightVerse = null;
    if (scrState.corpus === "bible") {
      scrState.chapter += 1;
    } else {
      scrState.surah = Math.min(114, scrState.surah + 1);
    }
    renderScrView();
  });
  scrQuickGo.addEventListener("click", () => runScrQuickQuery(scrQuickJump.value));
  scrQuickJump.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); runScrQuickQuery(scrQuickJump.value); }
  });
  scReaderBackdrop.addEventListener("click", (e) => {
    if (e.target === scReaderBackdrop || e.target.id === "scr-close") scReaderBackdrop.classList.remove("open");
  });

  document.addEventListener("click", (e) => {
    const btn = e.target && e.target.closest ? e.target.closest("#peek-scripture-reader-btn, #main-scripture-reader-btn") : null;
    if (btn) {
      e.preventDefault();
      if (typeof window.openScriptureReader === "function") {
        window.openScriptureReader();
      }
    }
  });

  // Press 'b' anywhere (not typing in an input) to open the Bible & Quran Reader
  document.addEventListener("keydown", (e) => {
    const tag = (e.target && e.target.tagName) || "";
    if (["INPUT", "TEXTAREA", "SELECT"].includes(tag) || (e.target && e.target.isContentEditable)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key && e.key.toLowerCase() === "b") {
      e.preventDefault();
      window.openScriptureReader();
    }
  });

  window.__twelveRenderScriptureForPage = renderScriptureBarForPage;

  // Render immediately if #peek-drawer was already opened during initial URL state hydration
  if (drawer && drawer.classList.contains("open")) {
    const starBtnEl = document.getElementById("peek-star-btn");
    const urlP = new URLSearchParams(location.search.slice(1)).get("p");
    const initialG = Number((starBtnEl && starBtnEl.dataset && starBtnEl.dataset.g) || urlP || 0);
    if (initialG > 0) renderScriptureBarForPage(initialG);
  }

})();
