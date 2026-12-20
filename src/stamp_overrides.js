(() => {
  const BTN_ID = 'tools-stamp-overrides-btn';
  const MODAL_ID = 'stamp-overrides-modal';
  const STYLE_ID = 'stamp-overrides-style';

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      #${MODAL_ID}[hidden] { display: none !important; }
      #${MODAL_ID} { position: fixed; inset: 0; z-index: 99999; display: flex; align-items: center; justify-content: center; }
      #${MODAL_ID} .so-backdrop { position: absolute; inset: 0; background: rgba(0, 0, 0, 0.55); }
      #${MODAL_ID} .so-dialog {
        position: relative; width: min(520px, 92vw); max-height: 80vh; overflow: auto;
        background: #181a1f; color: #f1f3f5; border: 1px solid rgba(255,255,255,0.14);
        border-radius: 10px; padding: 16px 18px; box-shadow: 0 18px 48px rgba(0,0,0,0.45);
        font-family: system-ui, -apple-system, sans-serif;
      }
      #${MODAL_ID} .so-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
      #${MODAL_ID} .so-header h3 { margin: 0; font-size: 1.05rem; }
      #${MODAL_ID} .so-close {
        background: transparent; border: none; color: inherit; font-size: 1.4rem;
        line-height: 1; cursor: pointer; padding: 2px 6px;
      }
      #${MODAL_ID} h4 { margin: 12px 0 8px; font-size: 0.9rem; opacity: 0.85; }
      #${MODAL_ID} .so-chips { display: flex; flex-wrap: wrap; gap: 6px; }
      #${MODAL_ID} .so-chip {
        background: #252a33; color: #e9ecef; border: 1px solid rgba(255,255,255,0.16);
        border-radius: 6px; padding: 4px 9px; font-size: 0.85rem; cursor: pointer;
      }
      #${MODAL_ID} .so-chip:hover { background: #333a47; }
    `;
    document.head.appendChild(style);
  }

  function jumpToStampPage(pageNum) {
    const modal = document.getElementById(MODAL_ID);
    if (modal) modal.hidden = true;
    if (typeof window.openCodexReader === 'function') window.openCodexReader(pageNum, 0);
    else if (typeof window.openReaderAtPage === 'function') window.openReaderAtPage(pageNum);
    else if (typeof window.goToPage === 'function') window.goToPage(pageNum);
    else window.location.hash = `#page=${pageNum}`;
  }

  function ensureModal() {
    ensureStyles();
    let modal = document.getElementById(MODAL_ID);
    if (modal) return modal;

    modal = document.createElement('div');
    modal.id = MODAL_ID;
    modal.hidden = true;
    modal.innerHTML = `
      <div class="so-backdrop" data-close></div>
      <div class="so-dialog" role="dialog" aria-modal="true" aria-labelledby="so-title">
        <div class="so-header">
          <h3 id="so-title">Stamp Overrides</h3>
          <button type="button" class="so-close" data-close aria-label="Close">×</button>
        </div>
        <div id="so-body" class="so-body">Loading…</div>
      </div>
    `;
    modal.addEventListener('click', (e) => {
      if (e.target.hasAttribute('data-close')) modal.hidden = true;
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !modal.hidden) modal.hidden = true;
    });
    document.body.appendChild(modal);
    return modal;
  }

  async function openModal() {
    const modal = ensureModal();
    const body = modal.querySelector('#so-body');
    modal.hidden = false;
    body.textContent = 'Loading…';

    try {
      const res = await fetch('data/stamp_overrides.json', { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();

      const fixed = Object.entries(data.fixed || {})
        .map(([p, meta]) => ({ page: Number(p), ...meta }))
        .sort((a, b) => a.page - b.page);
      const pending = (data.pending || []).map(Number).sort((a, b) => a - b);

      const chips = (items) =>
        items.map((item) => {
          const p = typeof item === 'number' ? item : item.page;
          const title = item.note ? `${item.note} (${item.updated_at || ''})` : (item.updated_at || '');
          return `<button type="button" class="so-chip" data-page="${p}" title="${title}">p.${p}</button>`;
        }).join('');

      body.innerHTML = `
        <section>
          <h4>Fixed (${fixed.length})</h4>
          <div class="so-chips">${fixed.length ? chips(fixed) : '<em>None logged yet.</em>'}</div>
        </section>
        ${pending.length ? `
          <section>
            <h4>Pending (${pending.length})</h4>
            <div class="so-chips">${chips(pending)}</div>
          </section>
        ` : ''}
      `;

      body.querySelectorAll('.so-chip').forEach((btn) => {
        btn.addEventListener('click', () => jumpToStampPage(Number(btn.dataset.page)));
      });
    } catch (err) {
      body.textContent = `Could not load stamp_overrides.json (${err.message}).`;
    }
  }

  document.addEventListener('click', (e) => {
    if (e.target.closest(`#${BTN_ID}`)) openModal();
  });

  window.openStampOverridesModal = openModal;

  function ensureToolsButton() {
    if (document.getElementById(BTN_ID)) return;
    const anchor =
      document.getElementById('peek-themes-btn') ||
      document.getElementById('peek-authors-btn') ||
      document.getElementById('peek-dict-btn');
    if (!anchor || !anchor.parentNode) return;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = BTN_ID;
    btn.className = 'btn-card-act';
    btn.title = 'View pages with bottom-left stamp overrides';
    btn.textContent = 'Stamp Overrides';
    btn.dataset.soBound = '1';
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openModal();
    });
    anchor.parentNode.appendChild(btn);
  }

  ensureToolsButton();
  document.addEventListener('DOMContentLoaded', ensureToolsButton);
  document.addEventListener('click', (e) => {
    if (e.target.closest('#peek-more-btn')) setTimeout(ensureToolsButton, 0);
  });
})();
