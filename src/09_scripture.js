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
    `(?:^|[^A-Za-z0-9_])(${ALL_ALIASES.join("|")})(?:\\.|\\b)\\s*(\\d{1,3})\\s*[:;.]\\s*(\\d{1,3})(?:[ \\t]*[-–—][ \\t]*(\\d{1,3}))?(?![ \\t]*[:;.][ \\t]*\\d)\\b`,
    "gi"
  );
  const AMBIGUOUS_CHAPTER_ONLY = new Set([
    "job", "mark", "acts", "ruth", "esther", "song", "amos", "joel", "jude",
    "john", "james", "peter", "luke", "titus", "is", "am", "so", "no", "in", "on", "to", "us", "he", "me", "my", "or", "an", "as", "at", "by", "do", "go", "if", "it", "of", "up", "we"
  ]);
  const CHAPTER_ONLY_ALIASES = ALL_ALIASES.filter((a) => {
    const plain = a.replace(/\\/g, "").toLowerCase();
    return plain.length >= 3 && !AMBIGUOUS_CHAPTER_ONLY.has(plain);
  });
  const BIBLE_CHAPTER_REGEX = new RegExp(
    "(?:^|[^A-Za-z0-9_])(" + CHAPTER_ONLY_ALIASES.join("|") + ")(?:\\.|\\b)\\s*\\(?\\s*(\\d{1,3})(?!\\s*[:;.]\\s*\\d)(?:[ \\t]*[-–—][ \\t]*(\\d{1,3}))?\\b",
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
  const QURAN_NUM_REGEX = /\b(?:Qu['’]?r['’]?[aeo][nm]|Quraan|Surah|Sura|Q\.?)\s*(\d{1,3})(?:\s*[:.;]\s*(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?)?\b/gi;
  const QURAN_NAME_REGEX = /\b(?:Surah\s+|Sura\s+|Al-)?([A-Za-z'’]{3,14})\s+(\d{1,3})\s*[:.;]\s*(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?\b/gi;
  const QURAN_REV_REGEX = /\b(?:Chapter|Ch\.?|Surah|Sura)\s*(\d{1,3})\s*[,;:\-–—]?\s*(?:of\s+the\s+|of\s+|in\s+the\s+|in\s+)?(?:Qu['’]?r['’]?[aeo][nm]|Quraan)\b/gi;

  const OTHER_SCRIPTURES = [
    ["Upanishads (General)", /\bUpanishads?\b/i, (m, txt) => {
      const named = txt.slice(Math.max(0, m.index - 24), m.index).match(/\b(Brihadaranyaka|Chandogya|Mandukya|Mundaka|Katha|Taittiriya|Isha|Kena|Prashna|Aitareya|Shvetashvatara)\s*$/i);
      return named ? `${named[1][0].toUpperCase() + named[1].slice(1).toLowerCase()} Upanishad` : "Upanishads";
    }],
    ["Shvetashvatara Upanishad", /\bShvetashvatara\b/i],
    ["Mundaka Upanishad", /\bMundaka\b/i],
    ["Katha Upanishad", /\bKatha\s+Upanishad\b/i],
    ["Kena Upanishad", /\bKena\b(?:\s+Upanishad)?/i],
    ["Mandukya Upanishad", /\bMandukya\b/i],
    ["Chandogya Upanishad", /\bChandogya\b/i],
    ["Aitareya Upanishad / Brahmana", /\bAitareya\b/i],
    ["Book of Jubilees", /\b(?:Book of\s+)?Jubilees?\b(?:\s+(\d{1,2})\s*[:.;]\s*(\d{1,3}(?:\s*[-–—]\s*\d{1,3})?))?/i, (m) => {
      if (m[1] && m[2]) return `Book of Jubilees ${m[1]}:${m[2].replace(/\s+/g, "")}`;
      return "Book of Jubilees";
    }],
    ["Bhagavad Gita", /\bBhagavad[-\s]?Gita\b|\bGita\b/i, (_m, text) => {
      const before = /\bch(?:apter)?\.?\s*(\d+)[,\s]+(?:verses?|vv?\.?)\s*(\d+(?:\s*[-\u2013]\s*\d+)?)\s+(?:of\s+(?:the\s+)?)?["\u201c']?(?:Bhagavad[-\s]?Gita|Gita)\b/i.exec(text);
      const after = /\b(?:Bhagavad[-\s]?Gita|Gita)["\u201d']?[,\s]+(?:ch(?:apter)?\.?\s*)?(\d+)\s*(?::|,\s*(?:verses?|vv?\.?)\s*)\s*(\d+(?:\s*[-\u2013]\s*\d+)?)/i.exec(text);
      const hit = before || after;
      if (!hit) {
        if (/\bCosmic\s+Vision\b/i.test(text) || /\bspiritual\s+vision\b[\s\S]{0,60}\bmajestic\s+power\b/i.test(text)) {
          return "Bhagavad Gita 11:8";
        }
        const chOnly = /\b(?:Bhagavad[-\s]?Gita|Gita)["”']?[,\s]+(?:p(?:g|ages?|p)?\.?\s*[\d\s\-–,]+)?ch(?:apter)?\.?\s*(\d{1,2})\b/i.exec(text)
          || /\bch(?:apter)?\.?\s*(\d{1,2})\s+(?:of\s+(?:the\s+)?)?["“']?(?:Bhagavad[-\s]?Gita|Gita)\b/i.exec(text);
        if (chOnly) return `Bhagavad Gita ${chOnly[1]}:1`;
        return "Bhagavad Gita";
      }
      const ch = hit[1];
      const vs = hit[2].replace(/\s+/g, "").replace(/\u2013/g, "-");
      return `Bhagavad Gita ${ch}:${vs}`;
    }],
    ["Rig Veda", /\bRig[-\s]?Vedas?\b/i],
    ["Vedas", /\bVedas?\b/i],
    ["Dhammapada", /\bDhammapada\b/i],
    ["Diamond Sutra", /\bDiamond\s+Sutra\b/i],
    ["Yoga Sutras / Sutras", /\b(?:Yoga\s+)?Sutras?\b/i],
    ["Tao Te Ching", /\bTao\s+Te\s+Ching\b/i],
    ["Zohar", /\bZohar\b/i],
    ["Talmud", /\bTalmud\b/i],
    ["Midrash", /\bMidrash(?:\s+Bereshit\s+Rabbah)?\b/i],
    ["Torah", /\bTorah\b/i],
    ["Kabbalah", /\bKabbalah\b/i],
    ["1 Adam and Eve", /\b(?:(?:First|1st|1|I)\s+Book\s+of\s+Adam\s+(?:and|[&+])\s+Eve|(?:1|I)\s+Adam\s+(?:and|[&+])\s+Eve)\b(?:[,\s]+(?:ch(?:apter)?\.?\s*)?(\d{1,3})\s*[:.;]\s*(\d{1,3}(?:\s*[-–—]\s*\d{1,3})?))?/i, (m) => {
      if (m[1] && m[2]) return `1 Adam and Eve ${m[1]}:${m[2].replace(/\s+/g, "")}`;
      return "1 Adam and Eve";
    }],
    ["2 Adam and Eve", /\b(?:(?:Second|2nd|2|II)\s+Book\s+of\s+Adam\s+(?:and|[&+])\s+Eve|(?:2|II)\s+Adam\s+(?:and|[&+])\s+Eve)\b(?:[,\s]+(?:ch(?:apter)?\.?\s*)?(\d{1,3})\s*[:.;]\s*(\d{1,3}(?:\s*[-–—]\s*\d{1,3})?))?/i, (m) => {
      if (m[1] && m[2]) return `2 Adam and Eve ${m[1]}:${m[2].replace(/\s+/g, "")}`;
      return "2 Adam and Eve";
    }],
    ["2 Enoch", /\b(?:(?:2|II)\s+Enoch|Book\s+of\s+the\s+Secrets\s+of\s+Enoch)\b(?:\s+(\d{1,2})\s*[:.;]\s*(\d{1,3}(?:\s*[-–—]\s*\d{1,3})?))?/i, (m) => {
      if (m[1] && m[2]) return `2 Enoch ${m[1]}:${m[2].replace(/\s+/g, "")}`;
      return "2 Enoch";
    }],
    ["3 Enoch", /\b(?:3|III)\s+Enoch\b(?:\s+(\d{1,2})\s*[:.;]\s*(\d{1,3}(?:\s*[-–—]\s*\d{1,3})?))?/i, (m) => {
      if (m[1] && m[2]) return `3 Enoch ${m[1]}:${m[2].replace(/\s+/g, "")}`;
      return "3 Enoch";
    }],
    ["Book of Enoch", /\b(?:Book\s+of\s+)?Enoch\b/i],
    ["Gospel of Thomas", /\b(?:Infancy\s+)?Gospel\s+of\s+Thomas\b/i],
    ["Nag Hammadi Library", /\bNag\s+Hammadi\b/i],
    ["Apocrypha", /\bApocrypha\b/i],
    ["Avesta / Khordah-Avesta", /\b(?:Khordah[-\s])?Avesta\b/i],
    ["Enuma Elish", /\bEn[uû]ma\s+Eli(?:sh|[sš])\b(?:\s*,?\s*Tablet\s+(VII|VI|IV|V|III|II|I|[1-7])(?:\s*,?\s*Line\s+(\d{1,3}))?)?|\b(?:Marduk|Tiamat)\b/i, (m) => {
      const rMap = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7 };
      if (m[1]) {
        const tab = rMap[m[1].toUpperCase()] || m[1];
        return m[2] ? `Enuma Elish ${tab}:${m[2]}` : `Enuma Elish ${tab}:1`;
      }
      return "Enuma Elish";
    }],
    ["Egyptian Book of the Dead (Papyrus of Ani)", /\b(?:Egyptian\s+)?Book\s+of\s+(?:the\s+Dead|Going\s+Forth\s+by\s+Day)\b|\bPapyrus\s+of\s+Ani\b|\bOsiris\s+Ani\b/i],
    ["Book of Gates", /\b(?:Egyptian\s+)?Book\s+of\s+(?:the\s+)?Gates\b/i],
    ["Tabula Smaragdina", /\bTabula\s+Smaragdina\b|\bEmerald\s+Tablet\b/i],
    ["Parmenides — On Nature", /\bParmenides\b|\bWay\s+of\s+(?:Truth|Seeming|Opinion)\b/i],
    ["The Kybalion", /\bKybalion\b/i],
  ];

  function extractManuscriptSnippet(txt, matchIdx, matchLen, radius = 260) {
    const start = Math.max(0, matchIdx - radius);
    const end = Math.min(txt.length, matchIdx + matchLen + radius);
    let snip = txt.slice(start, end).replace(/\s+/g, " ").trim();
    if (start > 0) snip = "…" + snip;
    if (end < txt.length) snip = snip + "…";
    return snip;
  }

  function detectOtherScriptureCitations(text) {
    if (!text) return [];
    const found = new Map();
    for (const [canonLabel, rx, resolver] of OTHER_SCRIPTURES) {
      const flags = rx.flags.includes("g") ? rx.flags : rx.flags + "g";
      const grx = new RegExp(rx.source, flags);
      let m;
      while ((m = grx.exec(text)) !== null) {
        if (!m[0]) { grx.lastIndex++; continue; }
        // Skip "Upanishads (General)" if a specific Upanishad already matched on this page
        const label = resolver ? resolver(m, text) : canonLabel;
        if (label === "Upanishads" && Array.from(found.keys()).some(k => k.includes("Upanishad") && k !== "other:Upanishads")) {
          continue;
        }
        const key = `other:${label}`;
        if (!found.has(key)) {
          found.set(key, {
            kind: "other",
            key,
          label,
          snippet: extractManuscriptSnippet(text, m.index, m[0].length),
        });
        }
      }
    }
    return Array.from(found.values());
  }

  function detectScriptureCitations(text) {
    if (!text) return [];
    const found = new Map();

    // 1. Quran numeric references: Quran 2:255, Surah 112:1-4, Q. 24:35
    let m;
    QURAN_NUM_REGEX.lastIndex = 0;
    while ((m = QURAN_NUM_REGEX.exec(text)) !== null) {
      const surah = Number(m[1]);
      const hasAyah = Boolean(m[2]);
      if (surah < 1 || surah > 114) continue;
      if (hasAyah) {
        const startAyah = Number(m[2]);
        const endAyah = m[3] ? Number(m[3]) : startAyah;
        if (startAyah >= 1) {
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
      } else {
        // Require a full word (Quran/Qur'an/Surah/Sura) for bare surah citations so "Q. 2" won't false-match
        if (/^Q\.?\s/i.test(m[0])) continue;
        const key = `quran:${surah}:all`;
        if (!found.has(key)) {
          found.set(key, {
            kind: "quran",
            key,
            label: `Quran ${surah}`,
            surah,
            startAyah: null,
            endAyah: null,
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

    // 2b. Reversed Quran chapter references: Chapter 97, Qur'an
    QURAN_REV_REGEX.lastIndex = 0;
    while ((m = QURAN_REV_REGEX.exec(text)) !== null) {
      const surah = Number(m[1]);
      if (surah < 1 || surah > 114) continue;
      const key = `quran:${surah}:all`;
      if (!found.has(key)) {
        found.set(key, {
          kind: "quran",
          key,
          label: `Quran ${surah}`,
          surah,
          startAyah: null,
          endAyah: null,
        });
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
        // Handle same-book comma-separated continuations: "Isaiah 52:6, 64:2" and "Psalm 119:99-100, 102-103"
        let tail = text.slice(BIBLE_REGEX.lastIndex);
        let curChapter = chapter;
        let contRx = /^[ \t]*,[ \t]*(?:(\d{1,3})[ \t]*[:;.][ \t]*(\d{1,3})(?:[ \t]*[-–—][ \t]*(\d{1,3}))?|(\d{1,3})(?:[ \t]*[-–—][ \t]*(\d{1,3}))?)\b/;
        let cm;
        while ((cm = contRx.exec(tail)) !== null) {
          const hasChap = cm[1] !== undefined;
          const cChap = hasChap ? Number(cm[1]) : curChapter;
          const cStart = hasChap ? Number(cm[2]) : Number(cm[4]);
          const cEndRaw = hasChap ? cm[3] : cm[5];
          const cEnd = cEndRaw ? Number(cEndRaw) : cStart;
          if (hasChap && cChap >= 1) curChapter = cChap;
          if (cChap >= 1 && cStart >= 1) {
            const cRange = cEnd > cStart ? `${cStart}-${cEnd}` : `${cStart}`;
            const cKey = `bible:${book}:${cChap}:${cRange}`;
            if (!found.has(cKey)) {
              found.set(cKey, {
                kind: "bible",
                key: cKey,
                label: `${book} ${cChap}:${cRange}`,
                book,
                chapter: cChap,
                startVerse: cStart,
                endVerse: cEnd,
              });
            }
          }
          tail = tail.slice(cm[0].length);
        }
      }
    }

    // 4. Standalone Bible chapter references (e.g., "Isaiah 14", "Ezekiel 28")
    BIBLE_CHAPTER_REGEX.lastIndex = 0;
    while ((m = BIBLE_CHAPTER_REGEX.exec(text)) !== null) {
      const aliasKey = m[1].toLowerCase().replace(/\s+/g, " ");
      const book = ALIAS_TO_BOOK.get(aliasKey);
      const chapter = Number(m[2]);
      const rawEnd = m[3] ? Number(m[3]) : chapter;
      const endChapter = rawEnd >= chapter && rawEnd <= 150 ? rawEnd : chapter;
      if (book && chapter >= 1 && chapter <= 150) {
        const prefixSlice = text.slice(Math.max(0, m.index - 4), m.index);
        if (/^(?:1|2|3|I|II|III)\s+$/i.test(prefixSlice) && !/^(?:1|2|3|I)\s/i.test(book)) {
          continue;
        }
        const alreadyHasVerse = Array.from(found.keys()).some(k => k.startsWith(`bible:${book}:${chapter}:`));
        const key = endChapter > chapter
          ? `bible:${book}:${chapter}-${endChapter}:1`
          : `bible:${book}:${chapter}:1`;
        if (!alreadyHasVerse && !found.has(key)) {
          found.set(key, {
            kind: "bible",
            key,
            label: endChapter > chapter ? `${book} ${chapter}–${endChapter}` : `${book} ${chapter}`,
            book,
            chapter,
            endChapter,
            startVerse: 1,
            endVerse: 1,
            chapterOnly: true,
          });
        }
      }
    }

    return Array.from(found.values());
  }

  let localKjvPromise = null;
  let localQuranPromise = null;
  let localAncientPromise = null;

  const ANCIENT_WORK_META = {
    "Enuma Elish": {
      workKey: "Enuma Elish (Tablets I-VII)",
      subtitle: "Babylonian Creation Epic (Tablet I)",
      extUrl: "https://en.wikisource.org/wiki/The_Chaldean_Account_of_Genesis/Chapter_5",
      lexUrl: "https://etcsl.orinst.ox.ac.uk/",
    },
    "Egyptian Book of the Dead (Papyrus of Ani)": {
      workKey: "Book of the Dead (Papyrus of Ani)",
      subtitle: "Papyrus of Ani (Section 1)",
      extUrl: "https://en.wikisource.org/wiki/The_Egyptian_Book_of_the_Dead_(1901)",
      lexUrl: "https://www.britishmuseum.org/collection/object/Y_EA10470-1",
    },
    "Book of Gates": {
      workKey: "Book of Gates (Twelve Hours of the Duat)",
      subtitle: "New Kingdom Funerary Text (Twelve Gates)",
      extUrl: "https://www.sacred-texts.com/egy/gate/index.htm",
      lexUrl: "https://www.ucl.ac.uk/museums-static/digitalegypt/literature/religious/gates.html",
    },
    "Tabula Smaragdina": {
      workKey: "Tabula Smaragdina (Emerald Tablet)",
      subtitle: "Hermetic Alchemical Tablet",
      extUrl: "https://en.wikisource.org/wiki/The_Secret_Teachings_of_All_Ages/The_Hermetic_Axioms",
      lexUrl: "https://www.sacred-texts.com/alc/emerald.htm",
    },
    "Parmenides — On Nature": {
      workKey: "Parmenides — On Nature (Fragments)",
      subtitle: "Proem, Way of Truth & Way of Opinion",
      extUrl: "https://en.wikisource.org/wiki/Early_Greek_Philosophy/Parmenides_of_Elea",
      lexUrl: "https://www.perseus.tufts.edu/",
    },
    "Kabbalah": {
      workKey: "Kabbalah",
      subtitle: "Sefer Yetzirah — Book of Formation (W. Wynn Westcott)",
      extUrl: "https://archive.org/details/sepher-yetzirah",
    },
    "1 Adam and Eve": {
      workKey: "1 Adam and Eve",
      subtitle: "First Book of Adam and Eve (Forgotten Books of Eden, 1926)",
      extUrl: "https://archive.org/details/english-the-forgotten-books-of-eden_20240430",
    },
    "2 Adam and Eve": {
      workKey: "2 Adam and Eve",
      subtitle: "Second Book of Adam and Eve (Forgotten Books of Eden, 1926)",
      extUrl: "https://archive.org/details/english-the-forgotten-books-of-eden_20240430",
    },
    "2 Enoch": {
      workKey: "2 Enoch",
      subtitle: "2 Enoch — Book of the Secrets of Enoch (Morfill/Charles, 1896)",
      extUrl: "https://archive.org/details/bookofsecretsofe00morf",
    },
    "3 Enoch": {
      workKey: "3 Enoch",
      subtitle: "3 Enoch — The Hebrew Book of Enoch (Hugo Odeberg, 1928)",
      extUrl: "https://archive.org/details/HebrewBookOfEnochenoch3",
    },
    "Book of Jubilees": {
      workKey: "Book of Jubilees",
      subtitle: "Book of Jubilees (R.H. Charles, 1917)",
      extUrl: "https://en.wikisource.org/wiki/The_Book_of_Jubilees_(Charles)",
      lexUrl: "https://www.sacred-texts.com/bib/jub/index.htm",
    },
    "Bhagavad Gita": {
      workKey: "Bhagavad Gita",
      subtitle: "Song of the Lord (Chapters I-XVIII)",
      extUrl: "https://www.sacred-texts.com/hin/gita/index.htm",
      lexUrl: "https://www.holy-bhagavad-gita.org/",
    },
  };
  function getAncientMeta(label) {
    if (!label) return null;
    if (ANCIENT_WORK_META[label]) return ANCIENT_WORK_META[label];
    if (label.startsWith("Egyptian Book of the Dead")) return ANCIENT_WORK_META["Egyptian Book of the Dead (Papyrus of Ani)"];
    if (label.startsWith("Kabbalah")) return ANCIENT_WORK_META["Kabbalah"];
    if (label.startsWith("1 Adam and Eve")) return ANCIENT_WORK_META["1 Adam and Eve"];
    if (label.startsWith("2 Adam and Eve")) return ANCIENT_WORK_META["2 Adam and Eve"];
    if (label.startsWith("2 Enoch")) return ANCIENT_WORK_META["2 Enoch"];
    if (label.startsWith("3 Enoch")) return ANCIENT_WORK_META["3 Enoch"];
    if (label.startsWith("Book of Jubilees")) return ANCIENT_WORK_META["Book of Jubilees"];
    if (label.startsWith("Bhagavad Gita")) return ANCIENT_WORK_META["Bhagavad Gita"];
    if (label.startsWith("Enuma Elish")) return ANCIENT_WORK_META["Enuma Elish"];
    return null;
  }

  function loadLocalAncient() {
    if (!localAncientPromise) {
      localAncientPromise = fetch("./ref/ancient_texts.json?v=88bd6d63").then(r => r.ok ? r.json() : null).catch(() => null);
    }
    return localAncientPromise;
  }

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
    const ancMeta = cite.kind === "other" ? getAncientMeta(cite.label) : null;
    if (ancMeta) {
      const anc = await loadLocalAncient();
      const workKey = ancMeta.workKey;
      const cv = /\s(\d+):(\d+)(?:\s*-\s*(\d+))?/.exec(cite.label || "");
      const secKey = cv ? cv[1] : "1";
      const secObj = (anc && anc[workKey] && anc[workKey][secKey]) || {};
      let sampleLines;
      if (cv) {
        const startV = Number(cv[2]);
        const endV = cv[3] ? Number(cv[3]) : startV;
        sampleLines = [];
        for (let v = startV; v <= endV; v++) {
          if (secObj[String(v)]) sampleLines.push(`${v}. ${secObj[String(v)]}`);
        }
      }
      if (!sampleLines || !sampleLines.length) {
        sampleLines = Object.keys(secObj).map(Number).sort((a, b) => a - b).slice(0, 4).map(k => secObj[String(k)]);
      }
      return {
        reference: workKey,
        translation: ancMeta.subtitle,
        english: sampleLines.join(" ") || "Offline Ancient Text loaded.",
        arabic: "",
        extUrl: ancMeta.extUrl,
        lexUrl: ancMeta.lexUrl,
      };
    }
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
      const startA = cite.startAyah || 1;
      const endA = cite.endAyah || (sObj && sObj.ayahs ? Object.keys(sObj.ayahs).length : startA);
      if (sObj && sObj.ayahs) {
        const maxSpan = Math.min(endA, startA + 12);
        const enParts = [];
        const arParts = [];
        for (let a = startA; a <= maxSpan; a++) {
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
      const maxSpan = Math.min(endA, startA + 7);
      const enParts = [];
      const arParts = [];
      let surahName = `Surah ${cite.surah}`;
      for (let a = startA; a <= maxSpan; a++) {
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

  let scrReturnSnapshot = null;
  let scrSourceManuscriptG = null;
  let scrInModalListSnapshot = null;

  function captureInModalListState(fromCorpus, highlightKey) {
    if (fromCorpus !== "codex" && fromCorpus !== "saved") return;
    scrInModalListSnapshot = {
      corpus: fromCorpus,
      codexFilter: scrState.codexFilter,
      codexQuery: scrState.codexQuery,
      savedFilter: scrState.savedFilter,
      scrollTop: scrBody ? scrBody.scrollTop : 0,
      highlightKey: highlightKey || "",
    };
  }

  function renderInModalBackBar() {
    if (!scrInModalListSnapshot) return "";
    const label = scrInModalListSnapshot.corpus === "saved" ? "← Back to ★ Saved" : "← Back to In Codex";
    return `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px;margin-bottom:10px;border-radius:7px;background:rgba(212,175,55,0.12);border:1px solid rgba(212,175,55,0.35);">
      <button type="button" id="scr-inmodal-back-btn" class="btn-card-act is-starred" style="padding:2px 10px;font-size:0.74rem;color:#fde68a;">${label}</button>
      <span style="font-size:0.72rem;color:#a8a29e;">Return to your exact scroll position in the passage list</span>
    </div>`;
  }

  function captureScriptureReturnState(targetG, passageKey) {
    scrReturnSnapshot = {
      state: Object.assign({}, scrState),
      scrollTop: scrBody ? scrBody.scrollTop : 0,
      targetG: Number(targetG) || 0,
      passageKey: passageKey || "",
    };
  }

  window.__twelveHasScriptureReturn = function() {
    return Boolean(scrReturnSnapshot);
  };

  window.__twelveReturnToScripturePassages = async function() {
    const snap = scrReturnSnapshot;
    if (!snap) {
      if (typeof window.openScriptureReader === "function") window.openScriptureReader();
      return;
    }
    Object.assign(scrState, snap.state);
    scReaderBackdrop.classList.add("open");
    await renderScrView();
    if (scrBody) {
      scrBody.scrollTop = snap.scrollTop || 0;
      requestAnimationFrame(() => {
        if (scrBody) scrBody.scrollTop = snap.scrollTop || 0;
        const targetBtn = snap.targetG
          ? scrBody.querySelector(`[data-codex-open-g="${snap.targetG}"], [data-open-codex-g="${snap.targetG}"]`)
          : null;
        const cardEl = targetBtn && targetBtn.closest("div[style*='border-radius:8px']");
        if (cardEl) {
          const prevBorder = cardEl.style.borderColor;
          const prevBg = cardEl.style.background;
          cardEl.style.borderColor = "rgba(245, 215, 127, 0.85)";
          cardEl.style.background = "rgba(212, 175, 55, 0.14)";
          setTimeout(() => {
            cardEl.style.borderColor = prevBorder;
            cardEl.style.background = prevBg;
          }, 1800);
        }
      });
    }
  };

  // Lazy-loaded manual scripture overrides (e.g. unstated allusions like Isaiah 54:16)
  let _scriptureOverridesData = null;
  let _scriptureOverridesPromise = null;
  function loadScriptureOverrides(onReadyG) {
    if (_scriptureOverridesData) return _scriptureOverridesData;
    if (!_scriptureOverridesPromise) {
      _scriptureOverridesPromise = fetch("data/scripture_overrides.json")
        .then(r => (r.ok ? r.json() : {}))
        .then(d => {
          _scriptureOverridesData = d || {};
          if (onReadyG && typeof renderScriptureBarForPage === "function") {
            const cur = _scriptureOverridesData[String(onReadyG)];
            if (cur && cur.length) renderScriptureBarForPage(onReadyG);
          }
          return _scriptureOverridesData;
        })
        .catch(() => { _scriptureOverridesData = {}; return _scriptureOverridesData; });
    }
    return null;
  }

  function renderScriptureBarForPage(g) {
    try { updateSectionTagForPage(g); } catch (_e) {}
    if (typeof PAGE_BY_G === "undefined" || !peekBodyEl) return;
    const p = PAGE_BY_G.get(Number(g));
    if (!p) return;
    const spreadActive = typeof window.__twelveIsSpread === "function" ? window.__twelveIsSpread() : Boolean(drawer && drawer.classList.contains("is-wide"));
    const pNext = spreadActive ? PAGE_BY_G.get(Number(g) + 1) : null;
    const t1 = getPageOcrText(p);
    const t2 = getPageOcrText(pNext);
    const ovData = loadScriptureOverrides(Number(g));
    const ov1 = (ovData && ovData[String(Number(g))]) || [];
    const ov2 = (pNext && ovData && ovData[String(Number(g) + 1)]) || [];
    const ovText = [...ov1, ...ov2].join("\n");
    const combinedText = [t1, t2, ovText].filter(Boolean).join("\n");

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

    const gNum = Number(g);
    const hasResonance = gNum && typeof window.__twelveHasResonanceForPage === "function" && window.__twelveHasResonanceForPage(gNum);
    const hasScrReturn = Boolean(scrReturnSnapshot);
    const drawerRet = window.__twelveDrawerReturnTarget || null;
    const ancientCites = detectOtherScriptureCitations(combinedText).filter(
      c => Boolean(getAncientMeta(c.label))
    );
    const citations = [...detectScriptureCitations(combinedText), ...ancientCites];
    if (!citations.length && !hasResonance && !hasScrReturn && !drawerRet) { repositionZenMeta(); return; }

    const bar = document.createElement("div");
    bar.id = "peek-scripture-bar";
    bar.style.cssText = citations.length
      ? "display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:6px 10px;margin:0 0 6px 0;background:rgba(212,175,55,0.08);border:1px solid rgba(212,175,55,0.25);border-radius:8px;font-size:0.74rem;"
      : "display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:6px;padding:3px 8px;margin:0 0 4px 0;background:rgba(212,175,55,0.05);border:1px solid rgba(212,175,55,0.18);border-radius:8px;font-size:0.72rem;";
    bar.innerHTML = citations.length
      ? `<span style="color:#f5d77f;font-weight:600;">Scripture (${citations.length}):</span>`
      : "";

    if (citations.length && typeof window.__twelveStepScripturePage === "function") {
      const navInfo = typeof window.__twelveGetScripturePagePos === "function"
        ? window.__twelveGetScripturePagePos(gNum)
        : null;
      const posLabel = navInfo && navInfo.index >= 0 ? ` (${navInfo.index + 1}/${navInfo.total})` : "";
      const prevScBtn = document.createElement("button");
      prevScBtn.type = "button";
      prevScBtn.className = "btn-card-act";
      prevScBtn.textContent = "◀";
      prevScBtn.title = `Previous scripture-cited page ({)${posLabel}`;
      prevScBtn.style.cssText = "padding:1px 6px;font-size:0.7rem;color:#fde68a;border-color:rgba(212,175,55,0.38);";
      prevScBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        window.__twelveStepScripturePage(-1);
      });

      const nextScBtn = document.createElement("button");
      nextScBtn.type = "button";
      nextScBtn.className = "btn-card-act";
      nextScBtn.textContent = "▶";
      nextScBtn.title = `Next scripture-cited page (})${posLabel}`;
      nextScBtn.style.cssText = "padding:1px 6px;font-size:0.7rem;color:#fde68a;border-color:rgba(212,175,55,0.38);";
      nextScBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        window.__twelveStepScripturePage(1);
      });

      bar.appendChild(prevScBtn);
      if (navInfo && navInfo.index >= 0) {
        const posBadge = document.createElement("span");
        posBadge.style.cssText = "font-family:'JetBrains Mono',monospace;font-size:0.68rem;color:#d6d3d1;opacity:0.85;padding:0 2px;";
        posBadge.textContent = `(${navInfo.index + 1}/${navInfo.total})`;
        posBadge.title = "Position among scripture-cited pages across the archive";
        bar.appendChild(posBadge);
      }
      bar.appendChild(nextScBtn);
    }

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
              <button type="button" id="peek-sc-dock-split" class="btn-card-act" style="padding:1px 7px;font-size:0.71rem;color:#7ee2ce;border-color:rgba(126,226,206,0.42);" title="Dock this canonical passage beside the scanned page">Dock Side-by-Side</button>
              <button type="button" id="peek-sc-open-reader" class="btn-card-act is-starred" style="padding:1px 7px;font-size:0.71rem;">${cite.kind === "other" ? "Read Text" : "Read Chapter"}</button>
              ${res.extUrl && /^https?:\/\//i.test(res.extUrl) ? `<a href="${res.extUrl}" target="_blank" rel="noopener" style="color:#8ab4f8;font-size:0.72rem;text-decoration:none;">Web &nearr;</a>` : ""}
              ${res.lexUrl && /^https?:\/\//i.test(res.lexUrl) ? `<a href="${res.lexUrl}" target="_blank" rel="noopener" style="color:#81c995;font-size:0.72rem;text-decoration:none;">Original Lexicon &nearr;</a>` : ""}
              <button type="button" id="peek-sc-close" class="btn-card-act" style="padding:1px 7px;">&times;</button>
            </div>
          </div>
          ${res.arabic ? `<div dir="rtl" lang="ar" style="font-size:1.05rem;line-height:1.85;color:#fde68a;margin-bottom:6px;padding:6px 8px;background:rgba(255,255,255,0.04);border-radius:6px;">${res.arabic}</div>` : ""}
          <div style="color:#e7e5e4;">${res.english}</div>
          <div style="margin-top:6px;font-size:0.73rem;">OCR Check: ${badge}</div>
          ${missingHtml}
        `;

        const dockSplitBtn = document.getElementById("peek-sc-dock-split");
        if (dockSplitBtn) {
          const syncDockBtn = () => {
            const isDocked = typeof window.__twelveIsScriptureDocked === "function" && window.__twelveIsScriptureDocked(res.reference);
            dockSplitBtn.classList.toggle("is-starred", isDocked);
            dockSplitBtn.textContent = isDocked ? "Undock Side-by-Side" : "Dock Side-by-Side";
          };
          syncDockBtn();
          dockSplitBtn.addEventListener("click", () => {
            if (typeof window.__twelveIsScriptureDocked === "function" && window.__twelveIsScriptureDocked(res.reference)) {
              if (typeof window.closeSynopticCompare === "function") {
                window.closeSynopticCompare();
              }
              syncDockBtn();
              return;
            }
            const srcG = Number(g) || (window.Twelve && Number(window.Twelve.activePeekPage)) || null;
            if (typeof window.openSynopticScripture === "function") {
              window.openSynopticScripture({
                reference: res.reference,
                translation: res.translation,
                arabic: res.arabic || "",
                english: res.english || "",
                sourceG: srcG
              });
              syncDockBtn();
            }
          });
        }
        const openReaderBtn = document.getElementById("peek-sc-open-reader");
        if (openReaderBtn) {
          openReaderBtn.addEventListener("click", () => {
            scrSourceManuscriptG = Number(g) || (window.Twelve && Number(window.Twelve.activePeekPage)) || null;
            if (window.openScriptureReader) window.openScriptureReader(cite);
          });
        }
        if (!window.__twelveScOutsideCloseBound) {
          window.__twelveScOutsideCloseBound = true;
          document.addEventListener("click", (ev) => {
            const c = card.isConnected ? card : document.getElementById("peek-scripture-card");
            const b = bar.isConnected ? bar : document.getElementById("peek-scripture-bar");
            if (!c || c.style.display === "none") return;
            if (c.contains(ev.target) || (b && b.contains(ev.target))) return;
            const x = document.getElementById("peek-sc-close");
            if (x) x.click();
          });
        }
        const closeBtnEl = document.getElementById("peek-sc-close");
        if (closeBtnEl) {
          closeBtnEl.addEventListener("click", () => {
            card.style.display = "none";
            activeKey = null;
            bar.querySelectorAll("button[data-sc-key]").forEach((b) => b.classList.remove("is-starred"));
            try {
              if (localStorage.getItem("twelve_peek_meta_open_v1") === "1" && typeof window.togglePeekMeta === "function") {
                window.togglePeekMeta(true);
              }
            } catch (_e) {}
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
          try {
            if (localStorage.getItem("twelve_peek_meta_open_v1") === "1" && typeof window.togglePeekMeta === "function") {
              window.togglePeekMeta(true);
            }
          } catch (_e) {}
        } else {
          showCitation(cite);
        }
      });
      bar.appendChild(btn);
    }

    const compactResOnly = !citations.length && !scrReturnSnapshot && !drawerRet;
    bar.style.cssText = compactResOnly
      ? "display:none;"
      : "display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:6px 14px;margin:0;background:rgba(212,175,55,0.10);border-bottom:1px solid rgba(212,175,55,0.28);font-size:0.75rem;flex-shrink:0;";
    card.style.cssText = "display:none;margin:0;padding:10px 14px;background:rgba(15,23,42,0.96);border-bottom:1px solid rgba(212,175,55,0.40);font-size:0.82rem;line-height:1.5;color:#f3efe6;flex-shrink:0;max-height:36vh;overflow-y:auto;";
    document.querySelectorAll("[data-open-resonance-btn]").forEach((el) => el.remove());
    if (gNum) {
      const resBtn = document.createElement("button");
      resBtn.type = "button";
      resBtn.setAttribute("data-open-resonance-btn", String(gNum));
      resBtn.className = "btn-card-act";
      resBtn.title = "Open Cross-Corpus Resonance neighbors for this page";
      resBtn.textContent = "Resonance";
      resBtn.style.cssText = "margin-left:auto;padding:1px 7px;font-size:0.68rem;color:#fde68a;border-color:rgba(212,175,55,0.42);white-space:nowrap;flex-shrink:0;";
      resBtn.addEventListener("click", function(ev) {
        ev.preventDefault();
        ev.stopPropagation();
        const panel = document.getElementById("resonance-panel");
        if (!panel) return;
        const opening = !panel.classList.contains("open");
        if (opening) {
          panel.classList.add("open");
          if (typeof window.__twelveRenderResonanceForPage === "function") {
            window.__twelveRenderResonanceForPage(gNum);
          }
        } else {
          panel.classList.remove("open");
        }
      });
      const subEl = compactResOnly ? document.getElementById("peek-sub") : null;
      const targetRow = subEl
        ? Array.from(subEl.children).find((el) =>
            el.tagName !== "BUTTON" && el.textContent &&
            (el.textContent.trim().startsWith("Related:") || el.textContent.includes("← Back to"))
          )
        : null;
      const inlineTarget = targetRow || subEl;
      if (inlineTarget) {
        if (targetRow) {
          targetRow.style.display = "flex";
          targetRow.style.flexWrap = "wrap";
          targetRow.style.alignItems = "center";
          targetRow.style.gap = "5px";
          targetRow.style.width = "100%";
        }
        const atlasInTarget = inlineTarget.querySelector("#peek-atlas-meta-badge");
        if (atlasInTarget) {
          resBtn.style.marginLeft = "auto";
          atlasInTarget.style.marginLeft = "0";
          inlineTarget.insertBefore(resBtn, atlasInTarget);
        } else {
          resBtn.style.marginLeft = "auto";
          inlineTarget.appendChild(resBtn);
        }
        bar.style.display = "none";
      } else {
        bar.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:4px 14px;margin:0;background:rgba(212,175,55,0.08);border-bottom:1px solid rgba(212,175,55,0.22);font-size:0.75rem;flex-shrink:0;";
        bar.appendChild(resBtn);
      }
    }

    if (scrReturnSnapshot) {
      const backPassagesBtn = document.createElement("button");
      backPassagesBtn.type = "button";
      backPassagesBtn.setAttribute("data-back-to-passages", "1");
      backPassagesBtn.className = "btn-card-act is-starred";
      backPassagesBtn.title = "Return to your exact scroll position in the Scripture Reader list";
      backPassagesBtn.style.cssText = "padding:2px 9px;font-size:0.72rem;color:#fde68a;border-color:rgba(212,175,55,0.55);white-space:nowrap;";
      backPassagesBtn.textContent = "← Back to Passages";
      backPassagesBtn.addEventListener("click", function(ev) {
        ev.stopPropagation();
        if (typeof window.__twelveReturnToScripturePassages === "function") {
          window.__twelveReturnToScripturePassages();
        }
      });
      bar.insertBefore(backPassagesBtn, bar.firstChild);
    }

    if (window.__twelveDrawerReturnTarget) {
      const retInfo = window.__twelveDrawerReturnTarget;
      const retBtn = document.createElement("button");
      retBtn.type = "button";
      retBtn.setAttribute("data-drawer-return-target", retInfo.kind);
      retBtn.className = "btn-card-act is-starred";
      retBtn.style.cssText = "padding:2px 9px;font-size:0.72rem;color:#fde68a;border-color:rgba(212,175,55,0.55);white-space:nowrap;";
      retBtn.textContent = retInfo.kind === "notes" ? "← Back to Notes" : (retInfo.kind === "lineage" ? "← Back to Lineage" : (retInfo.kind === "atlas" ? "← Back to Atlas" : "← Back to Saved"));
      retBtn.addEventListener("click", function(ev) {
        ev.stopPropagation();
        const kind = retInfo.kind;
        window.__twelveDrawerReturnTarget = null;
        if (kind === "atlas" && typeof window.openDiagramAtlasModal === "function") {
          window.openDiagramAtlasModal(retInfo);
        } else if (kind === "lineage" && typeof window.openConceptLineageModal === "function") {
          window.openConceptLineageModal(retInfo.query || "");
        } else if (kind === "notes" && typeof window.openNotesIndexModal === "function") {
          window.openNotesIndexModal();
        } else if (kind === "saved") {
          const peekSavedBtn = document.getElementById("peek-saved-menu-btn");
          const landingSavedBtn = document.getElementById("saved-menu-btn") || document.querySelector("[data-saved-menu-btn]");
          if (peekSavedBtn && peekSavedBtn.offsetParent !== null) {
            peekSavedBtn.click();
          } else if (landingSavedBtn) {
            const closeDrawerBtn = document.getElementById("peek-close-btn");
            if (closeDrawerBtn) closeDrawerBtn.click();
            setTimeout(() => landingSavedBtn.click(), 60);
          }
        }
      });
      bar.insertBefore(retBtn, bar.firstChild);
    }
    if (peekBodyEl && peekBodyEl.parentNode) {
      peekBodyEl.parentNode.insertBefore(bar, peekBodyEl);
      peekBodyEl.parentNode.insertBefore(card, peekBodyEl);
    }

    if (typeof window.__twelveUpdateMetadataBar === "function") {
      window.__twelveUpdateMetadataBar(gNum);
      requestAnimationFrame(() => window.__twelveUpdateMetadataBar(gNum));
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
      <div style="display:flex;flex-direction:column;gap:8px;padding-bottom:10px;border-bottom:1px solid rgba(255,255,255,0.1);">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;width:100%;">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <strong style="font-size:0.96rem;color:#f5d77f;margin-right:2px;">Scripture Reader</strong>
            <button type="button" id="scr-corpus-bible" class="btn-card-act is-starred" style="padding:3px 9px;font-size:0.74rem;">Bible (KJV)</button>
            <button type="button" id="scr-corpus-quran" class="btn-card-act" style="padding:3px 9px;font-size:0.74rem;">Quran (Sahih + Arabic)</button>
            <button type="button" id="scr-corpus-ancient" class="btn-card-act" style="padding:3px 9px;font-size:0.74rem;">Ancient Texts</button>
            <button type="button" id="scr-corpus-codex" class="btn-card-act" style="padding:3px 9px;font-size:0.74rem;">In Codex</button>
          </div>
          <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
            <button type="button" id="scr-dock-side-by-side" class="btn-card-act" style="padding:3px 9px;font-size:0.74rem;color:#7ee2ce;border-color:rgba(126,226,206,0.45);" title="Dock current passage beside the scanned manuscript page">Dock Side-by-Side</button>
            <button type="button" id="scr-close" class="btn-card-act" style="padding:3px 9px;font-size:0.95rem;line-height:1;" title="Close Scripture Reader">&times;</button>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;width:100%;">
          <input type="text" id="scr-quick-jump" placeholder="Jump (e.g. John 1:1, 6:18) or search text..." style="width:280px;max-width:65vw;background:rgba(255,255,255,0.08);border:1px solid rgba(212,175,55,0.35);border-radius:6px;color:#f3efe6;padding:4px 9px;font-family:'JetBrains Mono',monospace;font-size:0.76rem;" />
          <button type="button" id="scr-quick-go" class="btn-card-act is-starred" style="padding:4px 9px;font-size:0.75rem;">Go</button>
          <button type="button" id="scr-quick-clear" class="btn-card-act" style="padding:4px 8px;font-size:0.75rem;" title="Clear search text">Clear</button>
          <button type="button" id="scr-corpus-saved" class="btn-card-act" style="padding:4px 10px;font-size:0.75rem;margin-left:auto;">★ Saved (<span id="scr-saved-count">0</span>)</button>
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
  const scrAncientBtn = document.getElementById("scr-corpus-ancient");
  const scrCodexBtn = document.getElementById("scr-corpus-codex");
  const scrSavedBtn = document.getElementById("scr-corpus-saved");
  const scrSavedCountEl = document.getElementById("scr-saved-count");
  const scrBookSel = document.getElementById("scr-book-sel");
  const scrChapSel = document.getElementById("scr-chap-sel");
  const scrVerseSel = document.getElementById("scr-verse-sel");
  const scrArWrap = document.getElementById("scr-ar-wrap");
  const scrShowAr = document.getElementById("scr-show-ar");
  const scrBody = document.getElementById("scr-body");
  const scrQuickJump = document.getElementById("scr-quick-jump");
  const scrQuickGo = document.getElementById("scr-quick-go");
  const scrQuickClear = document.getElementById("scr-quick-clear");
  const scrPrevBtn = document.getElementById("scr-prev-chap");
  const scrNextBtn = document.getElementById("scr-next-chap");
  const scrNavRow = scrBookSel.parentElement.parentElement;

  const SAVED_PASSAGES_KEY = "twelve_saved_passages_v1";

  function loadSavedPassages() {
    try {
      const arr = JSON.parse(localStorage.getItem(SAVED_PASSAGES_KEY) || "[]");
      return Array.isArray(arr) ? arr : [];
    } catch (_e) {
      return [];
    }
  }

  function writeSavedPassages(list) {
    try {
      localStorage.setItem(SAVED_PASSAGES_KEY, JSON.stringify(list));
    } catch (_e) {}
    if (scrSavedCountEl) scrSavedCountEl.textContent = String(list.length);
  }

  function makePassageId(item) {
    if (item.corpus === "bible") {
      return `bible:${item.book}:${item.chapter}:${item.verse}${item.endVerse && item.endVerse !== item.verse ? "-" + item.endVerse : ""}`;
    }
    if (item.corpus === "quran") {
      return `quran:${item.surah}:${item.verse}${item.endVerse && item.endVerse !== item.verse ? "-" + item.endVerse : ""}`;
    }
    if (item.corpus === "ancient") {
      return `ancient:${item.book}:${item.chapter}:${item.verse}`;
    }
    return item.id || `custom:${Date.now()}`;
  }

  function isPassageSaved(id) {
    return loadSavedPassages().some(p => p.id === id);
  }

  function toggleSavedPassage(entry) {
    const list = loadSavedPassages();
    const id = entry.id || makePassageId(entry);
    const idx = list.findIndex(p => p.id === id);
    if (idx >= 0) {
      list.splice(idx, 1);
      writeSavedPassages(list);
      return false;
    }
    const activeG = Number((window.Twelve && window.Twelve.activePeekPage) || 0) || null;
    list.unshift({
      id,
      corpus: entry.corpus,
      ref: entry.ref,
      book: entry.book || null,
      chapter: entry.chapter || null,
      surah: entry.surah || null,
      verse: entry.verse || null,
      endVerse: entry.endVerse || null,
      text: entry.text || "",
      ar: entry.ar || "",
      note: entry.note || "",
      linkedG: entry.linkedG !== undefined ? entry.linkedG : activeG,
      ts: Date.now(),
    });
    writeSavedPassages(list);
    return true;
  }

  if (scrSavedCountEl) scrSavedCountEl.textContent = String(loadSavedPassages().length);

  let scrState = {
    corpus: "bible", // "bible" | "quran" | "codex" | "saved"
    book: "Genesis",
    chapter: 1,
    surah: 1,
    highlightVerse: null,
    savedFilter: "all", // "all" | "bible" | "quran" | "standalone"
    codexFilter: "all", // "all" | "bible" | "quran" | "other" | "v1" | "v2" | "v3"
    codexQuery: "",
    selectedOtherKey: null,
  };

  let cachedCodexCitations = null;
  function buildCodexCitationIndex() {
    if (cachedCodexCitations) return cachedCodexCitations;
    const byKey = new Map();
    for (const pg of PAGES) {
      const txt = typeof pg.x === "string" ? pg.x : "";
      if (!txt) continue;
      const cites = [...detectScriptureCitations(txt), ...detectOtherScriptureCitations(txt)];
      if (!cites.length) continue;
      const g = Number(pg.g);
      const vol = String(pg.v || "I");
      const localP = Number(pg.l || g);
      for (const c of cites) {
        let entry = byKey.get(c.key);
        if (!entry) {
          entry = {
            key: c.key,
            kind: c.kind,
            label: c.label,
            book: c.book || null,
            chapter: c.chapter || null,
            startVerse: c.startVerse || null,
            endVerse: c.endVerse || null,
            surah: c.surah || null,
            startAyah: c.startAyah || null,
            endAyah: c.endAyah || null,
            snippets: [],
            pages: [],
          };
          byKey.set(c.key, entry);
        }
        if (!entry.pages.some(x => x.g === g)) {
          entry.pages.push({ g, v: vol, l: localP, snippet: c.snippet || "" });
          if (c.snippet && entry.snippets.length < 3) {
            entry.snippets.push({ g, v: vol, l: localP, text: c.snippet });
          }
        }
      }
    }
    const list = Array.from(byKey.values());
    list.sort((a, b) => (b.pages.length - a.pages.length) || a.label.localeCompare(b.label));
    cachedCodexCitations = list;
    return list;
  }

  function syncScrCorpusButtons() {
    scrBibleBtn.classList.toggle("is-starred", scrState.corpus === "bible");
    scrQuranBtn.classList.toggle("is-starred", scrState.corpus === "quran");
    if (scrAncientBtn) scrAncientBtn.classList.toggle("is-starred", scrState.corpus === "ancient");
    if (scrCodexBtn) scrCodexBtn.classList.toggle("is-starred", scrState.corpus === "codex");
    if (scrSavedBtn) scrSavedBtn.classList.toggle("is-starred", scrState.corpus === "saved");
    scrArWrap.style.display = scrState.corpus === "quran" ? "inline-flex" : "none";
    if (scrNavRow) {
      scrNavRow.style.display = (scrState.corpus === "saved" || scrState.corpus === "codex") ? "none" : "flex";
      let stickyBack = document.getElementById("scr-inmodal-back-btn");
      let stickyMsBack = document.getElementById("scr-manuscript-back-btn");
      if (scrSourceManuscriptG && (scrState.corpus === "bible" || scrState.corpus === "quran" || scrState.corpus === "ancient")) {
        const msPg = typeof PAGE_BY_G !== "undefined" ? PAGE_BY_G.get(Number(scrSourceManuscriptG)) : null;
        const msLbl = msPg ? `← Back to Vol ${msPg.v} p. ${msPg.l}` : `← Back to Page ${scrSourceManuscriptG}`;
        if (!stickyMsBack) {
          stickyMsBack = document.createElement("button");
          stickyMsBack.type = "button";
          stickyMsBack.id = "scr-manuscript-back-btn";
          stickyMsBack.className = "btn-card-act is-starred";
          stickyMsBack.style.cssText = "padding:3px 10px;font-size:0.75rem;color:#93c5fd;border-color:rgba(138,180,248,0.55);white-space:nowrap;";
          scrNavRow.insertBefore(stickyMsBack, scrNavRow.firstChild);
        }
        stickyMsBack.textContent = msLbl;
        stickyMsBack.style.display = "inline-flex";
      } else if (stickyMsBack) {
        stickyMsBack.style.display = "none";
      }
      if (scrInModalListSnapshot && (scrState.corpus === "bible" || scrState.corpus === "quran" || scrState.corpus === "ancient")) {
        const lbl = scrInModalListSnapshot.corpus === "saved" ? "← Back to ★ Saved" : "← Back to In Codex";
        if (!stickyBack) {
          stickyBack = document.createElement("button");
          stickyBack.type = "button";
          stickyBack.id = "scr-inmodal-back-btn";
          stickyBack.className = "btn-card-act is-starred";
          stickyBack.style.cssText = "padding:3px 10px;font-size:0.75rem;color:#fde68a;border-color:rgba(212,175,55,0.55);white-space:nowrap;";
          scrNavRow.insertBefore(stickyBack, scrNavRow.firstChild);
        }
        stickyBack.textContent = lbl;
        stickyBack.style.display = "inline-flex";
      } else if (stickyBack) {
        stickyBack.style.display = "none";
      }
    }
    if (scrSavedCountEl) scrSavedCountEl.textContent = String(loadSavedPassages().length);
  }

  function renderSavedPassagesView() {
    const all = loadSavedPassages();
    const filtered = all.filter(item => {
      if (scrState.savedFilter === "bible") return item.corpus === "bible";
      if (scrState.savedFilter === "quran") return item.corpus === "quran";
      if (scrState.savedFilter === "standalone") return !item.linkedG;
      return true;
    });

    const fBtn = (key, label) => `<button type="button" data-saved-filter="${key}" class="btn-card-act ${scrState.savedFilter === key ? "is-starred" : ""}" style="padding:2px 9px;font-size:0.72rem;">${label}</button>`;

    let html = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
        <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;">
          ${fBtn("all", `All (${all.length})`)}
          ${fBtn("bible", "Bible")}
          ${fBtn("quran", "Quran")}
          ${fBtn("standalone", "Not in Codex")}
        </div>
        <button type="button" id="scr-add-custom-toggle" class="btn-card-act is-starred" style="padding:3px 10px;font-size:0.74rem;">+ Save Citation or Range</button>
      </div>
      <div id="scr-add-custom-box" style="display:none;margin-bottom:12px;padding:10px;border:1px solid rgba(212,175,55,0.3);border-radius:8px;background:rgba(212,175,55,0.05);">
        <div style="font-size:0.76rem;color:#f5d77f;margin-bottom:6px;font-weight:600;">Save any verse, range, or standalone passage</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px;">
          <input type="text" id="scr-custom-ref" placeholder="Citation (e.g. Romans 8:28-39 or Quran 2:255)" style="flex:1;min-width:210px;background:rgba(0,0,0,0.35);border:1px solid rgba(212,175,55,0.35);border-radius:6px;color:#f3efe6;padding:5px 8px;font-size:0.78rem;" />
          <label style="display:inline-flex;align-items:center;gap:4px;font-size:0.74rem;color:#d6d3d1;">
            <input type="checkbox" id="scr-custom-link-page" ${window.Twelve && window.Twelve.activePeekPage ? "checked" : "disabled"} />
            Link to current page${window.Twelve && window.Twelve.activePeekPage ? ` (p. ${window.Twelve.activePeekPage})` : " (none open)"}
          </label>
        </div>
        <textarea id="scr-custom-text" rows="2" placeholder="Optional custom passage text (leave blank to auto-fill from KJV / Quran)..." style="width:100%;box-sizing:border-box;margin-bottom:6px;background:rgba(0,0,0,0.35);border:1px solid rgba(255,255,255,0.14);border-radius:6px;color:#f3efe6;padding:5px 8px;font-size:0.78rem;font-family:inherit;"></textarea>
        <div style="display:flex;gap:6px;align-items:center;">
          <input type="text" id="scr-custom-note" placeholder="Optional reflection / note..." style="flex:1;background:rgba(0,0,0,0.35);border:1px solid rgba(255,255,255,0.14);border-radius:6px;color:#f3efe6;padding:5px 8px;font-size:0.78rem;" />
          <button type="button" id="scr-custom-save-btn" class="btn-card-act is-starred" style="padding:5px 12px;font-size:0.76rem;">Save Passage</button>
        </div>
        <div id="scr-custom-err" style="color:#fca5a5;font-size:0.74rem;margin-top:4px;"></div>
      </div>
    `;

    if (!filtered.length) {
      html += `<div style="padding:18px 12px;text-align:center;color:#a8a29e;font-size:0.84rem;border:1px dashed rgba(255,255,255,0.12);border-radius:8px;">
        No saved passages in this view yet. Click <strong style="color:#f5d77f;">☆ Save</strong> beside any verse in Bible or Quran mode, or use <strong style="color:#f5d77f;">+ Save Citation or Range</strong> above.
      </div>`;
    } else {
      for (const item of filtered) {
        const linkedPg = item.linkedG && typeof PAGE_BY_G !== "undefined" ? PAGE_BY_G.get(Number(item.linkedG)) : null;
        const pageBadge = item.linkedG
          ? `<button type="button" data-open-codex-g="${item.linkedG}" class="btn-card-act" style="padding:1px 7px;font-size:0.68rem;">${linkedPg ? `Vol ${linkedPg.v} p. ${linkedPg.l}` : `Page ${item.linkedG}`}</button>`
          : `<span style="font-size:0.68rem;color:#a8a29e;padding:1px 6px;border:1px solid rgba(255,255,255,0.12);border-radius:999px;">Standalone</span>`;

        html += `
          <div data-saved-id="${esc(item.id)}" style="padding:9px 11px;margin-bottom:8px;border-radius:8px;background:rgba(255,255,255,0.035);border:1px solid rgba(212,175,55,0.22);">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
              <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
                <button type="button" data-jump-saved="${esc(item.id)}" style="background:none;border:none;padding:0;color:#f5d77f;font:inherit;font-weight:600;font-size:0.86rem;cursor:pointer;text-decoration:underline;text-underline-offset:2px;">${esc(item.ref)}</button>
                ${pageBadge}
              </div>
              <div style="display:flex;align-items:center;gap:5px;">
                <button type="button" data-copy-saved="${esc(item.id)}" class="btn-card-act" style="padding:1px 7px;font-size:0.69rem;">Copy</button>
                <button type="button" data-note-saved="${esc(item.id)}" class="btn-card-act" style="padding:1px 7px;font-size:0.69rem;">${item.note ? "Edit Note" : "+ Note"}</button>
                <button type="button" data-del-saved="${esc(item.id)}" class="btn-card-act" style="padding:1px 7px;font-size:0.69rem;color:#fca5a5;">Remove</button>
              </div>
            </div>
            ${item.ar ? `<div dir="rtl" lang="ar" style="font-size:1.05rem;line-height:1.8;color:#fde68a;margin-bottom:3px;">${esc(item.ar)}</div>` : ""}
            ${item.text ? `<div style="font-size:0.85rem;color:#e7e5e4;line-height:1.55;">${esc(item.text)}</div>` : ""}
            ${item.note ? `<div style="margin-top:5px;padding:4px 8px;border-left:2px solid rgba(212,175,55,0.5);background:rgba(212,175,55,0.06);font-size:0.78rem;color:#d6d3d1;">${esc(item.note)}</div>` : ""}
          </div>
        `;
      }
    }

    scrBody.innerHTML = html;

    scrBody.querySelectorAll("[data-saved-filter]").forEach(btn => {
      btn.addEventListener("click", () => {
        scrState.savedFilter = btn.dataset.savedFilter;
        renderScrView();
      });
    });

    const toggleCustomBtn = document.getElementById("scr-add-custom-toggle");
    const customBox = document.getElementById("scr-add-custom-box");
    if (toggleCustomBtn && customBox) {
      toggleCustomBtn.addEventListener("click", () => {
        customBox.style.display = customBox.style.display === "none" ? "block" : "none";
      });
    }

    const customSaveBtn = document.getElementById("scr-custom-save-btn");
    if (customSaveBtn) {
      customSaveBtn.addEventListener("click", async () => {
        const refInput = (document.getElementById("scr-custom-ref").value || "").trim();
        const manualText = (document.getElementById("scr-custom-text").value || "").trim();
        const noteVal = (document.getElementById("scr-custom-note").value || "").trim();
        const linkCheck = document.getElementById("scr-custom-link-page");
        const errEl = document.getElementById("scr-custom-err");
        if (!refInput) { errEl.textContent = "Enter a scripture reference (e.g. Psalm 23:1-6 or Quran 2:255)."; return; }

        const cites = detectScriptureCitations(refInput);
        const linkedG = (linkCheck && linkCheck.checked && window.Twelve && window.Twelve.activePeekPage) ? Number(window.Twelve.activePeekPage) : null;

        if (cites.length) {
          const c = cites[0];
          if (c.kind === "bible") {
            const kjv = await loadLocalKjv();
            const chObj = (kjv && kjv[c.book] && kjv[c.book][String(c.chapter)]) || {};
            const sV = c.startVerse || 1;
            const eV = c.endVerse || c.startVerse || Object.keys(chObj).length;
            const parts = [];
            for (let v = sV; v <= eV; v++) {
              if (chObj[String(v)]) parts.push(`${eV > sV ? `[${v}] ` : ""}${chObj[String(v)]}`);
            }
            const refLabel = c.startVerse
              ? `${c.book} ${c.chapter}:${sV}${eV > sV ? "-" + eV : ""}`
              : `${c.book} ${c.chapter}`;
            const entry = {
              id: `bible:${c.book}:${c.chapter}:${sV}${eV > sV ? "-" + eV : ""}`,
              corpus: "bible",
              ref: refLabel,
              book: c.book,
              chapter: c.chapter,
              verse: sV,
              endVerse: eV,
              text: manualText || parts.join(" "),
              note: noteVal,
              linkedG,
            };
            const list = loadSavedPassages().filter(x => x.id !== entry.id);
            list.unshift(Object.assign(entry, { ts: Date.now() }));
            writeSavedPassages(list);
            renderScrView();
            return;
          } else if (c.kind === "quran") {
            const qData = await loadLocalQuran();
            const sObj = qData && qData[String(c.surah)];
            const ayahsObj = (sObj && sObj.ayahs) || {};
            const sA = c.startAyah || 1;
            const eA = c.endAyah || c.startAyah || Object.keys(ayahsObj).length;
            const enParts = [];
            const arParts = [];
            for (let a = sA; a <= eA; a++) {
              const ay = ayahsObj[String(a)];
              if (ay) {
                if (ay.en) enParts.push(`${eA > sA ? `[${a}] ` : ""}${ay.en}`);
                if (ay.ar) arParts.push(`${ay.ar} ﴿${a}﴾`);
              }
            }
            const refLabel = `Quran ${c.surah}:${sA}${eA > sA ? "-" + eA : ""}${sObj && sObj.name ? " (" + sObj.name + ")" : ""}`;
            const entry = {
              id: `quran:${c.surah}:${sA}${eA > sA ? "-" + eA : ""}`,
              corpus: "quran",
              ref: refLabel,
              surah: c.surah,
              verse: sA,
              endVerse: eA,
              text: manualText || enParts.join(" "),
              ar: arParts.join(" "),
              note: noteVal,
              linkedG,
            };
            const list = loadSavedPassages().filter(x => x.id !== entry.id);
            list.unshift(Object.assign(entry, { ts: Date.now() }));
            writeSavedPassages(list);
            renderScrView();
            return;
          }
        }

        // Fallback for custom non-indexed scripture / apocrypha / tradition
        const entry = {
          id: `custom:${refInput.toLowerCase()}:${Date.now()}`,
          corpus: "custom",
          ref: refInput,
          text: manualText,
          note: noteVal,
          linkedG,
          ts: Date.now(),
        };
        const list = loadSavedPassages();
        list.unshift(entry);
        writeSavedPassages(list);
        renderScrView();
      });
    }

    scrBody.querySelectorAll("[data-jump-saved]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const item = loadSavedPassages().find(x => x.id === btn.dataset.jumpSaved);
        if (!item) return;
        captureInModalListState("saved", item.id); if (scrBody) scrBody.scrollTop = 0;
        if (item.corpus === "bible" && item.book) {
          scrState.corpus = "bible";
          scrState.book = item.book;
          scrState.chapter = Number(item.chapter) || 1;
          scrState.highlightVerse = Number(item.verse) || null;
          await renderScrView();
        } else if (item.corpus === "quran" && item.surah) {
          scrState.corpus = "quran";
          scrState.surah = Number(item.surah) || 1;
          scrState.highlightVerse = Number(item.verse) || null;
          await renderScrView();
        } else if (item.corpus === "ancient" && item.book) {
          scrState.corpus = "ancient";
          scrState.book = item.book;
          scrState.chapter = Number(item.chapter) || 1;
          scrState.highlightVerse = Number(item.verse) || null;
          await renderScrView();
        }
      });
    });

    scrBody.querySelectorAll("[data-open-codex-g]").forEach(btn => {
      btn.addEventListener("click", () => {
        const g = Number(btn.dataset.openCodexG);
        captureScriptureReturnState(g);
        scReaderBackdrop.classList.remove("open");
        if (g && typeof window.openPeekDrawer === "function") window.openPeekDrawer(g);
      });
    });

    scrBody.querySelectorAll("[data-copy-saved]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const item = loadSavedPassages().find(x => x.id === btn.dataset.copySaved);
        if (!item) return;
        const formatted = `${item.ref}${item.text ? " — " + item.text : ""}${item.note ? "\nNote: " + item.note : ""}`;
        try {
          await navigator.clipboard.writeText(formatted);
          btn.textContent = "Copied!";
          setTimeout(() => { btn.textContent = "Copy"; }, 1200);
        } catch (_e) {}
      });
    });

    scrBody.querySelectorAll("[data-note-saved]").forEach(btn => {
      btn.addEventListener("click", () => {
        const list = loadSavedPassages();
        const item = list.find(x => x.id === btn.dataset.noteSaved);
        if (!item) return;
        const nextNote = window.prompt(`Note for ${item.ref}:`, item.note || "");
        if (nextNote === null) return;
        item.note = nextNote.trim();
        item.ts = Date.now();
        writeSavedPassages(list);
        renderScrView();
      });
    });

    scrBody.querySelectorAll("[data-del-saved]").forEach(btn => {
      btn.addEventListener("click", () => {
        const next = loadSavedPassages().filter(x => x.id !== btn.dataset.delSaved);
        writeSavedPassages(next);
        renderScrView();
      });
    });
  }

  async function renderCodexCitationsView() {
    scrBody.innerHTML = `<div style="color:#a8a29e;">Scanning manuscript pages for scripture citations...</div>`;
    const [kjv, qData] = await Promise.all([loadLocalKjv(), loadLocalQuran()]);
    const allCites = buildCodexCitationIndex();

    if (scrState.selectedOtherKey) {
      const work = allCites.find(x => x.key === scrState.selectedOtherKey);
      if (work) {
        const savedSet = new Set(loadSavedPassages().map(x => x.id));
        let detailHtml = `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;padding-bottom:8px;border-bottom:1px solid rgba(255,255,255,0.08);">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <button type="button" id="scr-other-back" class="btn-card-act" style="padding:3px 9px;font-size:0.75rem;">&larr; All Citations</button>
              <strong style="font-size:1.02rem;color:#f5d77f;">${esc(work.label)}</strong>
              <span style="font-size:0.76rem;color:#a8a29e;">(${work.pages.length} manuscript ${work.pages.length === 1 ? "occurrence" : "occurrences"})</span>
            </div>
            ${Boolean(getAncientMeta(work.label))
              ? `<button type="button" id="scr-open-ancient-primary" class="btn-card-act is-starred" style="padding:3px 10px;font-size:0.74rem;">Read Primary Text &nearr;</button>`
              : ""}
          </div>
        `;

        work.pages.forEach((pg, idx) => {
          const fullPg = PAGE_BY_G.get(Number(pg.g));
          const fullText = (fullPg && typeof fullPg.x === "string") ? fullPg.x.trim() : (pg.snippet || "");
          const excerpt = pg.snippet || fullText;
          const occId = `${work.key}:g${pg.g}`;
          const isSaved = savedSet.has(occId);

          detailHtml += `
            <div style="padding:10px 12px;margin-bottom:9px;border-radius:8px;background:rgba(255,255,255,0.035);border:1px solid rgba(212,175,55,0.24);">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
                <div style="display:flex;align-items:center;gap:8px;">
                  <span style="font-family:'JetBrains Mono',monospace;font-size:0.76rem;color:#f5d77f;font-weight:600;">#${idx + 1} &middot; Vol ${esc(String(pg.v))} p. ${pg.l}</span>
                  ${fullPg && fullPg.d ? `<span style="font-size:0.72rem;color:#a8a29e;">(${esc(fullPg.d)})</span>` : ""}
                </div>
                <div style="display:flex;align-items:center;gap:5px;">
                  <button type="button" data-toggle-full-ocr="${idx}" class="btn-card-act" style="padding:2px 8px;font-size:0.7rem;">Full Page OCR</button>
                  <button type="button" data-codex-open-g="${pg.g}" class="btn-card-act" style="padding:2px 8px;font-size:0.7rem;">Open Page &nearr;</button>
                  <button type="button" data-save-other-occ="${idx}" class="btn-card-act ${isSaved ? "is-starred" : ""}" style="padding:2px 8px;font-size:0.7rem;">${isSaved ? "★ Saved" : "☆ Save"}</button>
                </div>
              </div>
              <div id="scr-other-snip-${idx}" style="font-size:0.85rem;color:#e7e5e4;line-height:1.6;white-space:pre-wrap;">${esc(excerpt)}</div>
              <div id="scr-other-full-${idx}" style="display:none;font-size:0.83rem;color:#d6d3d1;line-height:1.6;white-space:pre-wrap;padding-top:6px;border-top:1px dashed rgba(255,255,255,0.12);margin-top:6px;">${esc(fullText)}</div>
            </div>
          `;
        });

        scrBody.innerHTML = detailHtml;
        scrBody.scrollTop = 0;

        const backBtn = document.getElementById("scr-other-back");
        if (backBtn) {
          backBtn.addEventListener("click", () => {
            scrState.selectedOtherKey = null;
            renderScrView();
          });
        }
        const openPrimaryBtn = document.getElementById("scr-open-ancient-primary");
        if (openPrimaryBtn) {
          openPrimaryBtn.addEventListener("click", () => {
            scrState.selectedOtherKey = null;
            scrState.corpus = "ancient";
            scrState.book = (getAncientMeta(work.label) || {}).workKey || "Enuma Elish (Tablets I-VII)";
            scrState.chapter = 1;
            scrState.highlightVerse = null;
            renderScrView();
          });
        }

        scrBody.querySelectorAll("[data-toggle-full-ocr]").forEach(btn => {
          btn.addEventListener("click", () => {
            const idx = btn.dataset.toggleFullOcr;
            const snipEl = document.getElementById(`scr-other-snip-${idx}`);
            const fullEl = document.getElementById(`scr-other-full-${idx}`);
            if (!snipEl || !fullEl) return;
            const showingFull = fullEl.style.display !== "none";
            fullEl.style.display = showingFull ? "none" : "block";
            snipEl.style.display = showingFull ? "block" : "none";
            btn.textContent = showingFull ? "Full Page OCR" : "Show Excerpt";
            btn.classList.toggle("is-starred", !showingFull);
          });
        });

        scrBody.querySelectorAll("[data-codex-open-g]").forEach(btn => {
          btn.addEventListener("click", () => {
            const g = Number(btn.dataset.codexOpenG);
            captureScriptureReturnState(g);
            scReaderBackdrop.classList.remove("open");
            if (g && typeof window.openPeekDrawer === "function") window.openPeekDrawer(g);
          });
        });

        scrBody.querySelectorAll("[data-save-other-occ]").forEach(btn => {
          btn.addEventListener("click", () => {
            const pg = work.pages[Number(btn.dataset.saveOtherOcc)];
            if (!pg) return;
            const occId = `${work.key}:g${pg.g}`;
            const nowSaved = toggleSavedPassage({
              id: occId,
              corpus: "custom",
              ref: `${work.label} (Vol ${pg.v} p. ${pg.l})`,
              text: pg.snippet || "",
              linkedG: pg.g,
            });
            btn.classList.toggle("is-starred", nowSaved);
            btn.textContent = nowSaved ? "★ Saved" : "☆ Save";
          });
        });
        return;
      }
      scrState.selectedOtherKey = null;
    }
    const qNeedle = (scrState.codexQuery || "").trim().toLowerCase();

    const filtered = allCites.filter(item => {
      const isAncientWork = item.kind === "other" && Boolean(getAncientMeta(item.label));
      if (scrState.codexFilter === "bible" && item.kind !== "bible") return false;
      if (scrState.codexFilter === "quran" && item.kind !== "quran") return false;
      if (scrState.codexFilter === "ancient" && !isAncientWork) return false;
      if (scrState.codexFilter === "other" && (item.kind !== "other" || isAncientWork)) return false;
      if (scrState.codexFilter === "v1" && !item.pages.some(p => p.v === "I" || p.v === 1)) return false;
      if (scrState.codexFilter === "v2" && !item.pages.some(p => p.v === "II" || p.v === 2)) return false;
      if (scrState.codexFilter === "v3" && !item.pages.some(p => p.v === "III" || p.v === 3)) return false;
      if (qNeedle) {
        const snipHay = (item.snippets || []).map(s => s.text).join(" ").toLowerCase();
        const isEnumaAlias = (qNeedle === "marduk" || qNeedle === "tiamat") && item.label === "Enuma Elish";
        const isBodAlias = (qNeedle === "ani" || qNeedle.includes("going forth")) && item.label.startsWith("Egyptian Book of the Dead");
        if (!item.label.toLowerCase().includes(qNeedle) && !snipHay.includes(qNeedle) && !isEnumaAlias && !isBodAlias) return false;
      }
      return true;
    });

    const totalMentions = filtered.reduce((acc, x) => acc + x.pages.length, 0);
    const fBtn = (key, label) => `<button type="button" data-codex-filter="${key}" class="btn-card-act ${scrState.codexFilter === key ? "is-starred" : ""}" style="padding:2px 9px;font-size:0.72rem;">${label}</button>`;
    const savedSet = new Set(loadSavedPassages().map(x => x.id));

    let html = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
        <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;">
          ${fBtn("all", `All (${allCites.length})`)}
          ${fBtn("bible", "Bible")}
          ${fBtn("quran", "Quran")}
          ${fBtn("ancient", "Ancient Texts")}
          ${fBtn("other", "Other Texts")}
          ${fBtn("v1", "Vol I")}
          ${fBtn("v2", "Vol II")}
          ${fBtn("v3", "Vol III")}
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:nowrap;">
          <input type="text" id="scr-codex-filter-input" value="${esc(scrState.codexQuery)}" placeholder="Filter citations (e.g. John, Psalms, Quran 2)..." style="width:230px;max-width:52vw;background:rgba(255,255,255,0.08);border:1px solid rgba(212,175,55,0.3);border-radius:6px;color:#f3efe6;padding:3px 8px;font-size:0.75rem;" />
          <button type="button" id="scr-codex-filter-clear" ${scrState.codexQuery ? "" : "hidden"} style="background:rgba(255,255,255,0.08);border:1px solid rgba(212,175,55,0.3);border-radius:6px;color:#f3efe6;padding:3px 8px;font-size:0.75rem;cursor:pointer;">Clear</button>
        </div>
      </div>
      <div style="font-size:0.75rem;color:#a8a29e;margin-bottom:8px;">
        Showing <strong style="color:#f5d77f;">${filtered.length}</strong> unique scripture passage${filtered.length === 1 ? "" : "s"} (${totalMentions} manuscript page citation${totalMentions === 1 ? "" : "s"}).
      </div>
    `;

    if (!filtered.length) {
      html += `<div style="padding:16px;text-align:center;color:#a8a29e;border:1px dashed rgba(255,255,255,0.12);border-radius:8px;">No documented scripture citations matched this filter.</div>`;
    } else {
      const cap = filtered.slice(0, 250);
      for (const item of cap) {
        let versePreview = "";
        let arPreview = "";
        let saveId = item.key;

        if (item.kind === "bible" && kjv && kjv[item.book] && kjv[item.book][String(item.chapter)]) {
          const chObj = kjv[item.book][String(item.chapter)];
          const sV = item.startVerse || 1;
          const eV = Math.min(item.endVerse || sV, sV + 4);
          const parts = [];
          for (let v = sV; v <= eV; v++) {
            if (chObj[String(v)]) parts.push(`${(item.endVerse || sV) > sV ? `[${v}] ` : ""}${chObj[String(v)]}`);
          }
          versePreview = parts.join(" ");
          saveId = `bible:${item.book}:${item.chapter}:${sV}${(item.endVerse || sV) > sV ? "-" + item.endVerse : ""}`;
        } else if (item.kind === "quran" && qData && qData[String(item.surah)]) {
          const sObj = qData[String(item.surah)];
          const ayahsObj = sObj.ayahs || {};
          const sA = item.startAyah || 1;
          const eA = Math.min(item.endAyah || sA, sA + 3);
          const enParts = [];
          const arParts = [];
          for (let a = sA; a <= eA; a++) {
            const ay = ayahsObj[String(a)];
            if (ay) {
              if (ay.en) enParts.push(`${(item.endAyah || sA) > sA ? `[${a}] ` : ""}${ay.en}`);
              if (ay.ar) arParts.push(`${ay.ar} ﴿${a}﴾`);
            }
          }
          versePreview = enParts.join(" ");
          arPreview = arParts.join(" ");
          saveId = `quran:${item.surah}:${sA}${(item.endAyah || sA) > sA ? "-" + item.endAyah : ""}`;
        } else if (item.kind === "other") {
          const snips = item.snippets || [];
          versePreview = snips.map(s => `[Vol ${s.v} p.${s.l}] ${s.text}`).join("  |  ");
          saveId = item.key;
        }

        const isSaved = savedSet.has(saveId);
        const pagePills = item.pages.map(pg =>
          `<button type="button" data-codex-open-g="${pg.g}" class="btn-card-act" style="padding:1px 7px;font-size:0.68rem;" title="Open Vol ${pg.v} p. ${pg.l} in manuscript reader">Vol ${pg.v} p. ${pg.l}</button>`
        ).join(" ");

        html += `
          <div style="padding:8px 10px;margin-bottom:7px;border-radius:8px;background:rgba(255,255,255,0.035);border:1px solid rgba(212,175,55,0.2);">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <button type="button" data-codex-read="${esc(item.key)}" style="background:none;border:none;padding:0;color:#f5d77f;font:inherit;font-weight:600;font-size:0.86rem;cursor:pointer;text-decoration:underline;text-underline-offset:2px;">${esc(item.label)}</button>
                <span style="font-size:0.69rem;color:#a8a29e;">(${item.pages.length} ${item.pages.length === 1 ? "page" : "pages"})</span>
              </div>
              <button type="button" data-codex-save="${esc(item.key)}" class="btn-card-act ${isSaved ? "is-starred" : ""}" style="padding:1px 7px;font-size:0.68rem;">${isSaved ? "★ Saved" : "☆ Save"}</button>
            </div>
            ${arPreview ? `<div dir="rtl" lang="ar" style="font-size:1.02rem;line-height:1.75;color:#fde68a;margin-bottom:3px;">${esc(arPreview)}</div>` : ""}
            ${versePreview ? `<div style="font-size:0.83rem;color:#e7e5e4;line-height:1.5;margin-bottom:5px;">${esc(versePreview)}</div>` : ""}
            <div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center;">${pagePills}</div>
          </div>
        `;
      }
      if (filtered.length > 250) {
        html += `<div style="font-size:0.76rem;color:#a8a29e;text-align:center;padding:6px;">Showing first 250 citations — use the filter box above to narrow down.</div>`;
      }
    }

    scrBody.innerHTML = html;

    scrBody.querySelectorAll("[data-codex-filter]").forEach(btn => {
      btn.addEventListener("click", () => {
        scrState.codexFilter = btn.dataset.codexFilter;
        renderScrView();
      });
    });

    const filterInput = document.getElementById("scr-codex-filter-input");
    if (filterInput) {
      filterInput.addEventListener("keydown", (e) => {
        if (e.key !== "Escape") e.stopPropagation();
      });
      filterInput.addEventListener("input", async () => {
        const pos = filterInput.selectionStart ?? filterInput.value.length;
        scrState.codexQuery = filterInput.value;
        await renderScrView();
        const nextInp = document.getElementById("scr-codex-filter-input");
        if (nextInp) {
          nextInp.focus();
          nextInp.setSelectionRange(pos, pos);
        }
      });
    }

    const filterClearBtn = document.getElementById("scr-codex-filter-clear");
    if (filterClearBtn) {
      filterClearBtn.addEventListener("click", async () => {
        scrState.codexQuery = "";
        await renderScrView();
        const nextInp = document.getElementById("scr-codex-filter-input");
        if (nextInp) nextInp.focus();
      });
    }

    scrBody.querySelectorAll("[data-codex-open-g]").forEach(btn => {
      btn.addEventListener("click", () => {
        const g = Number(btn.dataset.codexOpenG);
        captureScriptureReturnState(g);
        scReaderBackdrop.classList.remove("open");
        if (g && typeof window.openPeekDrawer === "function") window.openPeekDrawer(g);
      });
    });

    scrBody.querySelectorAll("[data-codex-read]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const item = allCites.find(x => x.key === btn.dataset.codexRead);
        if (!item) return;
        captureInModalListState("codex", item.key); if (scrBody) scrBody.scrollTop = 0;
        if (item.kind === "other") {
          scrState.selectedOtherKey = item.key;
          await renderScrView();
          return;
        }
        if (item.kind === "bible") {
          scrState.corpus = "bible";
          scrState.book = item.book;
          scrState.chapter = Number(item.chapter) || 1;
          scrState.highlightVerse = Number(item.startVerse) || null;
        } else {
          scrState.corpus = "quran";
          scrState.surah = Number(item.surah) || 1;
          scrState.highlightVerse = Number(item.startAyah) || null;
        }
        await renderScrView();
      });
    });

    scrBody.querySelectorAll("[data-codex-save]").forEach(btn => {
      btn.addEventListener("click", () => {
        const item = allCites.find(x => x.key === btn.dataset.codexSave);
        if (!item) return;
        const firstG = item.pages[0] ? item.pages[0].g : null;
        let text = "";
        let ar = "";
        let id = item.key;
        if (item.kind === "bible") {
          const chObj = (kjv && kjv[item.book] && kjv[item.book][String(item.chapter)]) || {};
          const sV = item.startVerse || 1;
          const eV = item.endVerse || sV;
          const parts = [];
          for (let v = sV; v <= eV; v++) if (chObj[String(v)]) parts.push(`${eV > sV ? `[${v}] ` : ""}${chObj[String(v)]}`);
          text = parts.join(" ");
          id = `bible:${item.book}:${item.chapter}:${sV}${eV > sV ? "-" + eV : ""}`;
        } else if (item.kind === "other") {
          text = (item.snippets || []).map(s => `[Vol ${s.v} p.${s.l}] ${s.text}`).join(" | ");
          id = item.key;
        } else {
          const sObj = (qData && qData[String(item.surah)]) || {};
          const ayahsObj = sObj.ayahs || {};
          const sA = item.startAyah || 1;
          const eA = item.endAyah || sA;
          const enP = [];
          const arP = [];
          for (let a = sA; a <= eA; a++) {
            const ay = ayahsObj[String(a)];
            if (ay) {
              if (ay.en) enP.push(`${eA > sA ? `[${a}] ` : ""}${ay.en}`);
              if (ay.ar) arP.push(`${ay.ar} ﴿${a}﴾`);
            }
          }
          text = enP.join(" ");
          ar = arP.join(" ");
          id = `quran:${item.surah}:${sA}${eA > sA ? "-" + eA : ""}`;
        }
        const nowSaved = toggleSavedPassage({
          id,
          corpus: item.kind,
          ref: item.label,
          book: item.book,
          chapter: item.chapter,
          surah: item.surah,
          verse: item.startVerse || item.startAyah,
          endVerse: item.endVerse || item.endAyah,
          text,
          ar,
          linkedG: firstG,
        });
        btn.classList.toggle("is-starred", nowSaved);
        btn.textContent = nowSaved ? "★ Saved" : "☆ Save";
      });
    });
  }

  async function renderScrView() {
    syncScrCorpusButtons();
    if (scrState.corpus === "codex") {
      await renderCodexCitationsView();
      return;
    }
    if (scrState.corpus === "saved") {
      renderSavedPassagesView();
      return;
    }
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

      const savedSet = new Set(loadSavedPassages().map(x => x.id));
      for (const v of verses) {
        const isHl = scrState.highlightVerse === v;
        const pid = `bible:${scrState.book}:${scrState.chapter}:${v}`;
        const isSaved = savedSet.has(pid);
        html += `<div id="scr-v-${v}" style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;padding:5px 8px;margin-bottom:4px;border-radius:6px;${isHl ? "background:rgba(212,175,55,0.2);border-left:3px solid #f5d77f;" : ""}">
          <div style="flex:1;min-width:0;">
            <span style="color:#f5d77f;font-family:'JetBrains Mono',monospace;font-size:0.75rem;margin-right:6px;">${v}</span>
            <span>${esc(chObj[String(v)])}</span>
          </div>
          <button type="button" data-save-bible-v="${v}" class="btn-card-act ${isSaved ? "is-starred" : ""}" style="flex-shrink:0;padding:1px 7px;font-size:0.68rem;" title="Save verse to your Saved Passages">${isSaved ? "★ Saved" : "☆ Save"}</button>
        </div>`;
      }
      scrBody.innerHTML = html;
      scrBody.querySelectorAll("[data-save-bible-v]").forEach(btn => {
        btn.addEventListener("click", () => {
          const vNum = Number(btn.dataset.saveBibleV);
          const nowSaved = toggleSavedPassage({
            corpus: "bible",
            book: scrState.book,
            chapter: scrState.chapter,
            verse: vNum,
            ref: `${scrState.book} ${scrState.chapter}:${vNum}`,
            text: chObj[String(vNum)] || "",
          });
          btn.classList.toggle("is-starred", nowSaved);
          btn.textContent = nowSaved ? "★ Saved" : "☆ Save";
        });
      });
    } else if (scrState.corpus === "ancient") {
      const anc = await loadLocalAncient();
      if (!anc) {
        scrBody.innerHTML = `<div style="color:#fca5a5;">Offline Ancient Texts corpus (<code>./ref/ancient_texts.json</code>) not found.</div>`;
        return;
      }
      const works = Object.keys(anc);
      if (!anc[scrState.book]) scrState.book = works[0] || "Enuma Elish (Tablets I-VII)";
      scrBookSel.innerHTML = works.map(w => `<option value="${esc(w)}" ${w === scrState.book ? "selected" : ""}>${esc(w)}</option>`).join("");

      const workObj = anc[scrState.book] || {};
      const secs = Object.keys(workObj).map(Number).sort((a, b) => a - b);
      if (!workObj[String(scrState.chapter)]) scrState.chapter = secs[0] || 1;
      const isEnuma = scrState.book.toLowerCase().includes("enuma");
      scrChapSel.innerHTML = secs.map(c => `<option value="${c}" ${c === scrState.chapter ? "selected" : ""}>Section ${c}</option>`).join("");

      const secObj = workObj[String(scrState.chapter)] || {};
      const lines = Object.keys(secObj).map(Number).sort((a, b) => a - b);
      scrVerseSel.innerHTML = `<option value="">All (${lines.length} lines)</option>` +
        lines.map(v => `<option value="${v}" ${v === scrState.highlightVerse ? "selected" : ""}>#${v}</option>`).join("");

      let html = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <h3 style="margin:0;font-size:1.05rem;color:#f5d77f;">${esc(scrState.book)} &mdash; Section ${scrState.chapter}</h3>
      </div>`;

      const savedSet = new Set(loadSavedPassages().map(x => x.id));
      for (const v of lines) {
        const isHl = scrState.highlightVerse === v;
        const pid = `ancient:${scrState.book}:${scrState.chapter}:${v}`;
        const isSaved = savedSet.has(pid);
        html += `<div id="scr-v-${v}" style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;padding:6px 9px;margin-bottom:5px;border-radius:6px;border-bottom:1px solid rgba(255,255,255,0.05);${isHl ? "background:rgba(212,175,55,0.2);border-left:3px solid #f5d77f;" : ""}">
          <div style="flex:1;min-width:0;">
            <span style="color:#f5d77f;font-family:'JetBrains Mono',monospace;font-size:0.75rem;margin-right:6px;">${v}</span>
            <span>${esc(secObj[String(v)])}</span>
          </div>
          <button type="button" data-save-anc-v="${v}" class="btn-card-act ${isSaved ? "is-starred" : ""}" style="flex-shrink:0;padding:1px 7px;font-size:0.68rem;" title="Save passage to your Saved Passages">${isSaved ? "★ Saved" : "☆ Save"}</button>
        </div>`;
      }
      scrBody.innerHTML = html;
      scrBody.querySelectorAll("[data-save-anc-v]").forEach(btn => {
        btn.addEventListener("click", () => {
          const vNum = Number(btn.dataset.saveAncV);
          const nowSaved = toggleSavedPassage({
            corpus: "ancient",
            book: scrState.book,
            chapter: scrState.chapter,
            verse: vNum,
            ref: `${scrState.book} Sec. ${scrState.chapter}:${vNum}`,
            text: secObj[String(vNum)] || "",
          });
          btn.classList.toggle("is-starred", nowSaved);
          btn.textContent = nowSaved ? "★ Saved" : "☆ Save";
        });
      });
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

      const savedSet = new Set(loadSavedPassages().map(x => x.id));
      for (const a of ayahNums) {
        const ay = ayahsObj[String(a)] || {};
        const isHl = scrState.highlightVerse === a;
        const pid = `quran:${scrState.surah}:${a}`;
        const isSaved = savedSet.has(pid);
        html += `<div id="scr-v-${a}" style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;padding:7px 9px;margin-bottom:6px;border-radius:6px;border-bottom:1px solid rgba(255,255,255,0.05);${isHl ? "background:rgba(212,175,55,0.2);border-left:3px solid #f5d77f;" : ""}">
          <div style="flex:1;min-width:0;">
            ${showAr && ay.ar ? `<div dir="rtl" lang="ar" style="font-size:1.12rem;line-height:1.9;color:#fde68a;margin-bottom:4px;">${esc(ay.ar)} <span style="font-size:0.82rem;color:#f5d77f;">﴿${a}﴾</span></div>` : ""}
            <div><span style="color:#f5d77f;font-family:'JetBrains Mono',monospace;font-size:0.75rem;margin-right:6px;">${scrState.surah}:${a}</span><span>${esc(ay.en || "")}</span></div>
          </div>
          <button type="button" data-save-quran-a="${a}" class="btn-card-act ${isSaved ? "is-starred" : ""}" style="flex-shrink:0;padding:1px 7px;font-size:0.68rem;" title="Save ayah to your Saved Passages">${isSaved ? "★ Saved" : "☆ Save"}</button>
        </div>`;
      }
      scrBody.innerHTML = html;
      scrBody.querySelectorAll("[data-save-quran-a]").forEach(btn => {
        btn.addEventListener("click", () => {
          const aNum = Number(btn.dataset.saveQuranA);
          const ay = ayahsObj[String(aNum)] || {};
          const nowSaved = toggleSavedPassage({
            corpus: "quran",
            surah: scrState.surah,
            verse: aNum,
            ref: `Quran ${scrState.surah}:${aNum}${sObj && sObj.name ? " (" + sObj.name + ")" : ""}`,
            text: ay.en || "",
            ar: ay.ar || "",
          });
          btn.classList.toggle("is-starred", nowSaved);
          btn.textContent = nowSaved ? "★ Saved" : "☆ Save";
        });
      });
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

    if (scrState.corpus === "codex") {
      scrState.codexQuery = q;
      scrState.selectedOtherKey = null;
      await renderScrView();
      return;
    }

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
    scrBody.innerHTML = `<div style="color:#a8a29e;">Searching Bible, Quran &amp; Ancient Texts for "${esc(q)}"...</div>`;
    const [kjv, qData, ancData] = await Promise.all([loadLocalKjv(), loadLocalQuran(), loadLocalAncient()]);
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

    if (ancData && hits.length < 130) {
      const needles = [needle];
      if (needle === "marduk") needles.push("merodach");
      if (needle === "merodach") needles.push("marduk");
      if (needle === "ea" || needle === "enki") needles.push("hea");
      for (const [wName, secs] of Object.entries(ancData)) {
        const isEnuma = wName.toLowerCase().includes("enuma");
        for (const [sNum, lines] of Object.entries(secs)) {
          for (const [lNum, txt] of Object.entries(lines)) {
            const low = txt.toLowerCase();
            if (needles.some(nd => low.includes(nd))) {
              hits.push({ corpus: "ancient", book: wName, chapter: Number(sNum), verse: Number(lNum), ref: `${wName} (Sec. ${sNum}:${lNum})`, text: txt });
              if (hits.length >= 130) break;
            }
          }
          if (hits.length >= 130) break;
        }
        if (hits.length >= 130) break;
      }
    }

    if (!hits.length) {
      scrBody.innerHTML = `<div style="color:#fca5a5;">No passages matched "${esc(q)}".</div>`;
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
        } else if (h.corpus === "ancient") {
          scrState.corpus = "ancient";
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
    if (typeof initialCite === "string") {
      const raw = initialCite.trim();
      if (!scrSourceManuscriptG && window.Twelve && Number(window.Twelve.activePeekPage)) {
        scrSourceManuscriptG = Number(window.Twelve.activePeekPage);
      }
      const qm = raw.match(/^(?:Qur['’]?an|Surah)\s+(\d+)(?:\s*:\s*(\d+))?/i);
      const bm = raw.match(/^([1-3]?\s*[A-Za-z][A-Za-z\s.'-]+?)\s+(\d+)(?:\s*:\s*(\d+))?/);
      if (qm) {
        initialCite = { kind: "quran", surah: Number(qm[1]), startAyah: qm[2] ? Number(qm[2]) : null };
      } else if (bm) {
        initialCite = { kind: "bible", book: bm[1].trim(), chapter: Number(bm[2]), startVerse: bm[3] ? Number(bm[3]) : null };
      } else if (raw) {
        initialCite = { kind: "other", label: raw };
      }
    }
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
      } else if (initialCite.kind === "other" && getAncientMeta(initialCite.label)) {
        scrState.corpus = "ancient";
        scrState.book = getAncientMeta(initialCite.label).workKey;
        const cv = /\s(\d+):(\d+)/.exec(initialCite.label || "");
        scrState.chapter = cv ? Number(cv[1]) : 1;
        scrState.highlightVerse = cv ? Number(cv[2]) : null;
      }
    }
    scReaderBackdrop.classList.add("open");
    await renderScrView();
  };

  scrBibleBtn.addEventListener("click", () => { scrState.corpus = "bible"; scrState.highlightVerse = null; renderScrView(); });
  scrQuranBtn.addEventListener("click", () => { scrState.corpus = "quran"; scrState.highlightVerse = null; renderScrView(); });
  if (scrAncientBtn) scrAncientBtn.addEventListener("click", () => { scrState.corpus = "ancient"; scrState.book = "Enuma Elish (Tablets I-VII)"; scrState.chapter = 1; scrState.highlightVerse = null; renderScrView(); });
  if (scrCodexBtn) scrCodexBtn.addEventListener("click", () => { scrState.corpus = "codex"; scrState.selectedOtherKey = null; scrState.highlightVerse = null; renderScrView(); });
  if (scrSavedBtn) scrSavedBtn.addEventListener("click", () => { scrState.corpus = "saved"; scrState.highlightVerse = null; renderScrView(); });
  scrBookSel.addEventListener("change", () => {
    scrState.highlightVerse = null;
    if (scrState.corpus === "bible" || scrState.corpus === "ancient") { scrState.book = scrBookSel.value; scrState.chapter = 1; }
    else { scrState.surah = Number(scrBookSel.value); }
    renderScrView();
  });
  scrChapSel.addEventListener("change", () => {
    scrState.highlightVerse = null;
    if (scrState.corpus === "bible" || scrState.corpus === "ancient") scrState.chapter = Number(scrChapSel.value);
    renderScrView();
  });
  scrVerseSel.addEventListener("change", () => {
    scrState.highlightVerse = scrVerseSel.value ? Number(scrVerseSel.value) : null;
    renderScrView();
  });
  if (scrShowAr) scrShowAr.addEventListener("change", () => renderScrView());
  scrPrevBtn.addEventListener("click", () => {
    scrState.highlightVerse = null;
    if (scrState.corpus === "bible" || scrState.corpus === "ancient") {
      scrState.chapter = Math.max(1, scrState.chapter - 1);
    } else {
      scrState.surah = Math.max(1, scrState.surah - 1);
    }
    renderScrView();
  });
  scrNextBtn.addEventListener("click", () => {
    scrState.highlightVerse = null;
    if (scrState.corpus === "bible" || scrState.corpus === "ancient") {
      scrState.chapter += 1;
    } else {
      scrState.surah = Math.min(114, scrState.surah + 1);
    }
    renderScrView();
  });
  scrQuickGo.addEventListener("click", () => runScrQuickQuery(scrQuickJump.value));
  if (scrQuickClear) {
    scrQuickClear.addEventListener("click", () => {
      scrQuickJump.value = "";
      scrState.highlightVerse = null;
      if (scrState.corpus === "codex") {
        scrState.codexQuery = "";
        scrState.selectedOtherKey = null;
      }
      renderScrView();
      scrQuickJump.focus();
    });
  }
  scrQuickJump.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); runScrQuickQuery(scrQuickJump.value); }
  });
    const scrDockBtn = document.getElementById("scr-dock-side-by-side");
  if (scrDockBtn) {
    scrDockBtn.addEventListener("click", async () => {
      const srcG = scrSourceManuscriptG || (window.Twelve && Number(window.Twelve.activePeekPage)) || null;
      let payload = null;
      if (scrState.corpus === "bible") {
        const kjv = await loadLocalKjv();
        const chObj = kjv && kjv[scrState.book] && kjv[scrState.book][String(scrState.chapter)];
        if (chObj) {
          const vNums = Object.keys(chObj).map(Number).sort((a, b) => a - b);
          const chosen = scrState.highlightVerse && chObj[String(scrState.highlightVerse)]
            ? [scrState.highlightVerse]
            : vNums;
          payload = {
            reference: `${scrState.book} ${scrState.chapter}${scrState.highlightVerse ? ":" + scrState.highlightVerse : ""}`,
            translation: "King James Version (KJV)",
            english: chosen.map(v => `${v}. ${chObj[String(v)]}`).join("\n"),
            sourceG: srcG
          };
        }
      } else if (scrState.corpus === "quran") {
        const qData = await loadLocalQuran();
        const sObj = qData && qData[String(scrState.surah)];
        const ayahsObj = sObj && sObj.ayahs;
        if (ayahsObj) {
          const aNums = Object.keys(ayahsObj).map(Number).sort((a, b) => a - b);
          const chosen = scrState.highlightVerse && ayahsObj[String(scrState.highlightVerse)]
            ? [scrState.highlightVerse]
            : aNums;
          const showAr = scrShowAr && scrShowAr.checked;
          payload = {
            reference: `Quran ${scrState.surah}${scrState.highlightVerse ? ":" + scrState.highlightVerse : ""}${sObj.name ? " (" + sObj.name + ")" : ""}`,
            translation: showAr ? "Sahih International + Uthmani Arabic" : "Sahih International",
            arabic: showAr ? chosen.map(a => `${ayahsObj[String(a)].ar || ""} ﴿${a}﴾`).filter(Boolean).join(" ") : "",
            english: chosen.map(a => `${scrState.surah}:${a} ${ayahsObj[String(a)].en || ""}`).join("\n"),
            sourceG: srcG
          };
        }
      } else if (scrState.corpus === "ancient") {
        const anc = await loadLocalAncient();
        const secObj = anc && anc[scrState.book] && anc[scrState.book][String(scrState.chapter)];
        if (secObj) {
          const lNums = Object.keys(secObj).map(Number).sort((a, b) => a - b);
          const chosen = scrState.highlightVerse && secObj[String(scrState.highlightVerse)]
            ? [scrState.highlightVerse]
            : lNums;
          payload = {
            reference: `${scrState.book} — Sec. ${scrState.chapter}${scrState.highlightVerse ? ":" + scrState.highlightVerse : ""}`,
            translation: "Archive Ancient Texts",
            english: chosen.map(l => `${l}. ${secObj[String(l)]}`).join("\n"),
            sourceG: srcG
          };
        }
      }
      if (payload) {
        if (typeof window.__twelveIsScriptureDocked === "function" && window.__twelveIsScriptureDocked(payload.reference)) {
          scReaderBackdrop.classList.remove("open");
          if (typeof window.closeSynopticCompare === "function") {
            window.closeSynopticCompare();
          }
          return;
        }
        if (typeof window.openSynopticScripture === "function") {
          scReaderBackdrop.classList.remove("open");
          window.openSynopticScripture(payload);
        }
      }
    });
  }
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
      scrSourceManuscriptG = null;
      window.openScriptureReader();
    }
  });

  scReaderBackdrop.addEventListener("click", async (ev) => {
    const msBackBtn = ev.target && ev.target.closest("#scr-manuscript-back-btn");
    if (msBackBtn && scrSourceManuscriptG) {
      const targetG = Number(scrSourceManuscriptG);
      scrSourceManuscriptG = null;
      scReaderBackdrop.classList.remove("open");
      if (targetG && typeof window.openPeekDrawer === "function") window.openPeekDrawer(targetG);
      return;
    }
    const backBtn = ev.target && ev.target.closest("#scr-inmodal-back-btn");
    if (!backBtn || !scrInModalListSnapshot) return;
    const snap = scrInModalListSnapshot;
    scrInModalListSnapshot = null;
    scrState.corpus = snap.corpus;
    scrState.codexFilter = snap.codexFilter;
    scrState.codexQuery = snap.codexQuery;
    scrState.savedFilter = snap.savedFilter;
    scrState.selectedOtherKey = null;
    await renderScrView();
    if (scrBody) {
      scrBody.scrollTop = snap.scrollTop || 0;
      requestAnimationFrame(() => {
        if (scrBody) scrBody.scrollTop = snap.scrollTop || 0;
      });
    }
  });

  [scrBibleBtn, scrQuranBtn, scrAncientBtn, scrCodexBtn, scrSavedBtn].forEach(tabBtn => {
    if (tabBtn) {
      tabBtn.addEventListener("click", () => {
        scrInModalListSnapshot = null;
      });
    }
  });

  // Press Alt+Left anywhere (not typing in an input) to trigger the active return-loop pill
  document.addEventListener("keydown", (e) => {
    const tag = (e.target && e.target.tagName) || "";
    if (["INPUT", "TEXTAREA", "SELECT"].includes(tag) || (e.target && e.target.isContentEditable)) return;
    if (!e.altKey || e.metaKey || e.ctrlKey || e.key !== "ArrowLeft") return;
    const modalOpen = scReaderBackdrop && scReaderBackdrop.classList.contains("open");
    if (modalOpen) {
      const msBtn = document.getElementById("scr-manuscript-back-btn");
      if (msBtn && msBtn.style.display !== "none") { e.preventDefault(); msBtn.click(); return; }
      const inModalBtn = document.getElementById("scr-inmodal-back-btn");
      if (inModalBtn && inModalBtn.style.display !== "none") { e.preventDefault(); inModalBtn.click(); return; }
    }
    const passagesBtn = document.querySelector("[data-back-to-passages]");
    if (passagesBtn) { e.preventDefault(); passagesBtn.click(); return; }
    const drawerRetBtn = document.querySelector("[data-drawer-return-target]");
    if (drawerRetBtn) { e.preventDefault(); drawerRetBtn.click(); return; }
    const arcSearchBtn = document.getElementById("arc-back-to-search-btn");
    if (arcSearchBtn && arcSearchBtn.style.display !== "none") { e.preventDefault(); arcSearchBtn.click(); return; }
  });

  let cachedScripturePages = null;
  function getSortedScripturePages() {
    if (Array.isArray(cachedScripturePages) && cachedScripturePages.length) {
      return cachedScripturePages;
    }
    const gSet = new Set();
    if (window.PAGE_META && typeof window.PAGE_META === "object") {
      for (const [pgKey, pgMeta] of Object.entries(window.PAGE_META)) {
        if (pgMeta && Array.isArray(pgMeta.sc) && pgMeta.sc.length) {
          const gn = Number(pgKey);
          if (Number.isFinite(gn) && gn >= 1) gSet.add(gn);
        }
      }
    }
    if (typeof buildCodexCitationIndex === "function") {
      try {
        const idx = buildCodexCitationIndex();
        const entries = Array.isArray(idx) ? idx : (idx && Array.isArray(idx.entries) ? idx.entries : []);
        for (const item of entries) {
          if (item && Array.isArray(item.pages)) {
            for (const pg of item.pages) {
              const gn = Number(typeof pg === "object" ? pg.g : pg);
              if (Number.isFinite(gn) && gn >= 1) gSet.add(gn);
            }
          }
          if (item && item.g) {
            const gn = Number(item.g);
            if (Number.isFinite(gn) && gn >= 1) gSet.add(gn);
          }
        }
      } catch (_e) {}
    }
    cachedScripturePages = Array.from(gSet).sort((a, b) => a - b);
    return cachedScripturePages;
  }

  window.__twelveGetScripturePagePos = function(g) {
    const list = getSortedScripturePages();
    const cur = Number(g);
    return { index: list.indexOf(cur), total: list.length };
  };

  window.__twelveStepScripturePage = function(dir) {
    const list = getSortedScripturePages();
    if (!list.length || typeof window.openPeekDrawer !== "function") return;
    const cur = Number((window.Twelve && window.Twelve.activePeekPage) || 0);
    let target = null;
    if (dir > 0) {
      target = list.find((g) => g > cur) ?? list[0];
    } else {
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i] < cur) { target = list[i]; break; }
      }
      if (target === null) target = list[list.length - 1];
    }
    if (target) window.openPeekDrawer(target);
  };

  document.addEventListener("keydown", (e) => {
    const tag = (e.target && e.target.tagName) || "";
    if (["INPUT", "TEXTAREA", "SELECT"].includes(tag) || (e.target && e.target.isContentEditable)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const drawer = document.getElementById("peek-drawer");
    if (!drawer || !drawer.classList.contains("open")) return;
    if (e.key === "{") {
      e.preventDefault();
      window.__twelveStepScripturePage(-1);
    } else if (e.key === "}") {
      e.preventDefault();
      window.__twelveStepScripturePage(1);
    }
  });

  window.__twelveGetCodexCitations = buildCodexCitationIndex;
  const ARCHIVE_SECTIONS = [
    { start: 1, end: 282, label: "Outlines & Notes" },
    { start: 283, end: 712, label: "Continuous Prose" },
    { start: 713, end: 984, label: "Outlines & Notes" },
    { start: 985, end: Infinity, label: "Continuous Prose" },
  ];

  function getSectionLabelForPage(g) {
    const n = Number(g) || 0;
    const hit = ARCHIVE_SECTIONS.find(sec => n >= sec.start && n <= sec.end);
    return hit ? hit.label : "";
  }

  function toggleSectionPopover(anchorEl, currentG) {
    const existing = document.getElementById("twelve-section-popover");
    if (existing) {
      existing.remove();
      return;
    }
    const pop = document.createElement("div");
    pop.id = "twelve-section-popover";
    pop.setAttribute("role", "menu");
    pop.setAttribute("aria-label", "Archive sections");
    pop.addEventListener("keydown", ev => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        ev.stopPropagation();
        pop.remove();
        if (anchorEl && typeof anchorEl.focus === "function") anchorEl.focus();
      }
    });
    pop.style.cssText = "position:fixed;z-index:2147483647;min-width:220px;padding:6px;border-radius:8px;background:#161b22;border:1px solid rgba(212,175,55,0.45);box-shadow:0 10px 28px rgba(0,0,0,0.75);display:flex;flex-direction:column;gap:4px;";
    const rect = anchorEl.getBoundingClientRect();
    pop.style.top = `${Math.min(window.innerHeight - 200, rect.bottom + 6)}px`;
    pop.style.left = `${Math.max(8, Math.min(window.innerWidth - 236, rect.left))}px`;

    const cur = Number(currentG) || 0;
    pop.innerHTML = ARCHIVE_SECTIONS.map(sec => {
      const range = sec.end === Infinity ? `p. ${sec.start}+` : `pp. ${sec.start}–${sec.end}`;
      const isActive = cur >= sec.start && cur <= sec.end;
      const bg = isActive ? "rgba(212,175,55,0.16)" : "transparent";
      return `<button type="button" data-sec-start="${sec.start}" style="text-align:left;background:${bg};border:1px solid ${isActive ? "rgba(212,175,55,0.45)" : "transparent"};color:#e6edf3;border-radius:5px;padding:5px 8px;font-size:0.74rem;cursor:pointer;display:flex;justify-content:space-between;gap:10px;"><span>${range}</span><span style="color:rgba(212,175,55,0.92);">${sec.label}</span></button>`;
    }).join("");

    pop.querySelectorAll("[data-sec-start]").forEach(btn => {
      btn.addEventListener("click", () => {
        const target = Number(btn.dataset.secStart);
        pop.remove();
        if (target > 0 && typeof window.__twelveJumpToPage === "function") {
          window.__twelveJumpToPage(target);
        }
      });
    });

    document.body.appendChild(pop);
    setTimeout(() => {
      const onDocClick = (ev) => {
        if (!pop.contains(ev.target) && ev.target !== anchorEl) {
          pop.remove();
          document.removeEventListener("click", onDocClick);
        }
      };
      document.addEventListener("click", onDocClick);
    }, 0);
  }

  function updateSectionTagForPage(g) {
    const label = getSectionLabelForPage(g);
    const metaBtn = document.getElementById("peek-meta-toggle-btn");
    if (!metaBtn || !metaBtn.parentNode) return;
    let el = document.getElementById("twelve-section-tag");
    if (!label) {
      if (el) el.style.display = "none";
      return;
    }
    if (!el) {
      el = document.createElement("button");
      el.type = "button";
      el.id = "twelve-section-tag";
      el.style.cssText = "display:inline-flex;align-items:center;font-size:0.66rem;letter-spacing:0.03em;padding:1px 7px;margin-right:6px;border-radius:999px;border:1px solid rgba(212,175,55,0.35);color:rgba(212,175,55,0.9);background:rgba(212,175,55,0.08);white-space:nowrap;cursor:pointer;";
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        toggleSectionPopover(el, el.dataset.currentG);
      });
      metaBtn.parentNode.insertBefore(el, metaBtn);
    }
    el.dataset.currentG = String(Number(g) || 0);
    el.textContent = label;
    el.title = `Archive section (p.${Number(g)}) — click to view all ranges`;
    el.style.display = "inline-flex";
  }

  window.__twelveRenderScriptureForPage = renderScriptureBarForPage;

  // Render immediately if #peek-drawer was already opened during initial URL state hydration
  if (drawer && drawer.classList.contains("open")) {
    const starBtnEl = document.getElementById("peek-star-btn");
    const urlP = new URLSearchParams(location.search.slice(1)).get("p");
    const initialG = Number((starBtnEl && starBtnEl.dataset && starBtnEl.dataset.g) || urlP || 0);
    if (initialG > 0) renderScriptureBarForPage(initialG);
  }

})();
