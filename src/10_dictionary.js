// Offline + Online Dictionary & Etymology Modal
(function initTwelveDictionary() {
  // --- P. Offline + Online Dictionary & Etymology Modal ('d' or double-click word) ---
  let localDictPromise = null;
  const liveDictCache = new Map();

  function loadLocalDict() {
    if (!localDictPromise) {
      localDictPromise = fetch("./ref/dict.json")
        .then((r) => (r.ok ? r.json() : {}))
        .catch(() => ({}));
    }
    return localDictPromise;
  }

  const dictBackdrop = document.createElement("div");
  dictBackdrop.id = "twelve-dict-modal";
  dictBackdrop.className = "shortcut-modal-backdrop";
  dictBackdrop.style.cursor = "pointer";
  dictBackdrop.innerHTML = `
    <div class="shortcut-modal" role="dialog" aria-modal="true" aria-label="Dictionary & Etymology" style="cursor:default;max-width:680px;width:92vw;max-height:84vh;display:flex;flex-direction:column;padding:14px 16px;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding-bottom:10px;border-bottom:1px solid rgba(255,255,255,0.1);">
        <strong style="font-size:0.96rem;color:#f5d77f;">Twelve Dictionary &amp; Etymology</strong>
        <div style="display:flex;align-items:center;gap:6px;">
          <input type="text" id="twelve-dict-input" placeholder="Enter word (e.g. hetaira, dharmakaya)..." style="width:240px;max-width:48vw;background:rgba(255,255,255,0.08);border:1px solid rgba(212,175,55,0.35);border-radius:6px;color:#f3efe6;padding:4px 9px;font-family:'JetBrains Mono',monospace;font-size:16px !important;" />
          <button type="button" id="twelve-dict-go" class="btn-card-act is-starred" style="padding:4px 10px;font-size:0.75rem;">Define</button>
          <button type="button" id="twelve-dict-close" class="btn-card-act" style="padding:3px 9px;">&times;</button>
        </div>
      </div>
      <div id="twelve-dict-body" style="overflow-y:auto;padding:12px 2px 4px;font-size:0.86rem;line-height:1.6;color:#f3efe6;">
        <div style="color:#a8a29e;">Type a word above or <strong>double-click any word</strong> in the reader to look up its definition, pronunciation, and etymology.</div>
      </div>
    </div>
  `;
  document.body.appendChild(dictBackdrop);

  function escDict(s) {
    return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  async function lookupDictionaryWord(rawWord) {
    const body = document.getElementById("twelve-dict-body");
    const input = document.getElementById("twelve-dict-input");
    const clean = String(rawWord || "").trim().replace(/^[^A-Za-z]+|[^A-Za-z'-]+$/g, "");
    if (!clean) return;
    if (input) input.value = clean;
    const key = clean.toLowerCase();

    body.innerHTML = `<div style="color:#a8a29e;">Looking up <strong>${escDict(clean)}</strong>...</div>`;

    const dict = await loadLocalDict();
    const candidates = [key];
    if (key.endsWith("ies") && key.length > 4) candidates.push(key.slice(0, -3) + "y");
    if (key.endsWith("es") && key.length > 4) candidates.push(key.slice(0, -2), key.slice(0, -1));
    if (key.endsWith("s") && key.length > 3) candidates.push(key.slice(0, -1));
    if (key.endsWith("ed") && key.length > 4) candidates.push(key.slice(0, -2), key.slice(0, -1));
    if (key.endsWith("es") && key.length > 4) candidates.push(key.slice(0, -2));
    if (key.endsWith("ing") && key.length > 5) candidates.push(key.slice(0, -3), key.slice(0, -3) + "e");
    if (key.endsWith("ily") && key.length > 5) candidates.push(key.slice(0, -3) + "y");
    if (key.endsWith("ly") && key.length > 4) candidates.push(key.slice(0, -2));
    if (key.endsWith("iness") && key.length > 7) candidates.push(key.slice(0, -5) + "y");
    if (key.endsWith("ness") && key.length > 6) candidates.push(key.slice(0, -4));
    if (key.endsWith("ment") && key.length > 6) candidates.push(key.slice(0, -4));

    const matchedKey = candidates.find((c) => dict && dict[c]);
    const localEntry = matchedKey ? dict[matchedKey] : "";

    let onlineData = liveDictCache.get(key) || null;
    let onlineMatchedKey = onlineData ? (onlineData._matchedKey || key) : "";
    if (!localEntry && !onlineData) {
      const uniqueCandidates = [...new Set(candidates)];
      for (const cand of uniqueCandidates) {
        try {
          const resp = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(cand)}`);
          if (resp.ok) {
            const arr = await resp.json();
            if (Array.isArray(arr) && arr.length) {
              onlineData = arr[0];
              onlineMatchedKey = cand;
              onlineData._matchedKey = cand;
              liveDictCache.set(key, onlineData);
              if (cand !== key) liveDictCache.set(cand, onlineData);
              break;
            }
          }
        } catch (_e) {}
      }
    }

    const searchBtnHtml = `<button type="button" id="twelve-dict-search-archive" class="btn-card-act is-starred" style="margin-top:10px;font-size:0.75rem;">Search "${escDict(clean)}" across Twelve</button>`;

    if (localEntry) {
      body.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
          <span style="font-size:1.05rem;font-weight:700;color:#f5d77f;">${escDict(matchedKey)}</span>
          <span style="font-family:'JetBrains Mono',monospace;font-size:0.68rem;color:#81c995;background:rgba(129,201,149,0.12);border:1px solid rgba(129,201,149,0.3);padding:1px 7px;border-radius:999px;">Offline Archive Lexicon</span>
        </div>
        <div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:8px;padding:10px 12px;color:#e7e5e4;">${escDict(localEntry)}</div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          ${searchBtnHtml}
          <a href="https://en.wiktionary.org/wiki/${encodeURIComponent(key)}" target="_blank" rel="noopener" class="btn-card-act" style="margin-top:10px;font-size:0.75rem;text-decoration:none;">Wiktionary &nearr;</a>
        </div>
      `;
    } else if (onlineData) {
      const phonetic = onlineData.phonetic || (onlineData.phonetics && onlineData.phonetics.find((p) => p.text)?.text) || "";
      const meaningsHtml = (onlineData.meanings || []).slice(0, 4).map((m) => {
        const defs = (m.definitions || []).slice(0, 3).map((d) => `<li>${escDict(d.definition)}${d.example ? `<div style="color:#a8a29e;font-style:italic;font-size:0.8rem;">"${escDict(d.example)}"</div>` : ""}</li>`).join("");
        return `<div style="margin-top:8px;"><span style="color:#f5d77f;font-style:italic;font-weight:600;">${escDict(m.partOfSpeech || "")}</span><ul style="margin:4px 0 0 18px;padding:0;">${defs}</ul></div>`;
      }).join("");
      const originHtml = onlineData.origin ? `<div style="margin-top:8px;padding-top:8px;border-top:1px dashed rgba(255,255,255,0.12);color:#cbd5e1;font-size:0.8rem;"><strong>Origin:</strong> ${escDict(onlineData.origin)}</div>` : "";
      body.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
          <div><span style="font-size:1.05rem;font-weight:700;color:#f5d77f;">${escDict(onlineData.word || clean)}</span> ${phonetic ? `<span style="font-family:'JetBrains Mono',monospace;font-size:0.78rem;color:#a8a29e;">${escDict(phonetic)}</span>` : ""}</div>
          <span style="font-family:'JetBrains Mono',monospace;font-size:0.68rem;color:#7dd3fc;background:rgba(56,189,248,0.12);border:1px solid rgba(56,189,248,0.3);padding:1px 7px;border-radius:999px;">Online Dictionary</span>
        </div>
        ${onlineMatchedKey && onlineMatchedKey !== key ? `<div style="color:#a8a29e;font-size:0.78rem;margin-bottom:6px;">No exact entry for <strong>${escDict(clean)}</strong> &mdash; showing root entry for <strong>${escDict(onlineMatchedKey)}</strong>.</div>` : ""}
        <div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:8px;padding:10px 12px;">${meaningsHtml}${originHtml}</div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          ${searchBtnHtml}
          <a href="https://en.wiktionary.org/wiki/${encodeURIComponent(key)}" target="_blank" rel="noopener" class="btn-card-act" style="margin-top:10px;font-size:0.75rem;text-decoration:none;">Wiktionary &nearr;</a>
        </div>
      `;
    } else {
      body.innerHTML = `
        <div style="color:#fca5a5;">No local or online entry found for <strong>${escDict(clean)}</strong> (may be a proper noun, foreign term, or OCR typo).</div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          ${searchBtnHtml}
          <a href="https://en.wiktionary.org/wiki/${encodeURIComponent(key)}" target="_blank" rel="noopener" class="btn-card-act" style="margin-top:10px;font-size:0.75rem;text-decoration:none;">Check Wiktionary &nearr;</a>
        </div>
      `;
    }

    const archiveBtn = document.getElementById("twelve-dict-search-archive");
    if (archiveBtn) {
      archiveBtn.addEventListener("click", () => {
        dictBackdrop.classList.remove("open");
        const qInput = document.getElementById("q");
        if (qInput) {
          qInput.value = clean;
          qInput.dispatchEvent(new Event("input", { bubbles: true }));
          qInput.focus();
        }
      });
    }
  }

  window.openDictionaryModal = function(initialWord = "") {
    dictBackdrop.style.display = "";
    dictBackdrop.style.pointerEvents = "";
    dictBackdrop.classList.add("open");
    const input = document.getElementById("twelve-dict-input");
    const isTouchMobile = (window.matchMedia && window.matchMedia("(pointer: coarse)").matches) || window.innerWidth <= 900;
    if (initialWord) {
      lookupDictionaryWord(initialWord);
    } else if (input && !isTouchMobile) {
      setTimeout(() => { input.focus(); input.select(); }, 30);
    }
  };

  function closeDictionaryModal() {
    const inp = document.getElementById("twelve-dict-input");
    if (inp) inp.blur();
    dictBackdrop.classList.remove("open");
  }

  dictBackdrop.addEventListener("click", (e) => {
    if (e.target === dictBackdrop || (e.target && e.target.closest && e.target.closest("#twelve-dict-close"))) {
      closeDictionaryModal();
    }
  });
  dictBackdrop.addEventListener("touchend", (e) => {
    if (e.target === dictBackdrop || (e.target && e.target.closest && e.target.closest("#twelve-dict-close"))) {
      e.preventDefault();
      closeDictionaryModal();
    }
  }, { passive: false });
  document.getElementById("twelve-dict-go")?.addEventListener("click", () => {
    const val = document.getElementById("twelve-dict-input")?.value || "";
    lookupDictionaryWord(val);
  });
  document.getElementById("twelve-dict-input")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      lookupDictionaryWord(e.target.value);
    }
  });

  document.addEventListener("click", (e) => {
    const btn = e.target && e.target.closest ? e.target.closest("#peek-dict-btn, #main-dict-btn") : null;
    if (btn) {
      e.preventDefault();
      window.openDictionaryModal("");
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && dictBackdrop.classList.contains("open")) {
      e.preventDefault();
      e.stopImmediatePropagation();
      closeDictionaryModal();
      return;
    }
    const tag = (e.target && e.target.tagName) || "";
    if (["INPUT", "TEXTAREA", "SELECT"].includes(tag) || (e.target && e.target.isContentEditable)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key && e.key.toLowerCase() === "d") {
      e.preventDefault();
      const sel = (window.getSelection ? String(window.getSelection()) : "").trim();
      const word = sel && /^[A-Za-z'-]{2,28}$/.test(sel) ? sel : "";
      window.openDictionaryModal(word);
    }
  }, true);

  function extractWordAtPoint(clientX, clientY, fallbackTarget) {
    let range = null;
    if (document.caretRangeFromPoint) {
      range = document.caretRangeFromPoint(clientX, clientY);
    } else if (document.caretPositionFromPoint) {
      const pos = document.caretPositionFromPoint(clientX, clientY);
      if (pos && pos.offsetNode) {
        range = document.createRange();
        range.setStart(pos.offsetNode, pos.offset);
      }
    }
    let node = range && range.startContainer;
    let idx = range ? range.startOffset : 0;

    if (node && node.nodeType === Node.ELEMENT_NODE) {
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      const firstText = walker.nextNode();
      if (firstText) {
        node = firstText;
        idx = 0;
      }
    }
    if ((!node || node.nodeType !== Node.TEXT_NODE) && fallbackTarget && fallbackTarget.childNodes.length === 1 && fallbackTarget.firstChild.nodeType === Node.TEXT_NODE) {
      node = fallbackTarget.firstChild;
      idx = 0;
    }
    if (!node || node.nodeType !== Node.TEXT_NODE) return "";

    const text = node.textContent || "";
    if (!text.trim()) return "";
    if (idx >= text.length) idx = text.length - 1;
    if (idx < 0) return "";
    if (!/[A-Za-z'-]/.test(text[idx])) {
      if (idx > 0 && /[A-Za-z'-]/.test(text[idx - 1])) idx -= 1;
      else if (idx + 1 < text.length && /[A-Za-z'-]/.test(text[idx + 1])) idx += 1;
      else return "";
    }
    let start = idx;
    let end = idx;
    while (start > 0 && /[A-Za-z'-]/.test(text[start - 1])) start--;
    while (end < text.length && /[A-Za-z'-]/.test(text[end])) end++;
    const word = text.slice(start, end).replace(/^[-']+|[-']+$/g, "");
    return /^[A-Za-z'-]{2,28}$/.test(word) ? word : "";
  }

  // Double-click now leaves native word selection intact so the 4-action selection popover (Search / Fix / Cite / Dict) opens instead.

})();
