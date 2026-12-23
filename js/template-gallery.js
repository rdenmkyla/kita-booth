/*
 * Galeri template siap pakai — dipakai di halaman Pilih Frame.
 * Nge-render pencarian, kategori, grid thumbnail (di-cache), dan tombol acak.
 * Klik kartu → manggil opts.onPick(tpl).
 *
 * opts.extra: daftar item tambahan di luar PB.Frames.TEMPLATES
 *   [{ id, name, cat, poses, frame }] — dipakai buat frame bawaan (cat 'builtin')
 *   supaya muncul di galeri yang sama sebagai kategori "Bawaan".
 * opts.getFrame(item): (opsional) bangun frame buat thumbnail sesuai mode saat ini
 *   (pasangan 2 kolom vs solo 1 kolom tanpa B).
 * opts.cacheKey(item): (opsional) pembeda cache thumbnail (mis. 'pair' / 'solo').
 */
(function () {
  'use strict';

  const PB = window.PB;
  const F = PB.Frames;
  const thumbCache = new Map(); // cacheKey + id -> dataURL thumbnail

  // Kunci unik tiap item galeri. id saja TIDAK cukup: frame bawaan & template bisa
  // punya id sama (dulu 'y2k' & 'korean' ada di dua-duanya → dua kartu ikut ke-highlight).
  function keyOf(t) {
    if (!t) return '';
    if (t.builtin) return 'builtin:' + t.id;
    if (t.frame) return 'custom:' + t.id;
    return 'tpl:' + t.id;
  }

  function matches(tpl, st) {
    if (st.cat !== 'all' && tpl.cat !== st.cat) return false;
    let q = st.q.trim().toLowerCase();
    if (!q) return true;
    // semua frame 3 pose — kata "pose" di pencarian cuma diabaikan
    q = q.replace(/\b[1-8]?\s*pose\b/g, ' ').trim();
    if (!q) return true;
    const hay = [tpl.name, tpl.cat, (tpl.caption && tpl.caption.text) || '', (tpl.decor || []).map((d) => d.text).join(' ')].join(' ').toLowerCase();
    return q.split(/\s+/).every((w) => hay.includes(w));
  }

  function fillThumb(canvas, tpl, opts) {
    const modeKey = opts.cacheKey ? opts.cacheKey(tpl) : '';
    const ck = modeKey + '|' + tpl.id;
    const cached = thumbCache.get(ck);
    if (cached) {
      const img = new Image();
      img.src = cached;
      img.alt = tpl.name;
      img.className = 'tpl-thumb';
      img.decoding = 'async';
      canvas.replaceWith(img);
      return;
    }
    try {
      const frame = (opts.getFrame && opts.getFrame(tpl)) || tpl.frame || F.buildTemplateFrame(tpl);
      // noBadge: thumbnail polos tanpa badge A1/B1 kecil — badge besar & jelas ada di preview
      PB.Strip.render(canvas, frame, { a: [], b: [] }, { dateOn: false, noBadge: true }).then(() => {
        try { thumbCache.set(ck, canvas.toDataURL('image/png')); } catch (e) { /* diam */ }
      }).catch(() => {});
    } catch (e) { /* diam */ }
  }

  /**
   * @param {HTMLElement} container
   * @param {{ ids?: object, extra?: Array, getFrame?: (item) => object, cacheKey?: (item) => string, onPick?: (item) => void }} opts
   */
  function mount(container, opts = {}) {
    if (!container) return null;
    const ids = Object.assign({
      search: 'tpl-search', cats: 'tpl-cats', grid: 'tpl-grid', empty: 'tpl-empty', count: 'tpl-count'
    }, opts.ids || {});
    const st = { cat: 'all', q: '' };
    let extraItems = opts.extra || [];
    let all = [...extraItems, ...F.TEMPLATES];

    container.innerHTML =
      '<div class="tpl-toolbar"><input id="' + ids.search + '" class="input input-sm tpl-search" type="search" placeholder="Cari template… (mis. bear, y2k, natal, valentine, pasangan)" autocomplete="off" aria-label="Cari template"></div>' +
      '<div id="' + ids.cats + '" class="tpl-cats" role="tablist" aria-label="Kategori template"></div>' +
      '<div id="' + ids.grid + '" class="template-grid tpl-page-grid" role="group" aria-label="Template frame"></div>' +
      '<p id="' + ids.empty + '" class="hint hidden">Nggak ada template yang cocok — coba kata kunci lain atau kategori lain ya.</p>';

    const elSearch = container.querySelector('#' + ids.search);
    const elCats = container.querySelector('#' + ids.cats);
    const elGrid = container.querySelector('#' + ids.grid);
    const elEmpty = container.querySelector('#' + ids.empty);

    function renderCats() {
      elCats.innerHTML = '';
      const cats = extraItems && extraItems.length
        ? [{ id: 'all', label: 'Semua' }, { id: 'builtin', label: '⭐ Bawaan' }].concat(F.TEMPLATE_CATS.filter((c) => c.id !== 'all'))
        : F.TEMPLATE_CATS;
      for (const c of cats) {
        const count = c.id === 'all' ? all.length : all.filter((t) => t.cat === c.id).length;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'tpl-cat' + (st.cat === c.id ? ' selected' : '');
        b.dataset.cat = c.id;
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-selected', st.cat === c.id ? 'true' : 'false');
        b.textContent = c.label + ' (' + count + ')';
        elCats.appendChild(b);
      }
      const cnt = document.getElementById(ids.count);
      if (cnt) cnt.textContent = all.length + ' frame';
    }

    function render() {
      renderCats();
      elGrid.innerHTML = '';
      const list = all.filter((t) => matches(t, st));
      elEmpty.classList.toggle('hidden', list.length > 0);
      for (const tpl of list) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'tpl-card';
        btn.dataset.template = tpl.id;
        btn.dataset.key = keyOf(tpl);
        btn.title = 'Pakai ' + tpl.name;
        const c = document.createElement('canvas');
        c.width = 108; c.height = 270; // rasio strip asli 1080×2700 (2:5) — jangan diganti, thumbnail jadi gepeng
        c.className = 'tpl-thumb';
        const nm = document.createElement('span');
        nm.className = 'tpl-name';
        nm.textContent = tpl.name;
        btn.append(c, nm);
        elGrid.appendChild(btn);
        fillThumb(c, tpl, opts);
      }
    }

    elCats.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-cat]');
      if (!b) return;
      st.cat = b.dataset.cat;
      render();
    });
    elSearch.addEventListener('input', () => {
      st.q = elSearch.value || '';
      render();
    });
    elGrid.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-template]');
      if (!b) return;
      const tpl = all.find((t) => keyOf(t) === b.dataset.key);
      if (tpl && opts.onPick) opts.onPick(tpl);
    });

    render();
    return {
      refresh: render,
      // Perbarui daftar bawaan/custom TANPA me-reset pencarian & kategori aktif.
      // (Dulu refresh = remount -> semua filter balik ke "Semua" tiap klik template.)
      setExtra(next) {
        extraItems = next || [];
        all = [...extraItems, ...F.TEMPLATES];
        render();
      },
      getState: () => ({ cat: st.cat, q: st.q, searchValue: elSearch.value || '' }),
      random() {
        const pool = all.filter((t) => matches(t, st));
        const arr = pool.length ? pool : all;
        return arr[Math.floor(Math.random() * arr.length)];
      }
    };
  }

  PB.TemplateGallery = { mount, keyOf };
})();
