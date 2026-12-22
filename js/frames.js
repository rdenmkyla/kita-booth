/*
 * Definisi frame kita·booth.
 * Semua frame (bawaan maupun custom) pakai skema yang sama:
 *   { id, name, kind, width, height, radius, slots[], drawBg? / bgBlob? , dateStyle? }
 *
 *   slots = kotak foto fleksibel (1..16 kotak, maks 8 pose per sisi):
 *   who: 'a' = pembuat room (kolom kiri), 'b' = pasangan (kolom kanan)
 *   pose: 0..(MAX_POSES-1), tiap sisi dinomori rapat 0,1,2,... (A1, A2, ... / B1, B2, ...)
 *   x, y, w, h = koordinat ternormalisasi (0..1) terhadap ukuran strip
 *   shape: 'round' | 'rect' | 'circle' | 'heart', fit: 'cover' | 'contain'
 *   filter: id dari PHOTO_FILTERS, borderWidth, borderColor, shadow
 *   bgStyle: { palette, pattern } buat latar bawaan tanpa upload gambar
 *   decor: [{ type:'sticker'|'text', text, x, y, size, rot, color, font }]
 *   date: { font, size, color } -> dateStyle klasik buat stempel tanggal
 *
 * Frame bawaan tetap 8 kotak (4 pose x 2 orang). Frame custom boleh punya
 * jumlah kotak berapa aja (dihapus/ditambah di editor); sesi foto mengikuti
 * jumlah pose frame yang aktif.
 *
 * Strip: 1080 x 2700 px (rasio 2:5), foto 3:4 (462 x 616 px).
 */
