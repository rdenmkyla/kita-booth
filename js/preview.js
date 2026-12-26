/*
 * kita·booth — halaman Pilih Frame:
 *  - galeri 38 frame (bawaan + template + custom lama) & pencarian/kategori
 *  - dummy foto preview berwarna sesuai palet frame (tanpa ikon apa pun; badge A/B
 *    digambar HTML sebagai overlay)
 *  - pilih frame, preview strip, sinkronisasi pilihan ke pasangan
 */
(function () {
  'use strict';

  const PB = window.PB;
  const U = PB.Util;
  const S = PB.State;
  const state = S.state;
  const $ = S.$;
  const FIXED_POSES = S.FIXED_POSES;
  const builtinById = S.builtinById;
  const defaultFrame = S.defaultFrame;
  const modeFrame = S.modeFrame;
  const frameForPoses = S.frameForPoses;
  const setFrameStatus = (text) => PB.UI.setFrameStatus(text);

  /* ============================================================
   *  Dummy foto preview (warna ngikut palet frame, tanpa ikon)
   * ============================================================ */
  const BUILTIN_HUES = { strawberry: 346, coquette: 318, y2k: 222, korean: 26 };

  function hashStr(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  function hexToHsl(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return null;
    const n = parseInt(m[1], 16);
    const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) / 2;
    let h = 0, s = 0;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0));
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) };
  }

  function paletteOf(frame) {
    if (!frame || frame.kind === 'builtin' || !frame.bgStyle) return null;
    const bg = PB.Frames.normalizeBgStyle(frame.bgStyle);
    return PB.Frames.BG_PALETTES.find((p) => p.id === bg.palette) || null;
  }

  function frameTheme(frame) {
    const pal = paletteOf(frame);
    const dark = !!(pal && (pal.id === 'mono' || pal.id === 'neon' || pal.id === 'midnight'));
    let hue;
    if (pal && pal.accent) {
      const hsl = hexToHsl(pal.accent);
      hue = hsl ? hsl.h : (hashStr(String(frame.id)) % 360);
    } else if (frame && frame.kind === 'builtin' && BUILTIN_HUES[frame.id] != null) {
      hue = BUILTIN_HUES[frame.id];
    } else {
      hue = hashStr(String(frame && frame.id || 'kita-booth')) % 360;
    }
    return { hue, dark, seed: hashStr(String(frame && frame.id || '') + '|' + (pal ? pal.id : '')) };
  }

  // Foto dummy lembut buat preview Pilih Frame & thumbnail galeri.
  // Sengaja POLOS: gradasi + cahaya lembut di tengah, tanpa ikon/teks/bulatan.
  // Badge A1..B3 digambar HTML sebagai overlay di preview (bukan di dalam dummy).
  function dummyShots(frame) {
    const slots = frame && Array.isArray(frame.slots) ? frame.slots : [];
    const theme = frameTheme(frame);
    const cache = dummyShots._cache || (dummyShots._cache = new Map());
    const out = { a: [], b: [] };
    const make = (hue, dark) => {
      const key = 'h' + Math.round(hue) + (dark ? 'd' : 'l');
      if (cache.has(key)) return cache.get(key);
      const c = document.createElement('canvas');
      c.width = 360; c.height = 480;
      const x = c.getContext('2d');
      const h = ((Math.round(hue) % 360) + 360) % 360;
      const sat = dark ? 58 : 78;
      const l1 = dark ? 62 : 76;
      const l2 = dark ? 44 : 62;
      const g = x.createLinearGradient(0, 0, 360, 480);
      g.addColorStop(0, `hsl(${h} ${sat}% ${l1}%)`);
      g.addColorStop(1, `hsl(${(h + 36) % 360} ${sat - 6}% ${l2}%)`);
      x.fillStyle = g; x.fillRect(0, 0, 360, 480);
      // cahaya lembut di TENGAH (jauh dari pojok badge)
      const r = x.createRadialGradient(180, 236, 8, 180, 236, 190);
      r.addColorStop(0, 'rgba(255,255,255,0.34)');
      r.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = r; x.fillRect(0, 0, 360, 480);
      const url = c.toDataURL('image/jpeg', 0.82);
      cache.set(key, url);
      return url;
    };
    for (const s of slots) {
      // masih satu keluarga warna dengan palet frame (nggak pelangi acak),
      // tapi cukup beda antar pose & kolom A/B biar kebaca "foto beda".
      const jitter = (theme.seed % 11) - 5;
      const hue = theme.hue + jitter + (s.who === 'b' ? 28 : -6) + s.pose * 16;
      if (!out[s.who]) out[s.who] = [];
      out[s.who][s.pose] = make(hue, theme.dark);
    }
    return out;
  }

  /* ============================================================
   *  Galeri frame
   * ============================================================ */
  function galleryItems() {
    const builtins = PB.Frames.builtins.map((f) => ({
      id: f.id, name: f.name, cat: 'builtin', poses: FIXED_POSES,
      builtin: true, frame: f
    }));
    // Frame custom lama (dari IndexedDB) tetap bisa dipilih — TAPI salinan template
    // (id diawali "tpl-") dibuang dari daftar: template sudah tampil dari katalog,
    // termasuk template lama yang sudah tidak ada di katalog kurasi baru.
    const customs = (state.customFrames || [])
      .filter((f) => !String(f.id || '').startsWith('tpl-'))
      .map((f) => ({
        id: f.id, name: f.name, cat: 'builtin', poses: FIXED_POSES,
        frame: f
      }));
    return [...builtins, ...customs];
  }

  let frameGallery = null;
  let frameGalleryMounted = false;
  let previewFrameMemo = { item: null, frame: null };

  // Frame buat thumbnail galeri, sesuai mode sekarang:
  // pasangan = 3 pose × 2 kolom, solo = 3 pose 1 kolom (tanpa B).
  function galleryPreviewFrame(item) {
    if (!item) return null;
    if (previewFrameMemo.item === item && previewFrameMemo.frame) return previewFrameMemo.frame;
    let frame = item.frame || null;
    if (!frame) {
      const tpl = PB.Frames.TEMPLATES.find((t) => t.id === item.id);
      if (!tpl) return null;
      frame = PB.Frames.buildTemplateFrame(tpl);
    }
    const built = modeFrame(frame);
    previewFrameMemo = { item, frame: built };
    return built;
  }

  function selectedGalleryItem() {
    const f = state.activeFrame;
    if (!f) return null;
    if (f.kind === 'builtin') return { key: 'builtin:' + f.id, id: f.id, name: f.name, builtin: true, frame: f };
    const rawId = String(f.id || '');
    if (rawId.startsWith('tpl-')) {
      const tplId = rawId.slice(4);
      const tpl = PB.Frames.TEMPLATES.find((t) => t.id === tplId);
      if (tpl) return { key: 'tpl:' + tpl.id, id: tpl.id, name: tpl.name, cat: tpl.cat, poses: tpl.poses, frame: f };
    }
    return { key: 'custom:' + f.id, id: f.id, name: f.name, frame: f };
  }

  function mountGallery() {
    if (frameGalleryMounted && frameGallery) return frameGallery;
    const wrap = $('frame-picker-page');
    if (!wrap) return null;
    frameGalleryMounted = true;
    frameGallery = PB.TemplateGallery.mount(wrap, {
      ids: { search: 'frame-search', cats: 'frame-cats', grid: 'frame-grid', empty: 'frame-empty', count: 'frame-count' },
      extra: galleryItems(),
      getFrame: galleryPreviewFrame,
      getShots: (item, frame) => {
        const f = frame || galleryPreviewFrame(item);
        return f ? dummyShots(f) : { a: [], b: [] };
      },
      cacheKey: () => (state.mode === 'solo' ? 'solo' : 'pair'),
      onPick: (item) => { pickGalleryItem(item); }
    });
    return frameGallery;
  }

  function refreshFrameGallery() {
    // Perbarui daftar bawaan/custom TANPA remount — pencarian, kategori aktif,
    // dan posisi scroll halaman tidak boleh reset hanya karena klik template.
    if (!frameGalleryMounted || !frameGallery || !frameGallery.setExtra) {
      mountGallery();
      markSelectedInGallery();
      return;
    }
    frameGallery.setExtra(galleryItems());
    markSelectedInGallery();
  }

  function markSelectedInGallery() {
    requestAnimationFrame(() => {
      const sel = selectedGalleryItem();
      const selKey = sel ? sel.key : null;
      document.querySelectorAll('#frame-grid .tpl-card').forEach((card) => {
        // bandingkan KUNCI unik (builtin:/tpl:/custom:), bukan id mentah — dulu id 'y2k'
        // ada di frame bawaan & template sekaligus sehingga dua kartu ikut terpilih.
        const on = !!selKey && card.dataset.key === selKey;
        card.classList.toggle('selected', on);
        let check = card.querySelector('.tpl-check');
        if (on && !check) {
          check = document.createElement('span');
          check.className = 'tpl-check';
          check.textContent = '✓ Terpilih';
          card.appendChild(check);
        } else if (!on && check) {
          check.remove();
        }
      });
    });
  }

  async function pickGalleryItem(item) {
    if (!item) return;
    if (state.phase === 'running') {
      U.toast('Sesi lagi jalan — tunggu selesai dulu ya.', 'info', 2400);
      return;
    }
    const base = item.builtin && item.frame ? item.frame : (item.frame || null);
    if (base) {
      // bawaan / custom lama: pilih frame (chooseFrame yang menyesuaikan ke mode solo/pasangan)
      await chooseFrame(base, { broadcast: true });
      U.toast(`Frame "${base.name || 'ini'}" dipasang ✨`, 'success', 2400);
      return;
    }
    const tpl = PB.Frames.TEMPLATES.find((t) => t.id === item.id);
    if (!tpl) return;
    await applyTemplateFromRoom(tpl);
  }

  // Badge A1..B3 di atas preview strip: posisinya dihitung dari koordinat slot ASLI,
  // jadi nempel persis di pojok kiri atas tiap kotak (bukan kira-kira).
  function layoutBadges(frame) {
    const wrap = $('pv-badges');
    const canvas = $('preview-strip-canvas');
    if (!wrap || !canvas || !frame) return;
    wrap.innerHTML = '';
    const stage = wrap.parentElement;
    const sr = stage.getBoundingClientRect();
    const cr = canvas.getBoundingClientRect();
    if (!sr.width || !cr.width) return;
    const ox = cr.left - sr.left, oy = cr.top - sr.top;
    for (const s of frame.slots) {
      const b = document.createElement('span');
      b.className = 'pv-badge' + (s.who === 'b' ? ' b' : '');
      b.textContent = PB.Frames.labelForSlot(s);
      // ukuran badge ikut lebar kotak di layar: di HP preview-nya kecil, badge jangan sampai
      // menutupi setengah foto; di desktop tetap kebaca jelas.
      const slotW = s.w * cr.width;
      const fs = Math.max(8, Math.min(12, slotW * 0.18));
      const inset = Math.max(3, Math.min(8, slotW * 0.085));
      b.style.fontSize = fs.toFixed(1) + 'px';
      b.style.left = (ox + s.x * cr.width + inset) + 'px';
      b.style.top = (oy + s.y * cr.height + inset) + 'px';
      wrap.appendChild(b);
    }
  }

  async function renderFramePreview() {
    const canvas = $('preview-strip-canvas');
    const nameEl = $('pv-name');
    const metaEl = $('pv-meta');
    const frame = state.activeFrame;
    if (!frame) return;
    const seq = ++state.previewSeq;
    if (nameEl) nameEl.textContent = frame.name;
    const catLabel = frame.kind === 'builtin' ? 'Frame Bawaan'
      : (String(frame.id || '').startsWith('tpl-') ? 'Template' : 'Frame Tersimpan');
    const slotCount = Array.isArray(frame.slots) ? frame.slots.length : 0;
    const hasB = slotCount > 0 && frame.slots.some((s) => s.who === 'b');
    if (metaEl) metaEl.textContent = `${catLabel} · ${slotCount} kotak foto`;
    const legendB = $('pv-legend-b');
    if (legendB) legendB.classList.toggle('hidden', !hasB);
    const hintEl = $('pv-hint');
    if (hintEl) hintEl.innerHTML = hasB
      ? 'Kolom <b>A</b> = foto kamu, kolom <b>B</b> = foto pasangan.'
      : 'Kolom <b>A</b> = foto kamu.';
    // preview hasil strip (foto dummy sesuai palet) + badge A/B di dalam tiap kotak;
    // kalau kamera live sudah nyala, video langsung menggantikan dummy di kotak frame.
    const liveVideos = PB.Session && PB.Session.getLiveVideos ? PB.Session.getLiveVideos() : null;
    const renderOpts = { dateOn: state.dateOn, caption: frame.caption, liveVideos, liveFirst: !!liveVideos };
    if (canvas) {
      if (liveVideos) {
        if (canvas.width !== 360 || canvas.height !== 900) { canvas.width = 360; canvas.height = 900; }
      } else if (canvas.width !== 432 || canvas.height !== 1080) {
        canvas.width = 432; canvas.height = 1080;
      }
      try {
        await PB.Strip.render(canvas, frame, dummyShots(frame), renderOpts);
      } catch (e) {
        // jangan diam: preview kosong adalah bug yang harus ketauan di console
        console.warn('[kita-booth] render preview gagal:', e);
        try {
          await PB.Strip.render(canvas, frame, { a: [], b: [] }, { dateOn: state.dateOn, caption: frame.caption });
        } catch (e2) { console.warn('[kita-booth] render preview retry gagal:', e2); }
      }
    }
    if (seq !== state.previewSeq) return;
    layoutBadges(frame);
    markSelectedInGallery();
    PB.UI.updateFramePageControls();
  }

  /* ============================================================
   *  Pilih frame & sinkron ke pasangan
   * ============================================================ */
  function findLocalFrame(id) {
    return state.customFrames.find((f) => f.id === id) || state.runtimeFrames.get(id) || null;
  }

  function renderFramePicker() {
    mountGallery();
    markSelectedInGallery();
  }

  function applyRemoteFrame(frame) {
    if (!frame) return;
    state.activeFrame = modeFrame(frame);
    state.poseOption = FIXED_POSES;
    S.syncCaptionFromFrame(frame);
    if (state.view === 'frame') renderFramePreview();
    renderFramePicker();
    PB.UI.updateDots();
    PB.UI.updateStageHint();
    PB.UI.updateControls();
    PB.Session.renderStripPreview();
  }

  async function chooseFrame(frame, { broadcast = true } = {}) {
    if (!frame) return;
    if (state.phase === 'running') {
      U.toast('Sesi lagi jalan — tunggu selesai atau batalkan dulu ya.', 'info', 2400);
      return;
    }
    state.activeFrame = modeFrame(frame);
    state.poseOption = FIXED_POSES;
    S.syncCaptionFromFrame(frame);
    renderFramePicker();
    if (state.view === 'frame') renderFramePreview();
    PB.UI.updateDots();
    PB.UI.updateStageHint();
    PB.UI.updateControls();
    await PB.Session.renderStripPreview();

    if (!broadcast || state.mode !== 'room' || !state.room || !state.partner) return;

    state.room.send({
      type: 'frame-select',
      frame: { kind: frame.kind, id: frame.id },
      poses: PB.Frames.poseCount(frame) || undefined,
      dateOn: state.dateOn
    }).catch(() => {});

    // yang dikirim versi yang benar-benar aktif di sesi (mis. frame custom lama
    // yang dinormalisasi ke 3 pose), bukan objek aslinya — biar cek aktif di transfer cocok
    const active = state.activeFrame;
    if (active && active.kind === 'custom' && !active.runtime) {
      PB.Transfer.sendCustomFrame(active).catch((e) => console.error(e));
    } else {
      setFrameStatus('');
    }
  }

  async function reloadCustomFrames(opts = {}) {
    void opts;
    let frames = [];
    try {
      const rows = await PB.FrameStore.getAll();
      frames = rows.map((r) => {
        try { return PB.Frames.normalizeCustomFrame(r); } catch (e) {
          return PB.Frames.normalizeCustomFrame(Object.assign({}, r, {
            slots: PB.Frames.defaultSlots(), bgStyle: null, decor: [], radius: 22
          }));
        }
      });
    } catch (e) {
      console.warn('[kita-booth] gagal memuat frame custom:', e);
      frames = [];
    }
    state.customFrames = frames;

    // kalau frame aktif custom diubah/dihapus, sinkronkan
    if (state.activeFrame && state.activeFrame.kind === 'custom' && !state.activeFrame.runtime) {
      const fresh = frames.find((f) => f.id === state.activeFrame.id);
      if (fresh) {
        state.activeFrame = modeFrame(fresh);
        state.poseOption = FIXED_POSES;
      } else if (state.view === 'room' || state.view === 'frame') {
        const fallback = defaultFrame();
        state.preferredFrameId = null;
        state.activeFrame = modeFrame(fallback);
        state.poseOption = FIXED_POSES;
        if (state.room && state.partner) {
          state.room.send({
            type: 'frame-select',
            frame: { kind: 'builtin', id: fallback.id },
            poses: state.poseOption || undefined,
            dateOn: state.dateOn
          }).catch(() => {});
        }
        setFrameStatus('');
        PB.UI.updateDots();
        PB.UI.updateStageHint();
        PB.Session.renderStripPreview();
        if (state.view === 'frame') renderFramePreview();
      }
    }

    if (state.view === 'room' || state.view === 'frame') {
      renderFramePicker();
      PB.UI.updateControls();
      if (state.view === 'frame') { refreshFrameGallery(); PB.UI.updateFramePageControls(); }
    }
  }

  async function onFrameSaved(frame) {
    await reloadCustomFrames();
    const fresh = state.customFrames.find((f) => f.id === frame.id) || frame;
    state.preferredFrameId = fresh.id;
    if (state.view === 'lobby') return;
    state.poseOption = FIXED_POSES;
    await chooseFrame(fresh, { broadcast: true });
  }

  function syncActiveFrameToPartner() {
    if (!state.room || !state.partner || !state.activeFrame) return;
    if (state.role === 'host') {
      state.lastFrameSyncSid = state.partner.sid;
      state.lastFrameSyncAt = Date.now();
    }
    state.room.send({
      type: 'frame-select',
      frame: { kind: state.activeFrame.kind, id: state.activeFrame.id },
      poses: PB.Frames.poseCount(state.activeFrame) || undefined,
      dateOn: state.dateOn
    }).catch(() => {});
    if (state.activeFrame.kind === 'custom' && !state.activeFrame.runtime) {
      PB.Transfer.sendCustomFrame(state.activeFrame).catch((e) => console.error(e));
    }
  }

  // host mengirim frame aktif ke pasangan, sekali saja per kehadiran (kecuali dipaksa)
  function hostSyncFrame(force = false) {
    if (state.role !== 'host' || state.mode !== 'room' || !state.partner) return false;
    if (!force && state.lastFrameSyncSid === state.partner.sid && Date.now() - state.lastFrameSyncAt < 1500) return false;
    syncActiveFrameToPartner();
    return true;
  }

  /* ============================================================
   *  Template langsung dari halaman Pilih Frame
   * ============================================================ */
  // Klik template di halaman Pilih Frame: bangun frame 3 pose (simetris),
  // simpan sebagai frame custom (sekali per template), aktifkan & kirim ke pasangan.
  async function applyTemplateFromRoom(tpl) {
    if (!tpl) return;
    if (state.phase === 'running') {
      U.toast('Sesi lagi jalan — tunggu selesai atau batalkan dulu ya.', 'info', 2400);
      return;
    }
    state.poseOption = FIXED_POSES;
    let frame;
    try { frame = PB.Frames.buildTemplateFrame(tpl); } catch (err) { U.toast('Template gagal dimuat: ' + err.message, 'error'); return; }
    frame.id = 'tpl-' + tpl.id;
    const now = Date.now();
    const existing = await PB.FrameStore.get(frame.id);
    const record = PB.Frames.normalizeCustomFrame(Object.assign({}, frame, {
      id: frame.id,
      name: tpl.name,
      bgBlob: null,
      mime: '',
      createdAt: (existing && existing.createdAt) || now,
      updatedAt: now
    }));
    try {
      await PB.FrameStore.save(record);
    } catch (err) {
      U.toast('Gagal menyimpan template: ' + err.message, 'error');
      return;
    }
    await reloadCustomFrames();
    const fresh = state.customFrames.find((f) => f.id === record.id) || record;
    state.preferredFrameId = fresh.id;
    await chooseFrame(fresh, { broadcast: true });
    U.toast(`Frame "${tpl.name}" dipasang ✨`, 'success', 2400);
  }

  function onFrameSelect(msg) {
    if (typeof msg.dateOn === 'boolean' && msg.dateOn !== state.dateOn) {
      PB.Session.applyDateOn(msg.dateOn, { broadcast: false });
    }
    const f = msg.frame;
    if (!f || !f.id) return;
    // semua frame sekarang 3 pose — field poses lama diabaikan (kompatibilitas)
    if (f.kind === 'builtin') {
      const b = builtinById(f.id);
      if (b) applyRemoteFrame(frameForPoses(b));
    } else {
      const found = findLocalFrame(f.id);
      if (found) {
        applyRemoteFrame(frameForPoses(found));
        if (!found.runtime) setFrameStatus('');
      } else {
        // template dari pasangan yang belum ada lokal: bangun dari katalog template
        // (transfer frame penuh menyusul; ini cuma jaga-jaga biar preview langsung kebentuk)
        const tpl = PB.Frames.TEMPLATES.find((t) => ('tpl-' + t.id) === f.id);
        if (tpl) {
          const built = PB.Frames.buildTemplateFrame(tpl);
          built.id = f.id;
          state.runtimeFrames.set(built.id, built);
          applyRemoteFrame(built);
        }
      }
    }
  }

  PB.Preview = {
    dummyShots, layoutBadges, mountGallery, refreshFrameGallery, markSelectedInGallery,
    galleryItems, pickGalleryItem, selectedGalleryItem, renderFramePreview, renderFramePicker,
    findLocalFrame, applyRemoteFrame, chooseFrame, reloadCustomFrames, onFrameSaved,
    hostSyncFrame, syncActiveFrameToPartner, applyTemplateFromRoom, onFrameSelect
  };
})();
