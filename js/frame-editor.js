/*
 * Editor Frame Custom:
 * - upload gambar background (PNG/JPG/WebP, maks 5 MB) -> WebP 1080x2700, atau pakai latar bawaan
 * - kotak foto fleksibel (1..16 kotak, maks 8 pose per sisi): tambah, hapus, geser, resize, duplikat,
 *   atur bentuk (membulat/kotak/lingkaran/hati), bingkai, bayangan, fit & filter foto
 * - stiker & teks bebas (pilih, geser, resize, putar, warna, font, hapus)
 * - gaya stempel tanggal, latar bawaan, undo/redo, layout cepat
 * - simpan ke IndexedDB, template PNG (sesuai layout), ekspor/impor .pbframe
 */
(function () {
  'use strict';

  const PB = window.PB;
  const U = PB.Util;
  const F = PB.Frames;
  const EDW = 648;
  const EDH = 1620;
  const SCALE = EDW / F.STRIP_W;
  const MAX_UPLOAD = 5 * 1024 * 1024;
  const MAX_HISTORY = 40;

  const $id = (id) => document.getElementById(id);

  const st = {
    editingId: null,
    bgBlob: null,
    bitmap: null,
    bgStyle: F.normalizeBgStyle(null),
    slots: F.defaultSlots(),
    decor: [],
    date: F.normalizeDate(null),
    radius: 22,
    selected: null,        // index slot terpilih
    selectedDecor: null,   // index stiker/teks terpilih
    drag: null,            // { kind:'slot'|'decor', type, idx, startNx, startNy, orig }
    history: [],
    redo: [],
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

  function cloneSlots(slots) { return (slots || []).map((s) => Object.assign({}, s)); }
  function cloneDecor(decor) { return (decor || []).map((d) => Object.assign({}, d)); }

  function defaultDecor() {
    return [
      { type: 'sticker', text: '💕', x: 0.5, y: 0.032, size: 62, rot: 0, color: '#ff4f86', font: 'pacifico' },
      { type: 'sticker', text: '✨', x: 0.085, y: 0.062, size: 46, rot: 0, color: '#ff4f86', font: 'pacifico' },
      { type: 'sticker', text: '✨', x: 0.915, y: 0.062, size: 46, rot: 0, color: '#ff4f86', font: 'pacifico' }
    ];
  }

  function blankFrame() {
    st.editingId = null;
    st.bgBlob = null;
    st.bitmap = null;
    st.bgStyle = F.normalizeBgStyle(null);
    st.slots = F.defaultSlots();
    st.decor = [];
    st.date = F.normalizeDate(null);
    st.radius = 22;
    st.selected = null;
    st.selectedDecor = null;
    st.drag = null;
    st.history = [];
    const e = el();
    if (e.name) e.name.value = '';
    if (e.fileInfo) e.fileInfo.textContent = 'Belum ada gambar — upload, atau pakai latar bawaan di panel kanan.';
    syncSideControls();
  }

  function setFileInfo(text) {
    const e = el();
    if (e.fileInfo) e.fileInfo.textContent = text;
  }

  /* ---------- riwayat undo/redo ---------- */

  function snapshot() {
    return JSON.stringify({
      slots: st.slots, decor: st.decor, bgStyle: st.bgStyle, radius: st.radius, date: st.date,
      selected: st.selected, selectedDecor: st.selectedDecor
    });
  }

  function pushHistory() {
    const snap = snapshot();
    if (st.history[st.history.length - 1] === snap) return;
    st.history.push(snap);
    if (st.history.length > MAX_HISTORY) st.history.shift();
    updateEditorMeta();
  }

  function applySnapshot(snap) {
    try {
      const o = JSON.parse(snap);
      st.slots = o.slots || [];
      st.decor = o.decor || [];
      st.bgStyle = F.normalizeBgStyle(o.bgStyle);
      st.date = F.normalizeDate(o.date);
      st.radius = o.radius ?? 22;
      st.selected = o.selected != null && st.slots[o.selected] ? o.selected : null;
      st.selectedDecor = o.selectedDecor != null && st.decor[o.selectedDecor] ? o.selectedDecor : null;
      st.drag = null;
      syncSideControls();
      drawEditor();
    } catch (e) { /* diam */ }
  }

  // Ctrl+Z saat ngetik di input teks = undo ketikan biasa (bukan undo kanvas)
  function typingTarget(ev) {
    const t = ev.target;
    if (!t || t.id === 'editor-canvas') return false;
    if (t.tagName === 'TEXTAREA' || t.isContentEditable) return true;
    if (t.tagName === 'INPUT') return !['range', 'checkbox', 'color', 'button', 'radio'].includes(t.type);
    return false;
  }

  function undo() {
    if (!st.history.length) { U.toast('Nggak ada yang bisa di-undo.', 'info', 1800); return; }
    const cur = snapshot();
    const prev = st.history.pop();
    st.redo = st.redo || [];
    st.redo.push(cur);
    applySnapshot(prev);
  }

  function redo() {
    if (!st.redo || !st.redo.length) return;
    const next = st.redo.pop();
    st.history.push(snapshot());
    applySnapshot(next);
  }

  /* ---------- kontrol panel kanan ---------- */

  function setVal(id, val) {
    const node = $id(id);
    if (!node) return;
    if (node.type === 'checkbox') node.checked = !!val;
    else node.value = val == null ? '' : val;
  }

  function selectedSlot() {
    return st.selected != null && st.slots[st.selected] ? st.slots[st.selected] : null;
  }

  function syncSideControls() {
    const slot = selectedSlot();
    setVal('slot-shape', slot ? (slot.shape || 'round') : 'round');
    setVal('slot-fit', slot ? (slot.fit || 'cover') : 'cover');
    setVal('slot-filter', slot ? (slot.filter || 'none') : 'none');
    setVal('slot-border-width', slot ? (slot.borderWidth || 0) : 0);
    setVal('slot-border-color', slot ? (slot.borderColor || '#ffffff') : '#ffffff');
    setVal('slot-shadow', slot ? !!slot.shadow : false);
    const note = $id('slot-style-note');
    if (note) note.textContent = slot ? `Mengatur kotak ${F.labelForSlot(slot)}` : 'Pilih satu kotak di kanvas buat atur gaya kotaknya.';
    const box = $id('slot-style-controls');
    if (box) box.classList.toggle('is-disabled', !slot);

    const rng = $id('slot-radius');
    if (rng) rng.value = st.radius;
    const rval = $id('slot-radius-val');
    if (rval) rval.textContent = st.radius + ' px';

    setVal('date-font', st.date.font);
    setVal('date-size', st.date.size);
    const dsv = $id('date-size-val');
    if (dsv) dsv.textContent = st.date.size + ' px';
    setVal('date-color', st.date.color);

    const hasBg = !!st.bgBlob;
    const bgNote = $id('bg-source-note');
    if (bgNote) bgNote.textContent = hasBg ? 'Latar pakai gambar yang kamu upload.' : 'Latar pakai gaya bawaan di bawah (belum upload gambar).';
    const removeBg = $id('btn-editor-remove-bg');
    if (removeBg) removeBg.disabled = !hasBg;
    const palWrap = $id('bg-palette');
    if (palWrap) palWrap.querySelectorAll('.swatch').forEach((x) => x.classList.toggle('selected', x.dataset.palette === st.bgStyle.palette));
    setVal('bg-pattern', st.bgStyle.pattern);

    const d = st.selectedDecor != null ? st.decor[st.selectedDecor] : null;
    setVal('decor-text', d ? d.text : '');
    setVal('decor-size', d ? d.size : 96);
    setVal('decor-size-val', (d ? d.size : 96) + ' px');
    setVal('decor-rot', d ? d.rot : 0);
    setVal('decor-rot-val', (d ? d.rot : 0) + '°');
    setVal('decor-color', d ? (d.color || '#ff4f86') : '#ff4f86');
    setVal('decor-font', d ? (d.font || 'pacifico') : 'pacifico');
    const delDecor = $id('btn-editor-del-decor');
    if (delDecor) delDecor.disabled = !d;
    const decorBox = $id('decor-controls');
    if (decorBox) decorBox.classList.toggle('is-disabled', !d);
    const decorNote = $id('decor-note');
    if (decorNote) decorNote.textContent = d ? `Terpilih: ${d.type === 'sticker' ? 'stiker ' + d.text : 'teks "' + d.text + '"'}` : 'Pilih stiker/teks di kanvas atau tambah baru.';
  }

  function buildSideControls() {
    const pal = $id('bg-palette');
    if (pal) {
      pal.innerHTML = '';
      for (const p of F.BG_PALETTES) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'swatch' + (st.bgStyle.palette === p.id ? ' selected' : '');
        b.dataset.palette = p.id;
        b.title = p.label;
        b.style.background = `linear-gradient(135deg, ${p.from}, ${p.to})`;
        b.innerHTML = '<span></span>';
        b.firstChild.style.background = p.accent;
        pal.appendChild(b);
      }
    }
    const pat = $id('bg-pattern');
    if (pat) {
      pat.innerHTML = '';
      for (const p of F.BG_PATTERNS) {
        const o = document.createElement('option');
        o.value = p.id;
        o.textContent = p.label;
        pat.appendChild(o);
      }
    }
    const font = $id('decor-font');
    if (font) {
      font.innerHTML = '';
      for (const f of F.DECOR_FONTS) {
        const o = document.createElement('option');
        o.value = f.id;
        o.textContent = f.label;
        font.appendChild(o);
      }
    }
    const dateFont = $id('date-font');
    if (dateFont) {
      dateFont.innerHTML = '';
      for (const f of F.DECOR_FONTS) {
        const o = document.createElement('option');
        o.value = f.id;
        o.textContent = f.label;
        dateFont.appendChild(o);
      }
    }
    const shape = $id('slot-shape');
    if (shape) {
      const labels = { round: 'Sudut Membulat', rect: 'Kotak Tegas', circle: 'Lingkaran / Oval', heart: 'Hati' };
      shape.innerHTML = '';
      for (const s of F.SLOT_SHAPES) {
        const o = document.createElement('option');
        o.value = s;
        o.textContent = labels[s] || s;
        shape.appendChild(o);
      }
    }
    const fit = $id('slot-fit');
    if (fit) {
      fit.innerHTML = '<option value="cover">Cover (penuhi kotak)</option><option value="contain">Contain (foto utuh)</option>';
    }
    const filter = $id('slot-filter');
    if (filter) {
      filter.innerHTML = '';
      for (const f of F.PHOTO_FILTERS) {
        const o = document.createElement('option');
        o.value = f.id;
        o.textContent = f.label;
        filter.appendChild(o);
      }
    }
    const stickers = $id('decor-stickers');
    if (stickers) {
      stickers.innerHTML = '';
      for (const s of F.DECOR_STICKERS) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'sticker-btn';
        b.dataset.sticker = s;
        b.textContent = s;
        b.title = 'Tambah ' + s;
        stickers.appendChild(b);
      }
    }
  }

  /* ---------- gambar editor ---------- */

  function drawCover(ctx, img, W, H) {
    const iw = img.width || img.naturalWidth;
    const ih = img.height || img.naturalHeight;
    const sr = W / H, ir = iw / ih;
    let sx, sy, sw, sh;
    if (ir > sr) { sh = ih; sw = sh * sr; sx = (iw - sw) / 2; sy = 0; }
    else { sw = iw; sh = sw / sr; sx = 0; sy = (ih - sh) / 2; }
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, W, H);
  }

  function clipShape(ctx, shape, x, y, w, h, r) {
    if (shape === 'circle') {
      ctx.beginPath();
      ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      ctx.closePath();
    } else if (shape === 'heart') {
      const size = Math.max(4, Math.min(w / 1.18, h / 0.89));
      ctx.save();
      ctx.translate(x + w / 2, y + h / 2);
      U.heartPath(ctx, 0, 0, size);
      ctx.restore();
    } else if (shape === 'rect') {
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.closePath();
    } else {
      U.roundRect(ctx, x, y, w, h, r);
    }
  }

  function decorSizeU(d) {
    // ukuran font di kanvas editor (px). Stiker & teks diskalakan sama seperti di strip.
    return (d.size || 96) * SCALE;
  }

  function drawDecorItem(ctx, d, selected) {
    const size = decorSizeU(d);
    const cx = d.x * EDW, cy = d.y * EDH;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(((d.rot || 0) * Math.PI) / 180);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (d.type === 'sticker') {
      ctx.font = `${Math.max(4, size)}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
      ctx.fillText(d.text, 0, 0);
    } else {
      ctx.font = F.fontCss(d.font, size);
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(2, size * 0.09);
      ctx.strokeStyle = 'rgba(255,255,255,0.94)';
      ctx.strokeText(d.text, 0, 0);
      ctx.fillStyle = d.color || '#ff4f86';
      ctx.fillText(d.text, 0, 0);
    }
    ctx.restore();
    if (selected) {
      const m = decorMetrics(d);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(((d.rot || 0) * Math.PI) / 180);
      ctx.setLineDash([7, 5]);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#4a6cff';
      U.roundRect(ctx, -m.w / 2, -m.h / 2, m.w, m.h, 10);
      ctx.stroke();
      ctx.setLineDash([]);
      // pegangan putar di atas
      ctx.beginPath();
      ctx.moveTo(0, -m.h / 2);
      ctx.lineTo(0, -m.h / 2 - 26);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, -m.h / 2 - 30, 8, 0, Math.PI * 2);
      ctx.fillStyle = '#4a6cff';
      ctx.fill();
      ctx.restore();
    }
  }

  // ukuran kotak pembatas stiker/teks di kanvas editor (satuan koordinat kanvas EDW x EDH)
  function decorMetrics(d) {
    const size = decorSizeU(d);
    const canvas = el().canvas;
    const ctx = canvas.getContext('2d');
    ctx.save();
    if (d.type === 'sticker') {
      ctx.font = `${Math.max(4, size)}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
    } else {
      ctx.font = F.fontCss(d.font, size);
    }
    const tw = Math.max(10, ctx.measureText(d.text).width);
    ctx.restore();
    return { w: Math.max(size, tw) + 14, h: size * 1.18 + 10 };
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
      PB.Strip.drawGeneratedBg(ctx, W, H, st.bgStyle);
    }

    const radius = st.radius * SCALE;
    for (const slot of st.slots) {
      const x = slot.x * W, y = slot.y * H, w = slot.w * W, h = slot.h * H;
      const shape = slot.shape || 'round';
      const bw = (slot.borderWidth || 0) * SCALE;
      ctx.save();
      clipShape(ctx, shape, x, y, w, h, radius);
      ctx.fillStyle = 'rgba(255,255,255,0.34)';
      ctx.fill();
      ctx.restore();
      if (bw > 0) {
        ctx.save();
        clipShape(ctx, shape, x + bw / 2, y + bw / 2, w - bw, h - bw, Math.max(0, radius - bw / 2));
        ctx.lineWidth = Math.max(1.5, bw);
        ctx.strokeStyle = slot.borderColor || '#ffffff';
        ctx.stroke();
        ctx.restore();
      }
    }

    for (let i = 0; i < st.decor.length; i++) {
      drawDecorItem(ctx, st.decor[i], i === st.selectedDecor);
    }

    // label & outline kotak digambar di atas stiker biar tetap kebaca
    const order = [];
    st.slots.forEach((_, i) => { if (i !== st.selected) order.push(i); });
    if (st.selected != null && st.slots[st.selected]) order.push(st.selected);
    for (const i of order) {
      const slot = st.slots[i];
      if (!slot) continue;
      const x = slot.x * W, y = slot.y * H, w = slot.w * W, h = slot.h * H;
      const sel = st.selected === i;
      const shape = slot.shape || 'round';
      ctx.save();
      clipShape(ctx, shape, x, y, w, h, radius);
      ctx.setLineDash(sel ? [] : [9, 6]);
      ctx.lineWidth = sel ? 5 : 3;
      ctx.strokeStyle = sel ? '#ff2e7a' : '#e85d8a';
      ctx.stroke();
      ctx.setLineDash([]);

      const label = F.labelForSlot(slot);
      ctx.font = '700 26px Quicksand, sans-serif';
      const tw = ctx.measureText(label).width;
      const pillW = tw + 24, pillH = 36, px = x + 10, py = y + 10;
      U.roundRect(ctx, px, py, pillW, pillH, 18);
      ctx.fillStyle = sel ? '#ff2e7a' : 'rgba(255,255,255,0.94)';
      ctx.fill();
      ctx.fillStyle = sel ? '#ffffff' : '#b4456d';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, px + pillW / 2, py + pillH / 2 + 1);

      if (sel) {
        // handle resize pojok kanan-bawah
        ctx.beginPath();
        ctx.arc(x + w, y + h, 13, 0, Math.PI * 2);
        ctx.fillStyle = '#ff2e7a';
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
      }
      ctx.restore();
    }

    // pratinjau stempel tanggal (kalau toggle tanggal aktif)
    if (!el().modal || $id('toggle-date') === null || $id('toggle-date').checked) {
      const ds = F.dateStyleFrom(st.date);
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `${ds.style || ''} ${ds.weight || '600'} ${Math.max(6, (ds.size || 34) * SCALE)}px ${ds.family || 'Quicksand, sans-serif'}`.trim();
      ctx.fillStyle = ds.color || '#6b5560';
      ctx.fillText(U.todayStamp(), W / 2, (2666 / 2700) * H);
      ctx.restore();
    }

    updateEditorMeta();
  }

  function updateEditorMeta() {
    const info = $id('editor-slot-info');
    const delBtn = $id('btn-editor-del-slot');
    const addBtn = $id('btn-editor-add-slot');
    const dupBtn = $id('btn-editor-dup-slot');
    const slots = st.slots || [];
    const countA = slots.filter((s) => s.who === 'a').length;
    const countB = slots.filter((s) => s.who === 'b').length;
    const poses = F.poseCount({ slots });
    const sel = selectedSlot() ? ` · dipilih ${F.labelForSlot(selectedSlot())}` : '';
    const decSel = st.selectedDecor != null && st.decor[st.selectedDecor]
      ? ` · ${st.decor[st.selectedDecor].type === 'sticker' ? 'stiker ' : 'teks '}terpilih`
      : '';
    if (info) info.textContent = `${slots.length} kotak foto · ${poses} pose (A: ${countA} · B: ${countB}) · ${st.decor.length} hiasan${sel}${decSel}`;
    if (delBtn) delBtn.disabled = !selectedSlot() || slots.length <= 1;
    if (dupBtn) dupBtn.disabled = !selectedSlot() || slots.length >= F.MAX_SLOTS;
    if (addBtn) addBtn.disabled = slots.length >= F.MAX_SLOTS;
    const undoBtn = $id('btn-editor-undo');
    const redoBtn = $id('btn-editor-redo');
    if (undoBtn) undoBtn.disabled = !st.history.length;
    if (redoBtn) redoBtn.disabled = !(st.redo && st.redo.length);
  }

  /* ---------- tambah / hapus / duplikat kotak foto ---------- */

  function rectFree(x, y, w, h, slots) {
    return !slots.some((s) => x < s.x + s.w && x + w > s.x && y < s.y + s.h && y + h > s.y);
  }

  function findSpot(slots, w, h) {
    const xs = [F.COL_X[0] / F.STRIP_W, F.COL_X[1] / F.STRIP_W, 0.04, 0.36, 0.63];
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
    if (st.slots.length >= F.MAX_SLOTS) {
      U.toast(`Maksimal ${F.MAX_SLOTS} kotak foto.`, 'info', 2600);
      return;
    }
    pushHistory();
    const countA = st.slots.filter((s) => s.who === 'a').length;
    const countB = st.slots.filter((s) => s.who === 'b').length;
    let who = selectedSlot() ? selectedSlot().who : (countA <= countB ? 'a' : 'b');
    let countWho = who === 'a' ? countA : countB;
    if (countWho >= F.MAX_POSES) {
      const other = who === 'a' ? 'b' : 'a';
      const otherCount = other === 'a' ? countA : countB;
      if (otherCount >= F.MAX_POSES) {
        U.toast(`Maksimal ${F.MAX_POSES} pose per sisi.`, 'info', 2800);
        return;
      }
      U.toast(`Sisi ${who.toUpperCase()} sudah ${F.MAX_POSES} pose — kotak baru ditaruh di sisi ${other.toUpperCase()}.`, 'info', 3200);
      who = other;
      countWho = otherCount;
    }
    const w = F.SLOT_W / F.STRIP_W;
    const h = F.SLOT_H / F.STRIP_H;
    const spot = findSpot(st.slots, w, h);
    st.slots.push({
      who, pose: countWho, x: spot.x, y: spot.y, w, h,
      shape: 'round', fit: 'cover', filter: 'none', borderWidth: 0, borderColor: '#ffffff', shadow: false
    });
    st.slots = F.compactPoses(st.slots);
    st.selected = st.slots.length - 1;
    st.selectedDecor = null;
    st.drag = null;
    syncSideControls();
    drawEditor();
  }

  function deleteSelectedSlot() {
    if (!selectedSlot()) {
      U.toast('Klik dulu kotak foto yang mau dihapus.', 'info', 2400);
      return;
    }
    if (st.slots.length <= 1) {
      U.toast('Minimal harus ada 1 kotak foto di frame.', 'info', 2600);
      return;
    }
    pushHistory();
    st.slots.splice(st.selected, 1);
    st.slots = F.compactPoses(st.slots);
    st.selected = null;
    st.drag = null;
    syncSideControls();
    drawEditor();
  }

  function duplicateSelectedSlot() {
    const src = selectedSlot();
    if (!src) { U.toast('Pilih kotak yang mau diduplikat dulu.', 'info', 2200); return; }
    if (st.slots.length >= F.MAX_SLOTS) { U.toast(`Maksimal ${F.MAX_SLOTS} kotak foto.`, 'info', 2600); return; }
    const countA = st.slots.filter((s) => s.who === 'a').length;
    const countB = st.slots.filter((s) => s.who === 'b').length;
    let who = src.who;
    let countWho = who === 'a' ? countA : countB;
    if (countWho >= F.MAX_POSES) {
      const other = who === 'a' ? 'b' : 'a';
      const otherCount = other === 'a' ? countA : countB;
      if (otherCount >= F.MAX_POSES) { U.toast(`Maksimal ${F.MAX_POSES} pose per sisi.`, 'info', 2800); return; }
      who = other;
      countWho = otherCount;
    }
    pushHistory();
    const spot = findSpot(st.slots, src.w, src.h);
    const copy = Object.assign({}, src, { who, pose: countWho, x: spot.x, y: spot.y });
    st.slots.push(copy);
    st.slots = F.compactPoses(st.slots);
    st.selected = st.slots.length - 1;
    st.selectedDecor = null;
    syncSideControls();
    drawEditor();
  }

  function applyLayoutPreset(n) {
    n = Math.max(1, Math.min(F.MAX_POSES, parseInt(n, 10) || 4));
    pushHistory();
    const prev = new Map();
    for (const s of st.slots) prev.set(s.who + ':' + s.pose, s);
    st.slots = F.layoutPreset(n).map((s) => {
      const old = prev.get(s.who + ':' + s.pose);
      return Object.assign({
        shape: 'round', fit: 'cover', filter: 'none', borderWidth: 0, borderColor: '#ffffff', shadow: false
      }, old ? { shape: old.shape, fit: old.fit, filter: old.filter, borderWidth: old.borderWidth, borderColor: old.borderColor, shadow: old.shadow } : {}, s);
    });
    st.selected = null;
    st.selectedDecor = null;
    syncSideControls();
    drawEditor();
    U.toast(`Layout ${n} pose (${n * 2} kotak) siap — masih bisa digeser/diatur sesuka hati.`, 'info', 2600);
  }

  /* ---------- stiker & teks ---------- */

  function addDecor(item) {
    if (st.decor.length >= F.MAX_DECOR) {
      U.toast(`Maksimal ${F.MAX_DECOR} stiker/teks.`, 'info', 2400);
      return;
    }
    pushHistory();
    st.decor.push(Object.assign({
      type: 'text', text: 'Teks', x: 0.5, y: 0.5, size: 96, rot: 0, color: '#ff4f86', font: 'pacifico'
    }, item));
    st.selectedDecor = st.decor.length - 1;
    st.selected = null;
    syncSideControls();
    drawEditor();
  }

  function addSticker(emoji) {
    const n = st.decor.length;
    addDecor({
      type: 'sticker', text: emoji,
      x: 0.2 + ((n * 0.17) % 0.6), y: 0.12 + ((n * 0.11) % 0.5),
      size: 96, rot: 0
    });
  }

  function addText() {
    addDecor({
      type: 'text', text: 'Tulis sesuatu 💕', x: 0.5, y: 0.09, size: 78, rot: 0, color: '#ff4f86', font: 'pacifico'
    });
  }

  function deleteSelectedDecor() {
    if (st.selectedDecor == null || !st.decor[st.selectedDecor]) return;
    pushHistory();
    st.decor.splice(st.selectedDecor, 1);
    st.selectedDecor = null;
    st.drag = null;
    syncSideControls();
    drawEditor();
  }

  function duplicateSelectedDecor() {
    const d = st.selectedDecor != null ? st.decor[st.selectedDecor] : null;
    if (!d) return;
    if (st.decor.length >= F.MAX_DECOR) { U.toast(`Maksimal ${F.MAX_DECOR} stiker/teks.`, 'info', 2400); return; }
    pushHistory();
    st.decor.push(Object.assign({}, d, {
      x: U.clamp(d.x + 0.06, 0, 1), y: U.clamp(d.y + 0.05, 0, 1), rot: (d.rot || 0) + 8
    }));
    st.selectedDecor = st.decor.length - 1;
    syncSideControls();
    drawEditor();
  }

  /* ---------- hit testing, drag, resize, putar ---------- */

  function canvasPos(ev) {
    const rect = el().canvas.getBoundingClientRect();
    const nx = (ev.clientX - rect.left) / rect.width;
    const ny = (ev.clientY - rect.top) / rect.height;
    return { nx, ny, x: nx * EDW, y: ny * EDH };
  }

  function hitTestDecor(px, py) {
    if (st.selectedDecor != null) {
      const d = st.decor[st.selectedDecor];
      if (d) {
        const m = decorMetrics(d);
        const cx = d.x * EDW, cy = d.y * EDH;
        const rad = (-(d.rot || 0) * Math.PI) / 180;
        const dx = px - cx, dy = py - cy;
        const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
        const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
        const hx = lx, hy = ly + m.h / 2 + 30;
        if (Math.hypot(hx, hy) <= 24) return { type: 'rotate', idx: st.selectedDecor };
        if (Math.abs(lx) <= m.w / 2 + 4 && Math.abs(ly) <= m.h / 2 + 4) return { type: 'move', idx: st.selectedDecor };
      }
    }
    for (let i = st.decor.length - 1; i >= 0; i--) {
      const d = st.decor[i];
      const m = decorMetrics(d);
      const cx = d.x * EDW, cy = d.y * EDH;
      const rad = (-(d.rot || 0) * Math.PI) / 180;
      const dx = px - cx, dy = py - cy;
      const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
      const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
      if (Math.abs(lx) <= m.w / 2 + 4 && Math.abs(ly) <= m.h / 2 + 4) return { type: 'move', idx: i };
    }
    return null;
  }

  function hitTestSlot(px, py) {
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

    // stiker/teks yang lagi dipilih diprioritaskan (pegangan putar & kotaknya)
    const dHit = hitTestDecor(p.x, p.y);
    if (dHit) {
      ev.preventDefault();
      try { canvas.setPointerCapture(ev.pointerId); } catch (e) { /* diam */ }
      pushHistory();
      st.selectedDecor = dHit.idx;
      st.selected = null;
      const d = st.decor[dHit.idx];
      st.drag = {
        kind: 'decor', type: dHit.type, idx: dHit.idx,
        startNx: p.nx, startNy: p.ny,
        orig: { x: d.x, y: d.y, size: d.size, rot: d.rot || 0 },
        startAngle: Math.atan2(p.y - d.y * EDH, p.x - d.x * EDW)
      };
      syncSideControls();
      drawEditor();
      return;
    }

    const sHit = hitTestSlot(p.x, p.y);
    if (!sHit) {
      st.selected = null;
      st.selectedDecor = null;
      syncSideControls();
      drawEditor();
      return;
    }
    ev.preventDefault();
    try { canvas.setPointerCapture(ev.pointerId); } catch (e) { /* diam */ }
    pushHistory();
    st.selected = sHit.idx;
    st.selectedDecor = null;
    const s = st.slots[sHit.idx];
    st.drag = {
      kind: 'slot', type: sHit.type, idx: sHit.idx,
      startNx: p.nx, startNy: p.ny,
      orig: { x: s.x, y: s.y, w: s.w, h: s.h }
    };
    syncSideControls();
    drawEditor();
  }

  function onPointerMove(ev) {
    if (!st.drag) return;
    ev.preventDefault();
    const p = canvasPos(ev);
    const dx = p.nx - st.drag.startNx;
    const dy = p.ny - st.drag.startNy;
    const o = st.drag.orig;

    if (st.drag.kind === 'decor') {
      const d = st.decor[st.drag.idx];
      if (!d) return;
      if (st.drag.type === 'rotate') {
        const ang = Math.atan2(p.y - d.y * EDH, p.x - d.x * EDW);
        let deg = o.rot + ((ang - st.drag.startAngle) * 180) / Math.PI;
        while (deg > 180) deg -= 360;
        while (deg < -180) deg += 360;
        if (ev.shiftKey) deg = Math.round(deg / 15) * 15;
        d.rot = Math.round(deg);
      } else {
        d.x = U.clamp(o.x + dx, 0, 1);
        d.y = U.clamp(o.y + dy, 0, 1);
      }
      drawEditor();
      return;
    }

    const s = st.slots[st.drag.idx];
    if (!s) return;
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
    const wasSlot = st.drag.kind === 'slot';
    st.drag = null;
    try { el().canvas.releasePointerCapture(ev.pointerId); } catch (e) { /* diam */ }
    if (wasSlot) updateEditorMeta();
  }

  function nudgeSelected(dx, dy) {
    if (st.selected != null && st.slots[st.selected]) {
      const s = st.slots[st.selected];
      pushHistory();
      s.x = U.clamp(s.x + dx, 0, 1 - s.w);
      s.y = U.clamp(s.y + dy, 0, 1 - s.h);
      drawEditor();
    } else if (st.selectedDecor != null && st.decor[st.selectedDecor]) {
      const d = st.decor[st.selectedDecor];
      pushHistory();
      d.x = U.clamp(d.x + dx, 0, 1);
      d.y = U.clamp(d.y + dy, 0, 1);
      drawEditor();
    }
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
      canvas.width = F.STRIP_W;
      canvas.height = F.STRIP_H;
      const ctx = canvas.getContext('2d');
      drawCover(ctx, img, canvas.width, canvas.height);
      let blob = await U.canvasToBlob(canvas, 'image/webp', 0.86);
      if (!blob || blob.type !== 'image/webp') {
        // browser nggak dukung encode WebP -> pakai PNG
        blob = await U.canvasToBlob(canvas, 'image/png');
      }
      pushHistory();
      st.bgBlob = blob;
      st.bitmap = await U.decodeBlob(blob);
      const kb = Math.round(blob.size / 1024);
      setFileInfo(`Gambar siap (${file.name}, ${Math.round(file.size / 1024)} KB → dikompres ${kb} KB).`);
      syncSideControls();
      drawEditor();
    } catch (err) {
      console.error(err);
      setFileInfo('Gagal memproses gambar. Coba file lain.');
      U.toast('Gagal memproses gambar: ' + err.message, 'error');
    }
  }

  function removeBgImage() {
    if (!st.bgBlob) return;
    pushHistory();
    st.bgBlob = null;
    st.bitmap = null;
    setFileInfo('Gambar dihapus — latar pakai gaya bawaan.');
    syncSideControls();
    drawEditor();
  }

  /* ---------- template PNG ---------- */

  async function downloadTemplate() {
    await U.ensureFonts();
    const W = F.STRIP_W, H = F.STRIP_H;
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

    // pakai layout frame yang lagi diedit biar template ikut jumlah pose-nya
    const slots = st.slots.length ? st.slots : F.defaultSlots();
    for (const slot of slots) {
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
      ctx.fillText(F.labelForSlot(slot), x + w / 2, y + h / 2 - 6);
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
    U.toast('Template PNG terunduh (sesuai kotak di editor). Desain di Canva/Figma, ekspor PNG, lalu upload lagi di sini.', 'info', 4500);
  }

  /* ---------- simpan / hapus / ekspor / impor ---------- */

  function slugify(name) {
    return String(name || 'frame').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'frame';
  }

  function recordToFrame(rec) {
    return Object.assign({}, rec, { kind: 'custom' });
  }

  function buildRecordFields() {
    return {
      slots: F.normalizeSlots(st.slots),
      bgStyle: F.normalizeBgStyle(st.bgStyle),
      decor: F.normalizeDecor(st.decor),
      date: F.normalizeDate(st.date),
      dateStyle: F.dateStyleFrom(st.date),
      radius: F.normalizePhotoStyle({ radius: st.radius }).radius
    };
  }

  async function saveFrame() {
    if (!st.bgBlob && !st.bgStyle) {
      U.toast('Upload gambar frame dulu ya (langkah 1).', 'error');
      return;
    }
    let fields;
    try {
      fields = buildRecordFields();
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
    const record = F.normalizeCustomFrame(Object.assign({
      id: st.editingId || ('custom-' + now.toString(36) + '-' + U.uid(4)),
      name,
      width: F.STRIP_W,
      height: F.STRIP_H,
      bgBlob: st.bgBlob,
      mime: st.bgBlob ? (st.bgBlob.type || 'image/webp') : '',
      createdAt,
      updatedAt: now
    }, fields));
    try {
      await PB.FrameStore.save(record);
      st.editingId = record.id;
      await refreshSaved();
      closeModal();
      U.toast(`Frame "${record.name}" tersimpan ✨ (${record.slots.length} kotak · ${F.poseCount(record)} pose · ${record.decor.length} stiker/teks)`, 'success');
      const a = app();
      if (a && typeof a.onFrameSaved === 'function') await a.onFrameSaved(record);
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
      if (st.editingId === id) { blankFrame(); drawEditor(); }
      await refreshSaved();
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
      const payload = {
        v: 1, app: 'kita-booth', name: rec.name,
        width: rec.width || F.STRIP_W, height: rec.height || F.STRIP_H,
        radius: rec.radius ?? 22, slots: rec.slots,
        bgStyle: rec.bgStyle || null,
        decor: rec.decor || [],
        date: rec.date || null,
        bg: rec.bgBlob ? await U.blobToDataURL(rec.bgBlob) : null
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
      if (!data || data.v !== 1 || (data.bg != null && (typeof data.bg !== 'string' || !/^data:image\//.test(data.bg)))) {
        throw new Error('Format file .pbframe tidak dikenali');
      }
      const slots = F.normalizeSlots(data.slots);
      const bgBlob = data.bg ? U.dataURLToBlob(data.bg) : null;
      if (bgBlob && bgBlob.size > 8 * 1024 * 1024) throw new Error('Gambar frame terlalu besar');
      const now = Date.now();
      const record = F.normalizeCustomFrame({
        id: await freshId(),
        name: String(data.name || 'Frame Impor').slice(0, 30),
        width: F.STRIP_W,
        height: F.STRIP_H,
        radius: Number.isFinite(Number(data.radius)) ? Number(data.radius) : 22,
        slots,
        bgStyle: data.bgStyle,
        decor: data.decor,
        date: data.date,
        bgBlob,
        mime: bgBlob ? (bgBlob.type || 'image/webp') : '',
        createdAt: now,
        updatedAt: now
      });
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
      const norm = F.normalizeCustomFrame(rec);
      st.editingId = norm.id;
      st.slots = norm.slots.map((s) => Object.assign({}, s));
      st.decor = cloneDecor(norm.decor);
      st.bgStyle = Object.assign({}, norm.bgStyle);
      st.date = Object.assign({}, norm.date);
      st.radius = norm.radius;
      st.bgBlob = norm.bgBlob || null;
      st.bitmap = st.bgBlob ? await U.decodeBlob(st.bgBlob) : null;
      st.selected = null;
      st.selectedDecor = null;
      st.drag = null;
      st.history = [];
      st.redo = [];
      const e = el();
      if (e.name) e.name.value = norm.name || '';
      if (st.bgBlob) {
        setFileInfo(`Gambar siap (${Math.round(st.bgBlob.size / 1024)} KB). Geser/atur ulang slot & stiker kalau perlu.`);
      } else {
        setFileInfo('Frame ini pakai latar bawaan (tanpa gambar upload).');
      }
      syncSideControls();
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
      let frame;
      try { frame = F.normalizeCustomFrame(rec); } catch (e) { frame = Object.assign({}, rec, { slots: F.defaultSlots(), decor: [], bgStyle: F.normalizeBgStyle(null) }); }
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
      const poseN = Math.max(1, F.poseCount({ slots: frame.slots }) || 1);
      meta.textContent = `Custom · ${frame.slots.length} kotak · ${poseN} pose${frame.decor.length ? ' · ' + frame.decor.length + ' hiasan' : ''}`;
      info.append(nm, meta);

      const btns = document.createElement('div');
      btns.className = 'saved-btns';
      const defs = [];
      if (active) defs.push(['use', 'Pakai', 'btn tiny primary']);
      defs.push(['edit', 'Edit', 'btn tiny ghost']);
      defs.push(['dup', 'Duplikat', 'btn tiny ghost']);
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
      PB.Strip.render(thumb, recordToFrame(frame), { a: [], b: [] }, { dateOn: false }).catch(() => {});
    }
  }

  async function duplicateSaved(rec) {
    try {
      const frame = F.normalizeCustomFrame(rec);
      const now = Date.now();
      const record = F.normalizeCustomFrame(Object.assign({}, frame, {
        id: await freshId(),
        name: (String(frame.name || 'Frame') + ' (copy)').slice(0, 30),
        bgBlob: frame.bgBlob || null,
        mime: frame.bgBlob ? (frame.bgBlob.type || 'image/webp') : '',
        createdAt: now,
        updatedAt: now
      }));
      await PB.FrameStore.save(record);
      await refreshSaved();
      U.toast(`Frame "${record.name}" dibuat sebagai salinan.`, 'success', 2400);
    } catch (err) {
      U.toast('Gagal menduplikat frame: ' + err.message, 'error');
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
    else if (act === 'dup') await duplicateSaved(rec);
    else if (act === 'use') {
      const a = app();
      if (a && typeof a.chooseFrame === 'function') {
        await a.chooseFrame(recordToFrame(F.normalizeCustomFrame(rec)), { broadcast: true });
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

  function onSlotStyleChange() {
    const slot = selectedSlot();
    if (!slot) { syncSideControls(); return; }
    pushHistory();
    slot.shape = $id('slot-shape').value;
    slot.fit = $id('slot-fit').value;
    slot.filter = $id('slot-filter').value;
    slot.borderWidth = U.clamp(Number($id('slot-border-width').value) || 0, 0, 40);
    slot.borderColor = $id('slot-border-color').value || '#ffffff';
    slot.shadow = !!$id('slot-shadow').checked;
    drawEditor();
  }

  function onDecorChange(key, value, { rerenderSide = false } = {}) {
    const d = st.selectedDecor != null ? st.decor[st.selectedDecor] : null;
    if (!d) { syncSideControls(); return; }
    if (d[key] === value) return;
    pushHistory();
    d[key] = value;
    drawEditor();
    if (rerenderSide) syncSideControls();
  }

  function init() {
    if (st.inited) return;
    const e = el();
    if (!e.modal) return;
    st.inited = true;

    buildSideControls();
    syncSideControls();

    $id('btn-close-editor').addEventListener('click', closeModal);
    e.modal.addEventListener('click', (ev) => { if (ev.target === e.modal) closeModal(); });

    document.addEventListener('keydown', (ev) => {
      if (e.modal.classList.contains('hidden')) return;
      const t = ev.target;
      const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
      if (ev.key === 'Escape') { closeModal(); return; }
      if (typing) return;
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z' && !typingTarget(ev)) {
        ev.preventDefault();
        if (ev.shiftKey) redo(); else undo();
        return;
      }
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'y') { ev.preventDefault(); redo(); return; }
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'd') {
        ev.preventDefault();
        if (st.selectedDecor != null) duplicateSelectedDecor(); else duplicateSelectedSlot();
        return;
      }
      if (ev.key === 'Delete' || ev.key === 'Backspace') {
        ev.preventDefault();
        if (st.selectedDecor != null) deleteSelectedDecor(); else deleteSelectedSlot();
        return;
      }
      if (ev.key.startsWith('Arrow')) {
        const step = ev.shiftKey ? 0.02 : 0.005;
        const dx = ev.key === 'ArrowLeft' ? -step : ev.key === 'ArrowRight' ? step : 0;
        const dy = ev.key === 'ArrowUp' ? -step : ev.key === 'ArrowDown' ? step : 0;
        if (dx || dy) { ev.preventDefault(); nudgeSelected(dx, dy); }
      }
    });

    $id('btn-upload-bg').addEventListener('click', () => e.fileBg.click());
    $id('btn-editor-remove-bg').addEventListener('click', removeBgImage);
    $id('btn-editor-template').addEventListener('click', downloadTemplate);
    $id('btn-editor-add-slot').addEventListener('click', addSlot);
    $id('btn-editor-del-slot').addEventListener('click', deleteSelectedSlot);
    $id('btn-editor-dup-slot').addEventListener('click', duplicateSelectedSlot);
    $id('btn-editor-undo').addEventListener('click', undo);
    $id('btn-editor-redo').addEventListener('click', redo);
    $id('btn-editor-reset').addEventListener('click', () => {
      pushHistory();
      st.slots = F.defaultSlots();
      st.selected = null;
      st.selectedDecor = null;
      syncSideControls();
      drawEditor();
    });
    $id('btn-editor-new').addEventListener('click', () => { blankFrame(); drawEditor(); });
    $id('btn-editor-save').addEventListener('click', saveFrame);
    $id('btn-editor-import').addEventListener('click', () => e.fileImport.click());

    // layout cepat
    const layoutSel = $id('editor-layout');
    if (layoutSel) {
      layoutSel.addEventListener('change', () => {
        const n = parseInt(layoutSel.value, 10);
        if (n) applyLayoutPreset(n);
        layoutSel.value = '';
      });
    }

    // latar bawaan
    const pal = $id('bg-palette');
    if (pal) pal.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-palette]');
      if (!b) return;
      pushHistory();
      st.bgStyle.palette = b.dataset.palette;
      pal.querySelectorAll('.swatch').forEach((x) => x.classList.toggle('selected', x === b));
      drawEditor();
    });
    const pat = $id('bg-pattern');
    if (pat) pat.addEventListener('change', () => {
      pushHistory();
      st.bgStyle.pattern = pat.value;
      drawEditor();
    });

    // gaya kotak terpilih
    for (const id of ['slot-shape', 'slot-fit', 'slot-filter', 'slot-border-width', 'slot-border-color', 'slot-shadow']) {
      const node = $id(id);
      if (node) node.addEventListener('input', onSlotStyleChange);
    }
    const radiusRng = $id('slot-radius');
    if (radiusRng) radiusRng.addEventListener('input', () => {
      st.radius = U.clamp(Number(radiusRng.value) || 0, 0, 90);
      const rv = $id('slot-radius-val');
      if (rv) rv.textContent = st.radius + ' px';
      drawEditor();
    });
    if (radiusRng) radiusRng.addEventListener('change', () => {
      const rv = $id('slot-radius-val');
      if (rv) rv.textContent = st.radius + ' px';
    });

    // stiker & teks
    const stickers = $id('decor-stickers');
    if (stickers) stickers.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-sticker]');
      if (b) addSticker(b.dataset.sticker);
    });
    $id('btn-decor-add-text').addEventListener('click', addText);
    $id('btn-editor-del-decor').addEventListener('click', deleteSelectedDecor);
    $id('btn-editor-dup-decor').addEventListener('click', duplicateSelectedDecor);
    const dText = $id('decor-text');
    if (dText) dText.addEventListener('input', () => {
      const d = st.selectedDecor != null ? st.decor[st.selectedDecor] : null;
      if (!d) return;
      d.text = dText.value.slice(0, 60);
      const note = $id('decor-note');
      if (note) note.textContent = `Terpilih: ${d.type === 'sticker' ? 'stiker ' + d.text : 'teks "' + d.text + '"'}`;
      drawEditor();
    });
    const dSize = $id('decor-size');
    if (dSize) dSize.addEventListener('input', () => {
      const val = U.clamp(Number(dSize.value) || 96, 16, 420);
      const sv = $id('decor-size-val');
      if (sv) sv.textContent = val + ' px';
      onDecorChange('size', val);
    });
    const dRot = $id('decor-rot');
    if (dRot) dRot.addEventListener('input', () => {
      const val = U.clamp(Number(dRot.value) || 0, -180, 180);
      const rv = $id('decor-rot-val');
      if (rv) rv.textContent = val + '°';
      onDecorChange('rot', val);
    });
    const dColor = $id('decor-color');
    if (dColor) dColor.addEventListener('input', () => onDecorChange('color', dColor.value));
    const dFont = $id('decor-font');
    if (dFont) dFont.addEventListener('change', () => onDecorChange('font', dFont.value));

    // stempel tanggal custom
    const dateFont = $id('date-font');
    if (dateFont) dateFont.addEventListener('change', () => {
      pushHistory();
      st.date.font = dateFont.value;
      drawEditor();
    });
    const dateSize = $id('date-size');
    if (dateSize) dateSize.addEventListener('input', () => {
      const v = U.clamp(Number(dateSize.value) || 34, 16, 90);
      const sv = $id('date-size-val');
      if (sv) sv.textContent = v + ' px';
      st.date.size = v;
      drawEditor();
    });
    const dateColor = $id('date-color');
    if (dateColor) dateColor.addEventListener('input', () => {
      st.date.color = dateColor.value;
      drawEditor();
    });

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
