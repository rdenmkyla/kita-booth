/*
 * Editor Frame Custom:
 * - upload gambar background (PNG/JPG/WebP, maks 5 MB) -> dikonversi ke WebP 1080x2700
 *  - 8 slot foto (4 pose x 2 orang) bisa digeser & di-resize
 * - kotak foto bisa dihapus / ditambah (1..16 kotak, maks 8 pose per sisi)
 * - simpan ke IndexedDB, template PNG, ekspor/impor .pbframe
 */
(function () {
  'use strict';

  const PB = window.PB;
  const U = PB.Util;
  const EDW = 648;
  const EDH = 1620;
  const MAX_UPLOAD = 5 * 1024 * 1024;

  const $id = (id) => document.getElementById(id);

  const st = {
    editingId: null,
    bgBlob: null,
    bitmap: null,
    slots: PB.Frames.defaultSlots(),
    selected: null,
    drag: null,
    saved: [],
    inited: false
  };

  function el() {
    return {
      modal: $id('modal-editor'),
      canvas: $id('editor-canvas'),
      name: $id('editor-name'),
      fileInfo: $id('editor-file-info'),
      saved: $id('saved-frames'),
      fileBg: $id('file-frame-bg'),
      fileImport: $id('file-frame-import'),
      hint: $id('editor-hint')
    };
  }

  function app() { return window.PB && PB.App ? PB.App : null; }

  function blankFrame(keepSaved) {
    st.editingId = null;
    st.bgBlob = null;
    st.bitmap = null;
    st.slots = PB.Frames.defaultSlots();
    st.selected = null;
    st.drag = null;
    const e = el();
    if (e.name) e.name.value = '';
    if (e.fileInfo) e.fileInfo.textContent = 'Belum ada gambar — upload dulu, atau pakai template.';
  }

  function setFileInfo(text) {
    const e = el();
    if (e.fileInfo) e.fileInfo.textContent = text;
  }

  function drawCover(ctx, img, W, H) {
    const iw = img.width || img.naturalWidth;
    const ih = img.height || img.naturalHeight;
    const sr = W / H, ir = iw / ih;
    let sx, sy, sw, sh;
    if (ir > sr) { sh = ih; sw = sh * sr; sx = (iw - sw) / 2; sy = 0; }
    else { sw = iw; sh = sw / sr; sx = 0; sy = (ih - sh) / 2; }
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, W, H);
  }

  function drawEditor() {
    const e = el();
    const canvas = e.canvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const W = EDW, H = EDH;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);

    if (st.bitmap) {
      drawCover(ctx, st.bitmap, W, H);
    } else {
      ctx.fillStyle = '#fff8f3';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#fdeee6';
      for (let y = 0; y < H; y += 36) {
        for (let x = (Math.floor(y / 36) % 2) * 36; x < W; x += 72) {
          ctx.beginPath();
          ctx.arc(x + 18, y + 18, 3, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    const order = [];
    st.slots.forEach((_, i) => { if (i !== st.selected) order.push(i); });
    if (st.selected != null) order.push(st.selected);

    for (const i of order) {
      const slot = st.slots[i];
      const x = slot.x * W, y = slot.y * H, w = slot.w * W, h = slot.h * H;
      const sel = st.selected === i;
      ctx.save();
      U.roundRect(ctx, x, y, w, h, 10);
      ctx.fillStyle = sel ? 'rgba(255,255,255,0.42)' : 'rgba(255,255,255,0.30)';
      ctx.fill();
      ctx.setLineDash(sel ? [] : [9, 6]);
      ctx.lineWidth = sel ? 5 : 3;
      ctx.strokeStyle = sel ? '#ff2e7a' : '#e85d8a';
      ctx.stroke();
      ctx.setLineDash([]);

      // label pill
      const label = PB.Frames.labelForSlot(slot);
      ctx.font = '700 26px Quicksand, sans-serif';
      const tw = ctx.measureText(label).width;
      const pillW = tw + 24, pillH = 36, px = x + 10, py = y + 10;
      U.roundRect(ctx, px, py, pillW, pillH, 18);
      ctx.fillStyle = sel ? '#ff2e7a' : 'rgba(255,255,255,0.94)';
      ctx.fill();
      if (!sel) { ctx.strokeStyle = 'rgba(232,93,138,0.55)'; ctx.lineWidth = 2; ctx.stroke(); }
      ctx.fillStyle = sel ? '#ffffff' : '#d6336c';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, px + pillW / 2, py + pillH / 2 + 1);

      if (sel) {
        // resize handle (pojok kanan-bawah)
        const hx = x + w, hy = y + h;
        ctx.beginPath();
        ctx.arc(hx, hy, 14, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.strokeStyle = '#ff2e7a';
        ctx.lineWidth = 5;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(hx - 5, hy - 5);
        ctx.lineTo(hx + 5, hy + 5);
        ctx.strokeStyle = '#ff2e7a';
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      ctx.restore();
    }
    updateEditorMeta();
  }

  /* ---------- tambah / hapus kotak foto ---------- */

  function rectFree(x, y, w, h, slots) {
    return !slots.some((s) => x < s.x + s.w && x + w > s.x && y < s.y + s.h && y + h > s.y);
  }

  function findSpot(slots, w, h) {
    const xs = [PB.Frames.COL_X[0] / PB.Frames.STRIP_W, PB.Frames.COL_X[1] / PB.Frames.STRIP_W, 0.04, 0.36, 0.63];
    for (const x of xs) {
      if (x + w > 1) continue;
      for (let y = 0.03; y + h <= 0.985; y += 0.03) {
        if (rectFree(x, y, w, h, slots)) return { x, y };
      }
    }
    const n = slots.length;
    return {
      x: Math.max(0, Math.min(1 - w, 0.06 + (n % 6) * 0.05)),
      y: Math.max(0, Math.min(1 - h, 0.06 + (n % 5) * 0.06))
    };
  }

  function addSlot() {
    if (st.slots.length >= PB.Frames.MAX_SLOTS) {
      U.toast(`Maksimal ${PB.Frames.MAX_SLOTS} kotak foto.`, 'info', 2600);
      return;
    }
    const countA = st.slots.filter((s) => s.who === 'a').length;
    const countB = st.slots.filter((s) => s.who === 'b').length;
    let who = st.selected != null && st.slots[st.selected]
      ? st.slots[st.selected].who
      : (countA <= countB ? 'a' : 'b');
    let countWho = who === 'a' ? countA : countB;
    if (countWho >= PB.Frames.MAX_POSES) {
      const other = who === 'a' ? 'b' : 'a';
      const otherCount = other === 'a' ? countA : countB;
      if (otherCount >= PB.Frames.MAX_POSES) {
        U.toast(`Maksimal ${PB.Frames.MAX_POSES} pose per sisi.`, 'info', 2800);
        return;
      }
      U.toast(`Sisi ${who.toUpperCase()} sudah ${PB.Frames.MAX_POSES} pose — kotak baru ditaruh di sisi ${other.toUpperCase()}.`, 'info', 3200);
      who = other;
      countWho = otherCount;
    }
    const w = PB.Frames.SLOT_W / PB.Frames.STRIP_W;
    const h = PB.Frames.SLOT_H / PB.Frames.STRIP_H;
    const spot = findSpot(st.slots, w, h);
    st.slots.push({ who, pose: countWho, x: spot.x, y: spot.y, w, h });
    st.slots = PB.Frames.compactPoses(st.slots);
    st.selected = st.slots.length - 1;
    st.drag = null;
    drawEditor();
  }

  function deleteSelectedSlot() {
    if (st.selected == null || !st.slots[st.selected]) {
      U.toast('Klik dulu kotak foto yang mau dihapus.', 'info', 2400);
      return;
    }
    if (st.slots.length <= 1) {
      U.toast('Minimal harus ada 1 kotak foto di frame.', 'info', 2600);
      return;
    }
    st.slots.splice(st.selected, 1);
    st.slots = PB.Frames.compactPoses(st.slots);
    st.selected = null;
    st.drag = null;
    drawEditor();
  }

  function updateEditorMeta() {
    const info = $id('editor-slot-info');
    const delBtn = $id('btn-editor-del-slot');
    const addBtn = $id('btn-editor-add-slot');
    const slots = st.slots || [];
    const countA = slots.filter((s) => s.who === 'a').length;
    const countB = slots.filter((s) => s.who === 'b').length;
    const poses = PB.Frames.poseCount({ slots });
    const sel = st.selected != null && slots[st.selected] ? ` · dipilih ${PB.Frames.labelForSlot(slots[st.selected])}` : '';
    if (info) info.textContent = `${slots.length} kotak foto · ${poses} pose (A: ${countA} · B: ${countB})${sel}`;
    if (delBtn) delBtn.disabled = st.selected == null || slots.length <= 1;
    if (addBtn) addBtn.disabled = slots.length >= PB.Frames.MAX_SLOTS;
  }

  /* ---------- hit testing & drag ---------- */

  function canvasPos(ev) {
    const rect = el().canvas.getBoundingClientRect();
    const nx = (ev.clientX - rect.left) / rect.width;
    const ny = (ev.clientY - rect.top) / rect.height;
    return { nx, ny, x: nx * EDW, y: ny * EDH };
  }

  function hitTest(px, py) {
    if (st.selected != null) {
      const s = st.slots[st.selected];
      if (s) {
        const hx = (s.x + s.w) * EDW, hy = (s.y + s.h) * EDH;
        if (Math.hypot(px - hx, py - hy) <= 28) return { type: 'resize', idx: st.selected };
      }
    }
    for (let i = st.slots.length - 1; i >= 0; i--) {
      const s = st.slots[i];
      const x = s.x * EDW, y = s.y * EDH, w = s.w * EDW, h = s.h * EDH;
      if (px >= x && px <= x + w && py >= y && py <= y + h) return { type: 'move', idx: i };
    }
    return null;
  }

  function onPointerDown(ev) {
    if (!el().modal || el().modal.classList.contains('hidden')) return;
    const canvas = el().canvas;
    const p = canvasPos(ev);
    const hit = hitTest(p.x, p.y);
    if (!hit) {
      st.selected = null;
      drawEditor();
      return;
    }
    ev.preventDefault();
    try { canvas.setPointerCapture(ev.pointerId); } catch (e) { /* diam */ }
    st.selected = hit.idx;
    const s = st.slots[hit.idx];
    st.drag = {
      type: hit.type, idx: hit.idx,
      startNx: p.nx, startNy: p.ny,
      orig: { x: s.x, y: s.y, w: s.w, h: s.h }
    };
    drawEditor();
  }

  function onPointerMove(ev) {
    if (!st.drag) return;
    ev.preventDefault();
    const p = canvasPos(ev);
    const dx = p.nx - st.drag.startNx;
    const dy = p.ny - st.drag.startNy;
    const o = st.drag.orig;
    const s = st.slots[st.drag.idx];
    if (st.drag.type === 'move') {
      s.x = U.clamp(o.x + dx, 0, 1 - o.w);
      s.y = U.clamp(o.y + dy, 0, 1 - o.h);
    } else {
      s.w = U.clamp(o.w + dx, 0.07, 1 - o.x);
      s.h = U.clamp(o.h + dy, 0.035, 1 - o.y);
    }
    drawEditor();
  }

  function onPointerUp(ev) {
    if (!st.drag) return;
    st.drag = null;
    try { el().canvas.releasePointerCapture(ev.pointerId); } catch (e) { /* diam */ }
  }

  /* ---------- upload background ---------- */

  async function handleBgFile(file) {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
      U.toast('Format gambar harus PNG, JPG, atau WebP ya.', 'error');
      return;
    }
    if (file.size > MAX_UPLOAD) {
      U.toast('Ukuran gambar maksimal 5 MB.', 'error');
      return;
    }
    try {
      setFileInfo('Memproses gambar…');
      const img = await U.decodeBlob(file);
      const canvas = document.createElement('canvas');
      canvas.width = PB.Frames.STRIP_W;
      canvas.height = PB.Frames.STRIP_H;
      const ctx = canvas.getContext('2d');
      drawCover(ctx, img, canvas.width, canvas.height);
      let blob = await U.canvasToBlob(canvas, 'image/webp', 0.86);
      if (!blob || blob.type !== 'image/webp') {
        // browser nggak dukung encode WebP -> pakai PNG
        blob = await U.canvasToBlob(canvas, 'image/png');
      }
      st.bgBlob = blob;
      st.bitmap = await U.decodeBlob(blob);
      st.selected = null;
      const kb = Math.round(blob.size / 1024);
      setFileInfo(`Gambar siap (${file.name}, ${Math.round(file.size / 1024)} KB → dikompres ${kb} KB).`);
      drawEditor();
      updateEditorMeta();
    } catch (err) {
      console.error(err);
      setFileInfo('Gagal memproses gambar. Coba file lain.');
      U.toast('Gagal memproses gambar: ' + err.message, 'error');
    }
  }

  /* ---------- template PNG ---------- */

  async function downloadTemplate() {
    await U.ensureFonts();
    const W = PB.Frames.STRIP_W, H = PB.Frames.STRIP_H;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');

    ctx.fillStyle = '#fffdf9';
    ctx.fillRect(0, 0, W, H);

    // garis panduan luar
    ctx.save();
    ctx.strokeStyle = '#eadfd4';
    ctx.lineWidth = 4;
    ctx.setLineDash([18, 14]);
    ctx.strokeRect(24, 24, W - 48, H - 48);
    ctx.restore();

    ctx.fillStyle = '#8b7c70';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 34px Quicksand, sans-serif';
    ctx.fillText('TEMPLATE FRAME · kita·booth', W / 2, 52);
    ctx.font = '500 20px Quicksand, sans-serif';
    ctx.fillStyle = '#b3a498';
    ctx.fillText('1080 × 2700 px  ·  area pink = jendela foto (A = kamu, B = pasangan)', W / 2, 82);

    for (const slot of PB.Frames.defaultSlots()) {
      const x = slot.x * W, y = slot.y * H, w = slot.w * W, h = slot.h * H;
      ctx.save();
      U.roundRect(ctx, x, y, w, h, 22);
      ctx.fillStyle = '#ffe4ed';
      ctx.fill();
      ctx.setLineDash([16, 12]);
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#e3668a';
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#d45c82';
      ctx.font = '700 76px Quicksand, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(PB.Frames.labelForSlot(slot), x + w / 2, y + h / 2 - 6);
      ctx.font = '600 22px Quicksand, sans-serif';
      ctx.fillStyle = 'rgba(212,92,130,0.75)';
      ctx.fillText('foto di sini', x + w / 2, y + h / 2 + 54);
      ctx.restore();
    }

    ctx.fillStyle = '#b3a498';
    ctx.font = '500 22px Quicksand, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('area bawah ini buat stempel tanggal otomatis', W / 2, 2668);

    const blob = await U.canvasToBlob(c, 'image/png');
    U.downloadBlob(blob, 'template-frame-kita-booth.png');
    U.toast('Template PNG terunduh. Desain di Canva/Figma, ekspor PNG, lalu upload lagi di sini.', 'info', 4500);
  }

  /* ---------- simpan / hapus / ekspor / impor ---------- */

  function slugify(name) {
    return String(name || 'frame').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'frame';
  }

  function recordToFrame(rec) {
    return Object.assign({}, rec, { kind: 'custom' });
  }

  async function saveFrame() {
    if (!st.bgBlob) {
      U.toast('Upload gambar frame dulu ya (langkah 1).', 'error');
      return;
    }
    let slots;
    try {
      slots = PB.Frames.normalizeSlots(st.slots);
    } catch (err) {
      U.toast('Posisi slot tidak valid: ' + err.message, 'error');
      return;
    }
    const e = el();
    const name = ((e.name && e.name.value) || '').trim().slice(0, 30) || 'Frame Custom';
    const now = Date.now();
    let createdAt = now;
    if (st.editingId) {
      const old = await PB.FrameStore.get(st.editingId);
      if (old && old.createdAt) createdAt = old.createdAt;
    }
    const record = {
      id: st.editingId || ('custom-' + now.toString(36) + '-' + U.uid(4)),
      kind: 'custom',
      name,
      width: PB.Frames.STRIP_W,
      height: PB.Frames.STRIP_H,
      radius: 22,
      slots,
      bgBlob: st.bgBlob,
      mime: st.bgBlob.type || 'image/webp',
      createdAt,
      updatedAt: now
    };
    try {
      await PB.FrameStore.save(record);
      st.editingId = record.id;
      await refreshSaved();
      closeModal();
      U.toast(`Frame "${record.name}" tersimpan ✨ (${slots.length} kotak · ${PB.Frames.poseCount({ slots })} pose)`, 'success');
      const a = app();
      if (a && typeof a.onFrameSaved === 'function') await a.onFrameSaved(recordToFrame(record));
    } catch (err) {
      console.error(err);
      U.toast('Gagal menyimpan frame: ' + err.message, 'error');
    }
  }

  async function removeSaved(id) {
    const rec = st.saved.find((r) => r.id === id);
    if (!rec) return;
    if (!confirm(`Hapus frame "${rec.name}"?`)) return;
    try {
      await PB.FrameStore.remove(id);
      if (st.editingId === id) blankFrame();
      await refreshSaved();
      drawEditor();
      U.toast('Frame dihapus.');
      const a = app();
      if (a && typeof a.reloadCustomFrames === 'function') await a.reloadCustomFrames({ deletedId: id });
    } catch (err) {
      U.toast('Gagal menghapus frame: ' + err.message, 'error');
    }
  }

  async function exportSaved(id) {
    const rec = st.saved.find((r) => r.id === id);
    if (!rec) return;
    try {
      const bg = await U.blobToDataURL(rec.bgBlob);
      const payload = {
        v: 1, app: 'kita-booth', name: rec.name,
        width: rec.width || PB.Frames.STRIP_W, height: rec.height || PB.Frames.STRIP_H,
        radius: rec.radius ?? 22, slots: rec.slots, bg
      };
      const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
      U.downloadBlob(blob, `frame-${slugify(rec.name)}.pbframe`);
      U.toast('File .pbframe siap — kirim ke pasangan buat di-import.', 'info');
    } catch (err) {
      U.toast('Gagal ekspor frame: ' + err.message, 'error');
    }
  }

  async function freshId() {
    let id;
    do { id = 'custom-' + Date.now().toString(36) + '-' + U.uid(4); } while (await PB.FrameStore.get(id));
    return id;
  }

  async function handleImportFile(file) {
    if (!file) return;
    try {
      const text = await file.text();
      let data;
      try { data = JSON.parse(text); } catch (e) { throw new Error('File bukan JSON yang valid'); }
      if (!data || data.v !== 1 || typeof data.bg !== 'string' || !/^data:image\//.test(data.bg)) {
        throw new Error('Format file .pbframe tidak dikenali');
      }
      const slots = PB.Frames.normalizeSlots(data.slots);
      const bgBlob = U.dataURLToBlob(data.bg);
      if (bgBlob.size > 8 * 1024 * 1024) throw new Error('Gambar frame terlalu besar');
      const now = Date.now();
      const record = {
        id: await freshId(),
        kind: 'custom',
        name: String(data.name || 'Frame Impor').slice(0, 30),
        width: PB.Frames.STRIP_W,
        height: PB.Frames.STRIP_H,
        radius: Number.isFinite(Number(data.radius)) ? Number(data.radius) : 22,
        slots,
        bgBlob,
        mime: bgBlob.type || 'image/webp',
        createdAt: now,
        updatedAt: now
      };
      await PB.FrameStore.save(record);
      await refreshSaved();
      await loadRecord(record);
      U.toast('Frame diimpor! Klik "Simpan & Pakai" buat memakainya.', 'success', 4200);
    } catch (err) {
      console.error(err);
      U.toast('Gagal impor: ' + err.message, 'error');
    }
  }

  async function loadRecord(rec) {
    try {
      const slots = PB.Frames.normalizeSlots(rec.slots).map((s) => ({ who: s.who, pose: s.pose, x: s.x, y: s.y, w: s.w, h: s.h }));
      st.editingId = rec.id;
      st.slots = slots;
      st.bgBlob = rec.bgBlob;
      st.radius = rec.radius ?? 22;
      st.bitmap = rec.bgBlob ? await U.decodeBlob(rec.bgBlob) : null;
      st.selected = null;
      st.drag = null;
      const e = el();
      if (e.name) e.name.value = rec.name || '';
      if (st.bgBlob) {
        setFileInfo(`Gambar siap (${Math.round(st.bgBlob.size / 1024)} KB). Geser/atur ulang slot kalau perlu.`);
      } else {
        setFileInfo('Frame ini belum punya gambar background.');
      }
      drawEditor();
    } catch (err) {
      console.error(err);
      U.toast('Gagal memuat frame: ' + err.message, 'error');
    }
  }

  async function refreshSaved() {
    const list = await PB.FrameStore.getAll();
    st.saved = list;
    const wrap = el().saved;
    if (!wrap) return;
    wrap.innerHTML = '';
    if (!list.length) {
      const p = document.createElement('p');
      p.className = 'hint';
      p.textContent = 'Belum ada frame custom tersimpan.';
      wrap.appendChild(p);
      return;
    }
    const active = app() && typeof app().isSessionActive === 'function' && app().isSessionActive();

    for (const rec of list) {
      const item = document.createElement('div');
      item.className = 'saved-item';
      item.dataset.id = rec.id;

      const thumb = document.createElement('canvas');
      thumb.className = 'saved-thumb';
      thumb.width = 54;
      thumb.height = 135;

      const info = document.createElement('div');
      info.className = 'saved-info';
      const nm = document.createElement('div');
      nm.className = 'saved-name';
      nm.textContent = rec.name;
      const meta = document.createElement('div');
      meta.className = 'saved-meta';
      const poseN = Math.max(1, PB.Frames.poseCount({ slots: rec.slots || [] }) || 1);
      meta.textContent = `Frame custom · ${(rec.slots || []).length} kotak · ${poseN} pose`;
      info.append(nm, meta);

      const btns = document.createElement('div');
      btns.className = 'saved-btns';
      const defs = [];
      if (active) defs.push(['use', 'Pakai', 'btn tiny primary']);
      defs.push(['edit', 'Edit', 'btn tiny ghost']);
      defs.push(['export', 'Ekspor', 'btn tiny ghost']);
      defs.push(['del', 'Hapus', 'btn tiny danger']);
      for (const [act, label, cls] of defs) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = cls;
        b.dataset.act = act;
        b.textContent = label;
        btns.appendChild(b);
      }

      item.append(thumb, info, btns);
      wrap.appendChild(item);

      // thumbnail async
      PB.Strip.render(thumb, recordToFrame(rec), { a: [null, null, null, null], b: [null, null, null, null] }, { dateOn: false })
        .catch(() => {});
    }
  }

  async function onSavedClick(ev) {
    const btn = ev.target.closest('button[data-act]');
    if (!btn) {
      // klik nama/info = edit
      const item = ev.target.closest('.saved-item');
      if (!item) return;
      const rec = st.saved.find((r) => r.id === item.dataset.id);
      if (rec) await loadRecord(rec);
      return;
    }
    const item = btn.closest('.saved-item');
    if (!item) return;
    const id = item.dataset.id;
    const act = btn.dataset.act;
    const rec = st.saved.find((r) => r.id === id);
    if (!rec) return;
    if (act === 'edit') await loadRecord(rec);
    else if (act === 'use') {
      const a = app();
      if (a && typeof a.chooseFrame === 'function') {
        await a.chooseFrame(recordToFrame(rec), { broadcast: true });
        closeModal();
      }
    } else if (act === 'export') await exportSaved(id);
    else if (act === 'del') await removeSaved(id);
  }

  /* ---------- modal ---------- */

  function openModal() {
    const e = el();
    if (!e.modal) return;
    e.modal.classList.remove('hidden');
    document.body.classList.add('modal-open');
    refreshSaved().then(() => drawEditor());
    drawEditor();
  }

  function closeModal() {
    const e = el();
    if (!e.modal) return;
    e.modal.classList.add('hidden');
    document.body.classList.remove('modal-open');
    st.drag = null;
  }

  function init() {
    if (st.inited) return;
    const e = el();
    if (!e.modal) return;
    st.inited = true;

    $id('btn-close-editor').addEventListener('click', closeModal);
    e.modal.addEventListener('click', (ev) => { if (ev.target === e.modal) closeModal(); });
    document.addEventListener('keydown', (ev) => {
      if (e.modal.classList.contains('hidden')) return;
      if (ev.key === 'Escape') { closeModal(); return; }
      if (ev.key === 'Delete' || ev.key === 'Backspace') {
        const t = ev.target;
        if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
        ev.preventDefault();
        deleteSelectedSlot();
      }
    });

    $id('btn-upload-bg').addEventListener('click', () => e.fileBg.click());
    $id('btn-editor-template').addEventListener('click', downloadTemplate);
    $id('btn-editor-add-slot').addEventListener('click', addSlot);
    $id('btn-editor-del-slot').addEventListener('click', deleteSelectedSlot);
    $id('btn-editor-reset').addEventListener('click', () => {
      st.slots = PB.Frames.defaultSlots();
      st.selected = null;
      drawEditor();
    });
    $id('btn-editor-new').addEventListener('click', () => { blankFrame(); drawEditor(); });
    $id('btn-editor-save').addEventListener('click', saveFrame);
    $id('btn-editor-import').addEventListener('click', () => e.fileImport.click());

    e.fileBg.addEventListener('change', async () => {
      const f = e.fileBg.files && e.fileBg.files[0];
      e.fileBg.value = '';
      if (f) await handleBgFile(f);
    });
    e.fileImport.addEventListener('change', async () => {
      const f = e.fileImport.files && e.fileImport.files[0];
      e.fileImport.value = '';
      if (f) await handleImportFile(f);
    });
    e.name.addEventListener('input', () => { /* nilai dibaca saat simpan */ });

    e.saved.addEventListener('click', onSavedClick);

    e.canvas.addEventListener('pointerdown', onPointerDown);
    e.canvas.addEventListener('pointermove', onPointerMove);
    e.canvas.addEventListener('pointerup', onPointerUp);
    e.canvas.addEventListener('pointercancel', onPointerUp);
    e.canvas.addEventListener('pointerleave', (ev) => { /* drag pakai pointer capture */ });

    blankFrame();
    drawEditor();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  PB.FrameEditor = {
    open: openModal,
    close: closeModal,
    refreshSaved
  };
})();
