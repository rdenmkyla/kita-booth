/*
 * Galeri template siap pakai — dipakai di halaman Pilih Frame.
 * Nge-render pencarian, kategori, grid thumbnail (di-cache), dan tombol acak.
 * Klik kartu → manggil opts.onPick(tpl).
 *
 * opts.extra: daftar item tambahan di luar PB.Frames.TEMPLATES
 *   [{ id, name, cat, poses, frame }] — dipakai buat 4 frame bawaan (cat 'builtin')
 *   supaya muncul di galeri yang sama sebagai kategori "Bawaan".
 */
(function () {
  'use strict';

  const PB = window.PB;
  const F = PB.Frames;
  const thumbCache = new Map(); // id -> dataURL thumbnail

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

  function fillThumb(canvas, tpl) {
    const cached = thumbCache.get(tpl.id);
    if (cached) {
      const img = new Image();
      img.src = cached;
      img.alt = tpl.name;
      img.className = 'tpl-thumb';
      canvas.replaceWith(img);
      return;
    }
    try {
      const frame = tpl.frame || F.buildTemplateFrame(tpl);
      PB.Strip.render(canvas, frame, { a: [], b: [] }, { dateOn: false }).then(() => {
        try { thumbCache.set(tpl.id, canvas.toDataURL('image/png')); } catch (e) { /* diam */ }
      }).catch(() => {});
    } catch (e) { /* diam */ }
  }

  /**
   * @param {HTMLElement} container
   * @param {{ ids?: object, extra?: Array, onPick?: (item) => void }} opts
   *   onPick menerima item galeri: untuk template biasa { id, name, cat, poses },
   *   untuk frame bawaan ditambah { builtin: true, frame }.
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
        btn.title = 'Pakai template ' + tpl.name + ' (3 pose)';
        const c = document.createElement('canvas');
        c.width = 108; c.height = 270; // rasio strip asli 1080×2700 (2:5) — jangan diganti, thumbnail jadi gepeng
        c.className = 'tpl-thumb';
        const nm = document.createElement('span');
        nm.className = 'tpl-name';
        nm.textContent = tpl.name;
        const poseEl = document.createElement('span');
        poseEl.className = 'tpl-poses';
        poseEl.textContent = '3 pose';
        btn.append(c, nm, poseEl);
        elGrid.appendChild(btn);
        fillThumb(c, tpl);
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
      const tpl = all.find((t) => t.id === b.dataset.template);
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

  PB.TemplateGallery = { mount };
})();