(function () {
  'use strict';

  const PB = (window.PB = window.PB || {});
  const U = PB.Util;

  const STRIP_W = 1080;
  const STRIP_H = 2700;
  const COL_X = [68, 550];
  const ROW_Y = [96, 732, 1368, 2004];
  const SLOT_W = 462;
  const SLOT_H = 616;
  const MAX_POSES = 8;
  const MAX_SLOTS = MAX_POSES * 2;
  const MAX_DECOR = 40;
  const SLOT_SHAPES = ['round', 'rect', 'circle', 'heart'];
  const SLOT_FITS = ['cover', 'contain'];
  const SLOT_CROPS = ['center', 'top', 'bottom'];

  // Latar bawaan (tanpa upload gambar): palet gradasi + pola.
  const BG_PALETTES = [
    { id: 'blush', label: 'Pink Manis', from: '#ffe4ee', to: '#fff2e2', accent: '#ff9fbd' },
    { id: 'peach', label: 'Peach', from: '#ffe0cf', to: '#fff1df', accent: '#ff9e7a' },
    { id: 'lavender', label: 'Lavender', from: '#e6dcff', to: '#ffe6f6', accent: '#a88bff' },
    { id: 'mint', label: 'Mint', from: '#d9f5ea', to: '#e9f8ff', accent: '#58c9a3' },
    { id: 'sky', label: 'Biru Langit', from: '#d8ebff', to: '#f1e4ff', accent: '#7fb2ff' },
    { id: 'butter', label: 'Kuning Mentega', from: '#fff0c2', to: '#ffe3e6', accent: '#f5b942' },
    { id: 'cream', label: 'Krem Klasik', from: '#fffaf0', to: '#f6e8d8', accent: '#d9b38c' },
    { id: 'mono', label: 'Malam Elegan', from: '#2e2833', to: '#5b4756', accent: '#ffd7e3' }
  ];
  const BG_PATTERNS = [
    { id: 'none', label: 'Polos' },
    { id: 'dots', label: 'Polkadot' },
    { id: 'stripes', label: 'Garis Miring' },
    { id: 'gingham', label: 'Gingham' },
    { id: 'grid', label: 'Garis Kotak' },
    { id: 'stars', label: 'Bintang' },
    { id: 'hearts', label: 'Hati' },
    { id: 'confetti', label: 'Confetti' }
  ];
  const DECOR_FONTS = [
    { id: 'pacifico', label: 'Pacifico (script)', css: '400 {size}px Pacifico, cursive' },
    { id: 'quicksand', label: 'Quicksand (bulat)', css: '700 {size}px Quicksand, "Segoe UI", sans-serif' },
    { id: 'playfair', label: 'Playfair (italic)', css: 'italic 600 {size}px "Playfair Display", Georgia, serif' },
    { id: 'playfair-bold', label: 'Playfair (tebal)', css: '600 {size}px "Playfair Display", Georgia, serif' },
    { id: 'bungee', label: 'Bungee (display)', css: '400 {size}px Bungee, "Arial Black", sans-serif' },
    { id: 'mono', label: 'Space Mono', css: '700 {size}px "Space Mono", monospace' }
  ];
  const DECOR_STICKERS = ['❤️', '💕', '💖', '💘', '💝', '✨', '⭐', '🌟', '🌸', '🌺', '🌷', '🌻', '🍓', '🍒', '🎀', '🎂', '🧸', '🐰', '🐻', '🐱', '☁️', '🌙', '🦋', '🍀', '👑', '💍', '💌', '🎵'];
  const PHOTO_FILTERS = [
    { id: 'none', label: 'Normal' },
    { id: 'bw', label: 'Hitam Putih' },
    { id: 'warm', label: 'Warm' },
    { id: 'cool', label: 'Cool' },
    { id: 'pink', label: 'Soft Pink' },
    { id: 'vintage', label: 'Vintage' },
    { id: 'fade', label: 'Faded' },
    { id: 'vivid', label: 'Vivid' }
  ];

  // Ide pose seru buat ditampilin di layar kamera waktu sesi.
  const POSE_IDEAS = [
    'Peace sign ✌️', 'Tunjuk langit ☝️', 'Love sign 🫰', 'Peluk bantal 🧸', 'Senyum paling manis 😊',
    'Mata kedip 😉', 'Tangan di pipi 🥰', 'Bikin hati sama tangan 🫶', 'Cium udara 😘', 'Jari di dagu 🤔',
    'Melambai ke kamera 👋', 'Pose pusing-pusing 🙃', 'Tunjuk pipi 👉', 'Tangan di kepala 🙆', 'Buka mulut kaget 😮',
    'Nyanyi di kamera 🎤', 'Gaya idola ✨', 'Mata terpejam damai 😌', 'Tersipu malu 😳', 'Pose pahlawan 🦸',
    'Gaya kucing 🐱', 'Gaya kelinci 🐰', 'Tangan membentuk bintang ⭐', 'Gaya rock 🤘', 'Angkat alis 🤨',
    'Cemberut lucu 😠', 'Tertawa lepas 😂', 'Tangan di dada 🤗', 'Gaya mahal 🕶️', 'Pose terbang 🛫',
    'Bikin love kecil 🫰', 'Gaya malu-malu 🙈', 'Tangan di hidung 👃', 'Pose keren 😎', 'Melirik manja 😏'
  ];

  // Caption custom di bawah strip (opsional): { text, font, size, color }.
  function normalizeCaption(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const text = String(r.text == null ? '' : r.text).trim().slice(0, 60);
    const font = DECOR_FONTS.some((f) => f.id === r.font) ? r.font : 'quicksand';
    const size = Number(r.size);
    const color = /^#[0-9a-fA-F]{6}$/.test(String(r.color || '')) ? String(r.color).toLowerCase() : '#8a5a6e';
    return { text, font, size: Number.isFinite(size) ? U.clamp(size, 14, 70) : 30, color };
  }

  // Pilih ide pose yang sama buat host & tamu (deterministik dari sessionId + pose).
  function poseIdea(sessionId, pose, ideasOn = true) {
    if (!ideasOn) return '';
    let h = 2166136261;
    const s = String(sessionId || '') + ':' + String(pose || 0);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return POSE_IDEAS[(h >>> 0) % POSE_IDEAS.length];
  }

  // Template frame siap pakai (sekali klik langsung jadi frame utuh, tinggal diedit).
  const TEMPLATES = [
    {
      id: 'love-letter', name: 'Love Letter', poses: 4,
      bgStyle: { palette: 'blush', pattern: 'hearts' }, radius: 30,
      slot: { shape: 'round', borderWidth: 10, borderColor: '#ffffff', shadow: true, filter: 'warm' },
      date: { font: 'pacifico', size: 34, color: '#d9577d' },
      caption: { text: 'with love 💌', font: 'pacifico', size: 30, color: '#d9577d' },
      decor: [
        { type: 'sticker', text: '💌', x: 0.5, y: 0.03, size: 64, rot: 0 },
        { type: 'sticker', text: '💕', x: 0.1, y: 0.05, size: 44, rot: -12 },
        { type: 'sticker', text: '💕', x: 0.9, y: 0.05, size: 44, rot: 12 },
        { type: 'sticker', text: '✨', x: 0.5, y: 0.972, size: 40, rot: 0 }
      ]
    },
    {
      id: 'coquette', name: 'Coquette Bow', poses: 4,
      bgStyle: { palette: 'peach', pattern: 'gingham' }, radius: 26,
      slot: { shape: 'round', borderWidth: 8, borderColor: '#ffe1e7', shadow: true, filter: 'pink' },
      date: { font: 'playfair', size: 34, color: '#8f4d58' },
      caption: { text: 'toi & moi', font: 'playfair', size: 32, color: '#8f4d58' },
      decor: [
        { type: 'sticker', text: '🎀', x: 0.5, y: 0.03, size: 62, rot: 0 },
        { type: 'sticker', text: '🎀', x: 0.1, y: 0.04, size: 40, rot: -18 },
        { type: 'sticker', text: '🎀', x: 0.9, y: 0.04, size: 40, rot: 18 }
      ]
    },
    {
      id: 'y2k', name: 'Y2K Glow', poses: 4,
      bgStyle: { palette: 'lavender', pattern: 'stars' }, radius: 20,
      slot: { shape: 'round', borderWidth: 6, borderColor: '#34386e', shadow: true, filter: 'cool' },
      date: { font: 'bungee', size: 28, color: '#34386e' },
      caption: { text: 'Y2K BABY', font: 'bungee', size: 30, color: '#34386e' },
      decor: [
        { type: 'sticker', text: '⭐', x: 0.5, y: 0.028, size: 52, rot: 0 },
        { type: 'sticker', text: '✨', x: 0.12, y: 0.05, size: 46, rot: 0 },
        { type: 'sticker', text: '✨', x: 0.88, y: 0.05, size: 46, rot: 0 },
        { type: 'sticker', text: '🦋', x: 0.9, y: 0.965, size: 46, rot: 12 }
      ]
    },
    {
      id: 'korean', name: 'Korean Minimal', poses: 4,
      bgStyle: { palette: 'cream', pattern: 'none' }, radius: 22,
      slot: { shape: 'round', borderWidth: 10, borderColor: '#ffffff', shadow: true, filter: 'fade' },
      date: { font: 'mono', size: 28, color: '#ff8552' },
      caption: { text: 'our four cuts', font: 'quicksand', size: 30, color: '#5a4a3d' },
      decor: [
        { type: 'sticker', text: '🤍', x: 0.5, y: 0.028, size: 44, rot: 0 },
        { type: 'sticker', text: '🫧', x: 0.09, y: 0.05, size: 42, rot: 0 },
        { type: 'sticker', text: '🫧', x: 0.91, y: 0.05, size: 42, rot: 0 }
      ]
    },
    {
      id: 'midnight', name: 'Midnight Elegant', poses: 3,
      bgStyle: { palette: 'mono', pattern: 'stars' }, radius: 16,
      slot: { shape: 'rect', borderWidth: 8, borderColor: '#f5e6c8', shadow: true, filter: 'vintage' },
      date: { font: 'playfair-bold', size: 32, color: '#ffe9b0' },
      caption: { text: 'forever & always', font: 'playfair', size: 32, color: '#ffe9b0' },
      decor: [
        { type: 'sticker', text: '🌙', x: 0.5, y: 0.03, size: 58, rot: 0 },
        { type: 'sticker', text: '✨', x: 0.1, y: 0.045, size: 42, rot: 0 },
        { type: 'sticker', text: '✨', x: 0.9, y: 0.045, size: 42, rot: 0 }
      ]
    },
    {
      id: 'mint', name: 'Mint Fresh', poses: 2,
      bgStyle: { palette: 'mint', pattern: 'dots' }, radius: 34,
      slot: { shape: 'round', borderWidth: 10, borderColor: '#ffffff', shadow: true, filter: 'vivid' },
      date: { font: 'quicksand', size: 30, color: '#237a5e' },
      caption: { text: 'fresh & happy 🌿', font: 'quicksand', size: 30, color: '#237a5e' },
      decor: [
        { type: 'sticker', text: '🍀', x: 0.5, y: 0.032, size: 58, rot: 0 },
        { type: 'sticker', text: '🌿', x: 0.1, y: 0.05, size: 46, rot: -10 },
        { type: 'sticker', text: '🌿', x: 0.9, y: 0.05, size: 46, rot: 10 }
      ]
    },
    {
      id: 'sunset', name: 'Sunset Peach', poses: 6,
      bgStyle: { palette: 'butter', pattern: 'stripes' }, radius: 24,
      slot: { shape: 'round', borderWidth: 8, borderColor: '#ffffff', shadow: true, filter: 'warm' },
      date: { font: 'pacifico', size: 30, color: '#c2542f' },
      caption: { text: 'sunset with you 🌅', font: 'pacifico', size: 28, color: '#c2542f' },
      decor: [
        { type: 'sticker', text: '🌅', x: 0.5, y: 0.028, size: 54, rot: 0 },
        { type: 'sticker', text: '☁️', x: 0.12, y: 0.05, size: 46, rot: 0 },
        { type: 'sticker', text: '☁️', x: 0.88, y: 0.05, size: 46, rot: 0 }
      ]
    },
    {
      id: 'cute-bear', name: 'Cute Bear', poses: 4,
      bgStyle: { palette: 'sky', pattern: 'confetti' }, radius: 36,
      slot: { shape: 'round', borderWidth: 10, borderColor: '#fff3d6', shadow: true, filter: 'none' },
      date: { font: 'quicksand', size: 30, color: '#4a6fa5' },
      caption: { text: 'beary cute 🧸', font: 'quicksand', size: 30, color: '#4a6fa5' },
      decor: [
        { type: 'sticker', text: '🧸', x: 0.5, y: 0.032, size: 64, rot: 0 },
        { type: 'sticker', text: '🎈', x: 0.1, y: 0.05, size: 46, rot: -8 },
        { type: 'sticker', text: '🎈', x: 0.9, y: 0.05, size: 46, rot: 8 },
        { type: 'sticker', text: '⭐', x: 0.5, y: 0.97, size: 38, rot: 0 }
      ]
    }
  ];

  function normalizeBgStyle(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const palette = BG_PALETTES.some((p) => p.id === r.palette) ? r.palette : 'blush';
    const pattern = BG_PATTERNS.some((p) => p.id === r.pattern) ? r.pattern : 'dots';
    return { palette, pattern };
  }

  function normalizePhotoStyle(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const radius = Number(r.radius);
    const borderWidth = Number(r.borderWidth);
    const borderColor = /^#[0-9a-fA-F]{6}$/.test(String(r.borderColor || '')) ? String(r.borderColor).toLowerCase() : '#ffffff';
    return {
      radius: Number.isFinite(radius) ? U.clamp(radius, 0, 90) : 22,
      borderWidth: Number.isFinite(borderWidth) ? U.clamp(borderWidth, 0, 40) : 0,
      borderColor,
      shadow: !!r.shadow
    };
  }

  function normalizeDecor(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (const d of raw) {
      if (out.length >= MAX_DECOR) break;
      if (!d || typeof d !== 'object') continue;
      const type = d.type === 'sticker' ? 'sticker' : (d.type === 'text' ? 'text' : null);
      if (!type) continue;
      const text = String(d.text == null ? '' : d.text).trim().slice(0, 60);
      if (!text) continue;
      const x = Number(d.x), y = Number(d.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const size = Number(d.size), rot = Number(d.rot);
      const color = /^#[0-9a-fA-F]{6}$/.test(String(d.color || '')) ? String(d.color).toLowerCase() : '#ff4f86';
      const font = DECOR_FONTS.some((f) => f.id === d.font) ? d.font : 'pacifico';
      out.push({
        type, text,
        x: U.clamp(x, 0, 1), y: U.clamp(y, 0, 1),
        size: Number.isFinite(size) ? U.clamp(size, 16, 420) : 96,
        rot: Number.isFinite(rot) ? U.clamp(rot, -180, 180) : 0,
        color, font
      });
    }
    return out;
  }

  function fontCss(id, size) {
    const f = DECOR_FONTS.find((x) => x.id === id) || DECOR_FONTS[0];
    return f.css.replace('{size}', Math.max(1, Math.round(size)) + 'px');
  }

  // Stempel tanggal frame custom: { font, size, color } -> dateStyle klasik buat strip.
  function normalizeDate(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const font = DECOR_FONTS.some((f) => f.id === r.font) ? r.font : 'quicksand';
    const size = Number(r.size);
    const color = /^#[0-9a-fA-F]{6}$/.test(String(r.color || '')) ? String(r.color).toLowerCase() : '#6b5560';
    return { font, size: Number.isFinite(size) ? U.clamp(size, 16, 90) : 34, color };
  }

  function dateStyleFrom(raw) {
    const d = normalizeDate(raw);
    const f = DECOR_FONTS.find((x) => x.id === d.font) || DECOR_FONTS[0];
    const m = /^((?:italic\s+)?\d+)\s+\{size\}px\s+(.*)$/.exec(f.css);
    const parts = (m ? m[1] : '600').split(/\s+/);
    const italic = parts[0] === 'italic';
    return {
      family: m ? m[2] : 'Quicksand, sans-serif',
      weight: italic ? parts[1] : parts[0],
      style: italic ? 'italic' : '',
      size: d.size,
      color: d.color
    };
  }

  function defaultSlots() {
    const slots = [];
    for (let pose = 0; pose < 4; pose++) {
      slots.push({
        who: 'a', pose,
        x: COL_X[0] / STRIP_W, y: ROW_Y[pose] / STRIP_H,
        w: SLOT_W / STRIP_W, h: SLOT_H / STRIP_H
      });
    }
    for (let pose = 0; pose < 4; pose++) {
      slots.push({
        who: 'b', pose,
        x: COL_X[1] / STRIP_W, y: ROW_Y[pose] / STRIP_H,
        w: SLOT_W / STRIP_W, h: SLOT_H / STRIP_H
      });
    }
    return slots;
  }

  function labelForSlot(slot) {
    if (!slot || (slot.who !== 'a' && slot.who !== 'b')) return '?';
    const n = Number.isInteger(slot.pose) ? slot.pose + 1 : '?';
    return (slot.who === 'a' ? 'A' : 'B') + n;
  }

  // Nomori ulang pose tiap sisi jadi rapat 0..n-1 (mis. setelah kotak dihapus).
  function compactPoses(slots) {
    const maps = { a: new Map(), b: new Map() };
    for (const who of ['a', 'b']) {
      const poses = [...new Set(slots.filter((s) => s.who === who).map((s) => s.pose))].sort((a, b) => a - b);
      poses.forEach((p, i) => maps[who].set(p, i));
    }
    return slots.map((s) => Object.assign({}, s, { pose: maps[s.who].get(s.pose) }));
  }

  function poseCount(frame) {
    if (!frame || !Array.isArray(frame.slots)) return 0;
    let max = -1;
    for (const s of frame.slots) {
      const p = parseInt(s && s.pose, 10);
      if (Number.isInteger(p) && p > max) max = p;
    }
    return max + 1;
  }

  // Jumlah pose yang punya kotak di satu sisi (0 kalau sisi itu kosong).
  function sidePoseCount(frame, who) {
    if (!frame || !Array.isArray(frame.slots)) return 0;
    let max = -1;
    for (const s of frame.slots) {
      if (!s || s.who !== who) continue;
      const p = parseInt(s.pose, 10);
      if (Number.isInteger(p) && p > max) max = p;
    }
    return max + 1;
  }

  // Layout cepat N pose (N baris x 2 kolom, A kiri / B kanan), rapi di tengah strip.
  function layoutPreset(n, opts = {}) {
    n = Math.max(1, Math.min(MAX_POSES, parseInt(n, 10) || 4));
    const top = opts.top ?? 96, bottom = opts.bottom ?? 2608, gap = opts.gap ?? 20, maxW = 462, maxH = 616;
    const regionH = bottom - top;
    let h = Math.min(maxH, (regionH - (n - 1) * gap) / n);
    let w = Math.min(maxW, h * 0.75);
    h = Math.min(h, w / 0.75);
    const totalH = n * h + (n - 1) * gap;
    const startY = top + (regionH - totalH) / 2;
    const startX = (STRIP_W - (2 * w + gap)) / 2;
    const slots = [];
    for (const who of ['a', 'b']) {
      for (let pose = 0; pose < n; pose++) {
        const x = who === 'a' ? startX : startX + w + gap;
        const y = startY + pose * (h + gap);
        slots.push({
          who, pose,
          x: x / STRIP_W, y: y / STRIP_H, w: w / STRIP_W, h: h / STRIP_H
        });
      }
    }
    return slots;
  }

  function normalizeSlots(raw) {
    if (!Array.isArray(raw) || raw.length < 1) throw new Error('Slot frame harus minimal 1 kotak foto');
    if (raw.length > MAX_SLOTS) throw new Error(`Slot frame maksimal ${MAX_SLOTS} kotak`);
    const used = new Set();
    const out = raw.map((s) => {
      if (!s || typeof s !== 'object') throw new Error('Slot frame tidak valid');
      const who = s.who === 'b' ? 'b' : 'a';
      const pose = parseInt(s.pose, 10);
      if (!Number.isInteger(pose) || pose < 0 || pose >= MAX_POSES) throw new Error('Pose slot tidak valid');
      const key = who + ':' + pose;
      if (used.has(key)) throw new Error('Ada slot dobel');
      used.add(key);
      const x = Number(s.x), y = Number(s.y), w = Number(s.w), h = Number(s.h);
      if (![x, y, w, h].every(Number.isFinite)) throw new Error('Koordinat slot tidak valid');
      const ww = U.clamp(w, 0.04, 1), hh = U.clamp(h, 0.03, 1);
      const shape = SLOT_SHAPES.includes(s.shape) ? s.shape : 'round';
      const fit = SLOT_FITS.includes(s.fit) ? s.fit : 'cover';
      const filter = PHOTO_FILTERS.some((f) => f.id === s.filter) ? s.filter : 'none';
      const borderWidth = Number(s.borderWidth);
      const borderColor = /^#[0-9a-fA-F]{6}$/.test(String(s.borderColor || '')) ? String(s.borderColor).toLowerCase() : '#ffffff';
      const crop = SLOT_CROPS.includes(s.crop) ? s.crop : 'center';
      return {
        who, pose,
        x: U.clamp(x, 0, 1 - ww), y: U.clamp(y, 0, 1 - hh), w: ww, h: hh,
        shape, fit, filter, crop,
        borderWidth: Number.isFinite(borderWidth) ? U.clamp(borderWidth, 0, 40) : 0,
        borderColor,
        shadow: !!s.shadow
      };
    });
    return compactPoses(out);
  }

  /* ============================================================
   *  Helper gambar (semua dalam koordinat design 1080 x 2700)
   * ============================================================ */

  function withDesign(ctx, W, H, fn) {
    ctx.save();
    ctx.scale(W / STRIP_W, H / STRIP_H);
    fn(ctx);
    ctx.restore();
  }

  function roundRect(c, x, y, w, h, r) { U.roundRect(c, x, y, w, h, r); }

  function drawHeartFill(c, cx, cy, size, fill, rot = 0, stroke = null, lw = 0) {
    c.save();
    c.translate(cx, cy);
    if (rot) c.rotate(rot);
    U.heartPath(c, 0, 0, size);
    c.fillStyle = fill;
    c.fill();
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw; c.lineJoin = 'round'; c.stroke(); }
    c.restore();
  }

  function drawSparkle(c, cx, cy, r, fill, stroke = null, lw = 0) {
    c.save();
    U.sparklePath(c, cx, cy, r);
    c.fillStyle = fill;
    c.fill();
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw; c.lineJoin = 'round'; c.stroke(); }
    c.restore();
  }

  function drawBow(c, cx, cy, s, fill, stroke, rot = 0) {
    c.save();
    c.translate(cx, cy);
    if (rot) c.rotate(rot);
    c.lineJoin = 'round';
    c.lineCap = 'round';
    c.lineWidth = Math.max(2.5, s * 0.065);
    c.strokeStyle = stroke || fill;
    c.fillStyle = fill;
    // tails
    for (const dir of [-1, 1]) {
      c.beginPath();
      c.moveTo(dir * s * 0.05, s * 0.06);
      c.quadraticCurveTo(dir * s * 0.28, s * 0.45, dir * s * 0.44, s * 0.86);
      c.lineTo(dir * s * 0.22, s * 0.76);
      c.lineTo(dir * s * 0.1, s * 0.98);
      c.quadraticCurveTo(dir * s * 0.02, s * 0.52, dir * s * 0.02, s * 0.1);
      c.closePath();
      c.fill();
      c.stroke();
    }
    // loops
    for (const dir of [-1, 1]) {
      c.beginPath();
      c.moveTo(0, 0);
      c.bezierCurveTo(dir * s * 0.42, -s * 0.62, dir * s * 1.08, -s * 0.6, dir * s * 0.96, -s * 0.02);
      c.bezierCurveTo(dir * s * 1.05, s * 0.45, dir * s * 0.42, s * 0.42, 0, s * 0.06);
      c.closePath();
      c.fill();
      c.stroke();
      c.beginPath();
      c.moveTo(dir * s * 0.16, s * 0.02);
      c.quadraticCurveTo(dir * s * 0.5, -s * 0.16, dir * s * 0.74, -s * 0.08);
      c.stroke();
    }
    // knot
    c.beginPath();
    c.ellipse(0, s * 0.03, s * 0.17, s * 0.24, 0, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.restore();
  }

  function drawStrawberry(c, cx, cy, s, rot = 0) {
    c.save();
    c.translate(cx, cy);
    c.rotate(rot);
    // body
    U.heartPath(c, 0, s * 0.28, s * 2.05);
    c.fillStyle = '#f45b7a';
    c.fill();
    c.strokeStyle = '#d94364';
    c.lineWidth = Math.max(2, s * 0.07);
    c.lineJoin = 'round';
    c.stroke();
    // seeds
    c.fillStyle = '#ffe3a3';
    const seeds = [[-0.34, 0.06], [0.34, 0.06], [0, 0.2], [-0.2, 0.42], [0.2, 0.42], [0, 0.62]];
    for (const [sx, sy] of seeds) {
      c.beginPath();
      c.ellipse(sx * s, sy * s, s * 0.045, s * 0.075, 0, 0, Math.PI * 2);
      c.fill();
    }
    // leaves
    c.fillStyle = '#57b98a';
    c.strokeStyle = '#3e9a70';
    c.lineWidth = Math.max(1.5, s * 0.05);
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i - 2) * 0.62;
      c.save();
      c.translate(0, -s * 0.46);
      c.rotate(a + Math.PI / 2);
      c.beginPath();
      c.moveTo(0, 0);
      c.quadraticCurveTo(s * 0.2, -s * 0.28, 0, -s * 0.52);
      c.quadraticCurveTo(-s * 0.2, -s * 0.28, 0, 0);
      c.closePath();
      c.fill();
      c.stroke();
      c.restore();
    }
    c.restore();
  }

  function pearl(c, cx, cy, r, stroke = '#e0c2bd') {
    c.save();
    c.beginPath();
    c.arc(cx, cy, r, 0, Math.PI * 2);
    c.fillStyle = '#fffdf8';
    c.fill();
    c.strokeStyle = stroke;
    c.lineWidth = Math.max(2, r * 0.28);
    c.stroke();
    c.beginPath();
    c.arc(cx - r * 0.3, cy - r * 0.32, r * 0.24, 0, Math.PI * 2);
    c.fillStyle = '#ffffff';
    c.fill();
    c.restore();
  }

  function chromeHeart(c, cx, cy, s, rot = 0, lw = 4) {
    c.save();
    c.translate(cx, cy);
    c.rotate(rot);
    const g = c.createLinearGradient(0, -s, 0, s);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.34, '#bcd0ff');
    g.addColorStop(0.54, '#ffffff');
    g.addColorStop(0.8, '#8fa6ea');
    g.addColorStop(1, '#eaf1ff');
    U.heartPath(c, 0, 0, s);
    c.fillStyle = g;
    c.fill();
    c.strokeStyle = '#34386e';
    c.lineWidth = lw;
    c.lineJoin = 'round';
    c.stroke();
    c.beginPath();
    c.ellipse(-s * 0.2, -s * 0.2, s * 0.13, s * 0.07, -0.6, 0, Math.PI * 2);
    c.fillStyle = 'rgba(255,255,255,0.92)';
    c.fill();
    c.restore();
  }

  function mats(c, o = {}) {
    const pad = o.pad ?? 10;
    const radius = o.radius ?? 34;
    const fill = o.fill ?? '#ffffff';
    for (const y of ROW_Y) {
      for (const x of COL_X) {
        const mx = x - pad, my = y - pad, mw = SLOT_W + pad * 2, mh = SLOT_H + pad * 2;
        if (o.hardShadow) {
          c.fillStyle = o.hardShadow;
          roundRect(c, mx + (o.offsetX ?? 8), my + (o.offsetY ?? 8), mw, mh, radius);
          c.fill();
        }
        if (o.shadow) {
          c.save();
          c.shadowColor = o.shadow;
          c.shadowBlur = o.shadowBlur ?? 24;
          c.shadowOffsetY = o.shadowY ?? 10;
          c.fillStyle = fill;
          roundRect(c, mx, my, mw, mh, radius);
          c.fill();
          c.restore();
        }
        c.fillStyle = fill;
        roundRect(c, mx, my, mw, mh, radius);
        c.fill();
        if (o.stroke) {
          c.save();
          c.strokeStyle = o.stroke;
          c.lineWidth = o.lineWidth ?? 3;
          roundRect(c, mx + 1.5, my + 1.5, mw - 3, mh - 3, Math.max(0, radius - 1.5));
          c.stroke();
          c.restore();
        }
      }
    }
  }

  function washi(c, cx, cy, w, h, rot, color) {
    c.save();
    c.translate(cx, cy);
    c.rotate(rot);
    c.globalAlpha = 0.9;
    c.fillStyle = color;
    c.fillRect(-w / 2, -h / 2, w, h);
    c.globalAlpha = 0.32;
    c.fillStyle = '#ffffff';
    for (let x = -w / 2 + 8; x < w / 2; x += 18) c.fillRect(x, -h / 2, 6, h);
    c.globalAlpha = 0.55;
    c.strokeStyle = 'rgba(255,255,255,0.85)';
    c.lineWidth = 2;
    c.strokeRect(-w / 2 + 1, -h / 2 + 1, w - 2, h - 2);
    c.restore();
  }

  /* ============================================================
   *  1. Strawberry Milk Doodle
   * ============================================================ */
  function drawStrawberryBg(ctx, W, H) {
    withDesign(ctx, W, H, (c) => {
      c.fillStyle = '#ffe6ef';
      c.fillRect(0, 0, 1080, 2700);

      // polka dots
      c.fillStyle = 'rgba(255,255,255,0.62)';
      for (let y = 45, row = 0; y < 2700; y += 90, row++) {
        const off = row % 2 ? 45 : 0;
        for (let x = 45 + off; x < 1080; x += 90) {
          c.beginPath();
          c.arc(x, y, 5, 0, Math.PI * 2);
          c.fill();
        }
      }

      // header band + scallop
      c.fillStyle = '#fff7fa';
      c.fillRect(0, 0, 1080, 96);
      for (let x = 0; x < 1080; x += 60) {
        c.beginPath();
        c.arc(x + 30, 96, 30, 0, Math.PI);
        c.fill();
      }
      // footer band + scallop
      c.fillRect(0, 2620, 1080, 80);
      for (let x = 0; x < 1080; x += 60) {
        c.beginPath();
        c.arc(x + 30, 2620, 30, Math.PI, 0);
        c.fill();
      }

      // title
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.font = '400 60px Pacifico, cursive';
      c.fillStyle = 'rgba(255,255,255,0.95)';
      c.fillText('strawberry milk', 544, 64);
      c.fillStyle = '#e0597f';
      c.fillText('strawberry milk', 540, 59);

      drawStrawberry(c, 142, 50, 30, -0.22);
      drawStrawberry(c, 940, 52, 27, 0.2);
      drawSparkle(c, 250, 34, 12, '#ffb3c9');
      drawSparkle(c, 830, 34, 12, '#ffb3c9');
      drawSparkle(c, 300, 68, 7, '#ffffff');
      drawSparkle(c, 790, 68, 7, '#ffffff');

      // photo mats
      mats(c, {
        pad: 10, radius: 34, fill: '#ffffff',
        shadow: 'rgba(214,96,134,0.22)', shadowBlur: 26, shadowY: 10,
        stroke: '#ffd3e1', lineWidth: 3
      });

      // margin doodles
      const ys = [402, 1038, 1674, 2310];
      ys.forEach((y, i) => {
        if (i % 2 === 0) {
          drawHeartFill(c, 29, y, 30, '#ff9fbd', -0.15);
          drawHeartFill(c, 1051, y, 30, '#ffadc6', 0.15);
          drawSparkle(c, 29, y + 92, 10, '#ffffff');
          drawSparkle(c, 1051, y + 92, 10, '#ffffff');
        } else {
          drawSparkle(c, 29, y, 16, '#ffb3c9');
          drawSparkle(c, 1051, y, 16, '#ffb3c9');
          drawHeartFill(c, 29, y + 92, 22, '#ffffff', 0.1);
          drawHeartFill(c, 1051, y + 92, 22, '#ffffff', -0.1);
        }
      });
      drawStrawberry(c, 29, 1500, 19, -0.2);
      drawStrawberry(c, 1051, 2136, 19, 0.2);

      // footer hearts
      drawHeartFill(c, 108, 2666, 22, '#ffadc6', -0.1);
      drawHeartFill(c, 972, 2666, 22, '#ffadc6', 0.1);
    });
  }

  /* ============================================================
   *  2. Coquette Bow
   * ============================================================ */
  function drawCoquetteBg(ctx, W, H) {
    withDesign(ctx, W, H, (c) => {
      c.fillStyle = '#fff6f1';
      c.fillRect(0, 0, 1080, 2700);

      // gingham
      c.fillStyle = 'rgba(217,140,154,0.15)';
      for (let x = 0; x < 1080; x += 96) c.fillRect(x, 0, 34, 2700);
      for (let y = 0; y < 2700; y += 96) c.fillRect(0, y, 1080, 34);

      // header / footer wash
      c.fillStyle = '#fffaf7';
      c.fillRect(0, 0, 1080, 96);
      c.fillRect(0, 2620, 1080, 80);
      c.fillStyle = '#e8b9c1';
      c.fillRect(0, 96, 1080, 3);
      c.fillRect(0, 2617, 1080, 3);

      // title
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.font = 'italic 600 62px "Playfair Display", Georgia, serif';
      c.fillStyle = '#8f4d58';
      c.fillText('toi & moi', 540, 56);
      drawBow(c, 128, 56, 38, '#e3a2ae', '#b97783', -0.12);
      drawBow(c, 952, 56, 38, '#e3a2ae', '#b97783', 0.12);
      drawHeartFill(c, 270, 52, 20, '#eab6bf', -0.2);
      drawHeartFill(c, 810, 52, 20, '#eab6bf', 0.2);

      // mats
      mats(c, {
        pad: 14, radius: 30, fill: '#fffdfb',
        shadow: 'rgba(140,90,90,0.16)', shadowBlur: 26, shadowY: 12,
        stroke: '#e7bfc6', lineWidth: 3
      });

      // margins
      for (const x of [29, 1051]) {
        const dir = x < 540 ? 1 : -1;
        for (let k = 0; k < 3; k++) {
          const y = 420 + k * 34;
          pearl(c, x, y, 9);
          pearl(c, x, 2700 - y, 9);
        }
        drawBow(c, x, 1056, 23, '#e7b0ba', '#c08893', 0.25 * dir);
        drawHeartFill(c, x, 1686, 22, '#e9a9b5', 0.15 * dir);
        drawBow(c, x, 2322, 23, '#e7b0ba', '#c08893', -0.25 * dir);
      }

      // footer
      pearl(c, 94, 2666, 11);
      pearl(c, 986, 2666, 11);
      drawHeartFill(c, 136, 2666, 14, '#e9a9b5');
      drawHeartFill(c, 944, 2666, 14, '#e9a9b5');
    });
  }

  /* ============================================================
   *  3. Y2K Chrome
   * ============================================================ */
  function drawY2KBg(ctx, W, H) {
    withDesign(ctx, W, H, (c) => {
      const g = c.createLinearGradient(0, 0, 0, 2700);
      g.addColorStop(0, '#dbe8ff');
      g.addColorStop(0.45, '#e9e0ff');
      g.addColorStop(1, '#ffe3f1');
      c.fillStyle = g;
      c.fillRect(0, 0, 1080, 2700);

      // glow blobs
      const blob = (x, y, r, col) => {
        const rg = c.createRadialGradient(x, y, 0, x, y, r);
        rg.addColorStop(0, col);
        rg.addColorStop(1, 'rgba(255,255,255,0)');
        c.fillStyle = rg;
        c.fillRect(x - r, y - r, r * 2, r * 2);
      };
      blob(140, 200, 380, 'rgba(255,255,255,0.78)');
      blob(960, 900, 440, 'rgba(190,210,255,0.55)');
      blob(150, 1900, 440, 'rgba(255,200,235,0.6)');
      blob(930, 2500, 400, 'rgba(255,255,255,0.72)');

      // diagonal sheen
      c.save();
      c.globalAlpha = 0.16;
      c.fillStyle = '#ffffff';
      for (let i = -2; i < 8; i++) {
        c.save();
        c.translate(140 + i * 210, 0);
        c.rotate(-0.35);
        c.fillRect(0, -400, 50, 3600);
        c.restore();
      }
      c.restore();

      // chrome title
      c.textAlign = 'center';
      c.textBaseline = 'alphabetic';
      c.lineJoin = 'round';
      c.font = '400 64px Bungee, "Arial Black", sans-serif';
      // bayangan keras dulu
      c.fillStyle = '#7684d8';
      c.fillText('Y2K BABY', 546, 82);
      // outline navy
      c.strokeStyle = '#34386e';
      c.lineWidth = 12;
      c.strokeText('Y2K BABY', 540, 76);
      // isi chrome (gradasi vertikal)
      const tg = c.createLinearGradient(0, 30, 0, 78);
      tg.addColorStop(0, '#ffffff');
      tg.addColorStop(0.3, '#a9c2ff');
      tg.addColorStop(0.52, '#ffffff');
      tg.addColorStop(0.78, '#8ea0e8');
      tg.addColorStop(1, '#eaf1ff');
      c.fillStyle = tg;
      c.fillText('Y2K BABY', 540, 76);

      // stars header (di luar area judul, aman di atas mat)
      drawSparkle(c, 120, 52, 30, '#ffffff', '#34386e', 4);
      drawSparkle(c, 960, 52, 30, '#ffffff', '#34386e', 4);
      drawSparkle(c, 188, 34, 11, '#ffd1ea');
      drawSparkle(c, 894, 68, 11, '#ffd1ea');

      // mats
      mats(c, {
        pad: 10, radius: 22, fill: '#ffffff',
        hardShadow: '#8d9ae6', offsetX: 8, offsetY: 8,
        stroke: '#34386e', lineWidth: 6
      });

      // margins
      const hys = [400, 1056, 1692, 2328];
      hys.forEach((y, i) => {
        chromeHeart(c, 29, y, i % 2 ? 24 : 28, i % 2 ? 0.24 : -0.2, 4);
        chromeHeart(c, 1051, y, i % 2 ? 28 : 24, i % 2 ? -0.24 : 0.2, 4);
        if (i < 3) {
          drawSparkle(c, 29, y + 318, 14, '#ffffff', '#34386e', 3);
          drawSparkle(c, 1051, y + 318, 14, '#ffffff', '#34386e', 3);
        }
      });

      // footer
      drawSparkle(c, 100, 2666, 20, '#ffffff', '#34386e', 3);
      drawSparkle(c, 980, 2666, 20, '#ffffff', '#34386e', 3);
      drawSparkle(c, 142, 2650, 9, '#ffd1ea');
      drawSparkle(c, 938, 2650, 9, '#ffd1ea');
    });
  }

  /* ============================================================
   *  4. Korean Clean 4-Cut
   * ============================================================ */
  function drawKoreanBg(ctx, W, H) {
    withDesign(ctx, W, H, (c) => {
      c.fillStyle = '#fbf7f1';
      c.fillRect(0, 0, 1080, 2700);

      // faint dot grid
      c.fillStyle = '#f0e9de';
      for (let y = 30; y < 2700; y += 48) {
        for (let x = 30; x < 1080; x += 48) {
          c.beginPath();
          c.arc(x, y, 2.2, 0, Math.PI * 2);
          c.fill();
        }
      }

      // header pills
      roundRect(c, 68, 32, 92, 46, 23);
      c.fillStyle = '#ffe0d2';
      c.fill();
      drawHeartFill(c, 114, 55, 22, '#ff8f6b');
      roundRect(c, 920, 32, 92, 46, 23);
      c.fillStyle = '#dff1ea';
      c.fill();
      drawSparkle(c, 966, 55, 15, '#4fa98f');

      // title
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = '#47433d';
      c.font = '700 34px Quicksand, "Trebuchet MS", sans-serif';
      c.fillText('our four cuts', 540, 56);
      drawHeartFill(c, 392, 55, 18, '#ffb7a3');
      drawHeartFill(c, 688, 55, 18, '#ffb7a3');

      // mats
      mats(c, {
        pad: 12, radius: 26, fill: '#ffffff',
        shadow: 'rgba(90,70,50,0.12)', shadowBlur: 22, shadowY: 9,
        stroke: '#eae2d7', lineWidth: 2.5
      });

      // washi tape on corner mats
      washi(c, 56, 84, 118, 32, -0.62, '#ffc9b3');
      washi(c, 1024, 84, 118, 32, 0.62, '#bfe3d6');
      washi(c, 56, 2632, 118, 32, 0.62, '#ffe1a8');
      washi(c, 1024, 2632, 118, 32, -0.62, '#ffd0dc');

      // margins
      const cols = ['#ffb38a', '#a8e0cf', '#ffd76a', '#ffb7c9'];
      const ys = [420, 1056, 1692, 2328];
      ys.forEach((y, i) => {
        if (i % 2 === 0) {
          drawHeartFill(c, 29, y, 24, cols[i]);
          drawHeartFill(c, 1051, y, 24, cols[(i + 2) % 4]);
        } else {
          drawSparkle(c, 29, y, 16, cols[i]);
          drawSparkle(c, 1051, y, 16, cols[(i + 2) % 4]);
        }
        c.fillStyle = cols[(i + 1) % 4];
        c.beginPath();
        c.arc(29, y - 118, 7, 0, Math.PI * 2);
        c.fill();
        c.beginPath();
        c.arc(1051, y - 118, 7, 0, Math.PI * 2);
        c.fill();
      });

      // footer accents
      c.fillStyle = '#ffb38a';
      c.beginPath();
      c.arc(150, 2666, 8, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#a8e0cf';
      c.beginPath();
      c.arc(930, 2666, 8, 0, Math.PI * 2);
      c.fill();
    });
  }

  /* ============================================================
   *  Daftar frame bawaan
   * ============================================================ */
  const base = () => ({
    kind: 'builtin', width: STRIP_W, height: STRIP_H, radius: 22, slots: defaultSlots()
  });

  const builtins = [
    Object.assign(base(), {
      id: 'strawberry',
      name: 'Strawberry Milk',
      drawBg: drawStrawberryBg,
      dateStyle: { family: 'Pacifico, cursive', weight: '400', style: '', size: 36, color: '#d9577d' }
    }),
    Object.assign(base(), {
      id: 'coquette',
      name: 'Coquette Bow',
      drawBg: drawCoquetteBg,
      dateStyle: { family: '"Playfair Display", Georgia, serif', weight: '600', style: 'italic', size: 40, color: '#8f4d58' }
    }),
    Object.assign(base(), {
      id: 'y2k',
      name: 'Y2K Chrome',
      drawBg: drawY2KBg,
      dateStyle: { family: 'Bungee, sans-serif', weight: '400', style: '', size: 28, color: '#34386e' }
    }),
    Object.assign(base(), {
      id: 'korean',
      name: 'Korean Clean',
      drawBg: drawKoreanBg,
      dateStyle: { family: '"Space Mono", monospace', weight: '700', style: '', size: 32, color: '#ff8552' }
    })
  ];

  // Normalisasi lengkap frame custom (dipakai store, impor, dan pesan dari pasangan).
  function normalizeCustomFrame(raw) {
    if (!raw || typeof raw !== 'object') throw new Error('Data frame tidak valid');
    return Object.assign({}, raw, {
      kind: 'custom',
      radius: normalizePhotoStyle(raw).radius,
      slots: normalizeSlots(raw.slots),
      bgStyle: normalizeBgStyle(raw.bgStyle),
      decor: normalizeDecor(raw.decor),
      date: normalizeDate(raw.date),
      dateStyle: dateStyleFrom(raw.date),
      caption: normalizeCaption(raw.caption)
    });
  }

  // Susun data template jadi frame custom (latar bawaan + kotak bergaya + hiasan + caption).
  function buildTemplateFrame(tpl) {
    const n = Math.max(1, Math.min(MAX_POSES, parseInt(tpl.poses, 10) || 4));
    const base = tpl.slot || {};
    const slots = layoutPreset(n, tpl.layoutOpts || {}).map((s) => Object.assign({
      shape: 'round', fit: 'cover', filter: 'none', crop: 'center', borderWidth: 0, borderColor: '#ffffff', shadow: false
    }, base, s));
    const decor = (tpl.decor || []).map((d) => Object.assign({
      type: 'sticker', rot: 0, color: '#ff4f86', font: 'pacifico'
    }, d));
    return normalizeCustomFrame({
      id: 'tpl-' + tpl.id,
      name: tpl.name,
      width: STRIP_W, height: STRIP_H,
      radius: tpl.radius ?? 22,
      slots,
      bgStyle: tpl.bgStyle,
      decor,
      date: tpl.date,
      caption: tpl.caption || null
    });
  }

  PB.Frames = {
    builtins,
    defaultSlots,
    labelForSlot,
    normalizeSlots,
    normalizeCustomFrame,
    compactPoses,
    poseCount,
    sidePoseCount,
    layoutPreset,
    normalizeBgStyle,
    normalizePhotoStyle,
    normalizeDecor,
    normalizeDate,
    normalizeCaption,
    dateStyleFrom,
    poseIdea,
    buildTemplateFrame,
    fontCss,
    MAX_POSES,
    MAX_SLOTS,
    MAX_DECOR,
    SLOT_SHAPES,
    SLOT_FITS,
    SLOT_CROPS,
    BG_PALETTES,
    BG_PATTERNS,
    DECOR_FONTS,
    DECOR_STICKERS,
    PHOTO_FILTERS,
    POSE_IDEAS,
    TEMPLATES,
    STRIP_W,
    STRIP_H,
    COL_X,
    ROW_Y,
    SLOT_W,
    SLOT_H
  };
})();
