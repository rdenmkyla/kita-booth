/*
 * Mesin komposisi strip: background frame (gambar upload / latar bawaan) + kotak foto
 * (bentuk, bingkai, filter, fit, crop bebas) + stiker/teks + caption + tanggal.
 * Semua digambar di browser pakai canvas; tidak ada upload ke server.
 */
(function () {
  'use strict';

  const PB = window.PB;
  const U = PB.Util;
  const F = PB.Frames;

  const photoCache = new Map();
  let bgCache = null; // { key, canvas }

  function getPhoto(dataUrl) {
    if (photoCache.has(dataUrl)) return photoCache.get(dataUrl);
    const p = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Foto gagal dimuat'));
      img.src = dataUrl;
    });
    if (photoCache.size > 40) photoCache.clear();
    photoCache.set(dataUrl, p);
    p.catch(() => photoCache.delete(dataUrl));
    return p;
  }

  function clearPhotoCache() {
    photoCache.clear();
    bgCache = null;
  }

  function coverRect(iw, ih, w, h, posY = 0.5) {
    const sr = w / h;
    const ir = iw / ih;
    let sw, sh, sx, sy;
    if (ir > sr) {
      sh = ih;
      sw = sh * sr;
      sx = (iw - sw) * 0.5;
      sy = 0;
    } else {
      sw = iw;
      sh = sw / sr;
      sx = 0;
      sy = (ih - sh) * posY;
    }
    return { sx, sy, sw, sh };
  }

  /* ---------- background ---------- */

  function hashStr(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Latar bawaan buat frame custom tanpa upload gambar (palet gradasi + pola).
  function drawGeneratedBg(ctx, W, H, bg) {
    const pal = F.BG_PALETTES.find((p) => p.id === bg.palette) || F.BG_PALETTES[0];
    const pat = F.BG_PATTERNS.some((p) => p.id === bg.pattern) ? bg.pattern : 'dots';
    const u = W / 1080;
    const g = ctx.createLinearGradient(0, 0, W * 0.3, H);
    g.addColorStop(0, pal.from);
    g.addColorStop(1, pal.to);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    if (pat === 'none') return;

    const dark = pal.id === 'mono' || pal.id === 'neon' || pal.id === 'midnight';
    const rnd = mulberry(hashStr(pal.id + '|' + pat));
    ctx.save();

    if (pat === 'dots') {
      const step = 90 * u;
      ctx.fillStyle = dark ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.60)';
      for (let y = step / 2, row = 0; y < H + step; y += step, row++) {
        const off = row % 2 ? step / 2 : 0;
        for (let x = step / 2 + off; x < W + step; x += step) {
          ctx.beginPath();
          ctx.arc(x, y, 5.5 * u, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (pat === 'stripes') {
      ctx.translate(W / 2, H / 2);
      ctx.rotate(-0.52);
      ctx.fillStyle = dark ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.36)';
      const span = Math.hypot(W, H);
      for (let x = -span; x < span; x += 86 * u) ctx.fillRect(x, -span, 34 * u, span * 2);
    } else if (pat === 'gingham') {
      const step = 96 * u, bar = 34 * u;
      ctx.fillStyle = pal.accent;
      ctx.globalAlpha = dark ? 0.14 : 0.24;
      for (let x = 0; x < W; x += step) ctx.fillRect(x, 0, bar, H);
      for (let y = 0; y < H; y += step) ctx.fillRect(0, y, W, bar);
    } else if (pat === 'grid') {
      ctx.strokeStyle = pal.accent;
      ctx.globalAlpha = dark ? 0.30 : 0.42;
      ctx.lineWidth = 3 * u;
      const step = 72 * u;
      ctx.beginPath();
      for (let x = step; x < W; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
      for (let y = step; y < H; y += step) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
      ctx.stroke();
    } else if (pat === 'stars') {
      for (let i = 0; i < 46; i++) {
        const x = rnd() * W, y = rnd() * H, r = (8 + rnd() * 18) * u;
        ctx.globalAlpha = 0.55 + rnd() * 0.4;
        ctx.fillStyle = i % 3 === 0 ? pal.accent : (dark ? '#ffe9b0' : '#ffffff');
        U.sparklePath(ctx, x, y, r);
        ctx.fill();
      }
    } else if (pat === 'hearts') {
      for (let i = 0; i < 30; i++) {
        const x = rnd() * W, y = rnd() * H, s = (22 + rnd() * 34) * u;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate((rnd() - 0.5) * 0.9);
        ctx.globalAlpha = 0.35 + rnd() * 0.35;
        ctx.fillStyle = i % 2 ? pal.accent : (dark ? '#ffd7e3' : '#ffffff');
        U.heartPath(ctx, 0, 0, s);
        ctx.fill();
        ctx.restore();
      }
    } else if (pat === 'confetti') {
      const cols = [pal.accent, '#ffffff', '#ffd166', '#8ad7c1', '#b58cff', '#ff8fb0'];
      for (let i = 0; i < 95; i++) {
        const x = rnd() * W, y = rnd() * H;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rnd() * Math.PI);
        ctx.globalAlpha = 0.55 + rnd() * 0.35;
        ctx.fillStyle = cols[Math.floor(rnd() * cols.length)];
        if (i % 3 === 0) {
          ctx.beginPath();
          ctx.arc(0, 0, (5 + rnd() * 5) * u, 0, Math.PI * 2);
          ctx.fill();
        } else {
          const w = (10 + rnd() * 14) * u, h = (5 + rnd() * 6) * u;
          ctx.fillRect(-w / 2, -h / 2, w, h);
        }
        ctx.restore();
      }
    } else if (pat === 'checker') {
      const step = 72 * u;
      ctx.fillStyle = pal.accent;
      ctx.globalAlpha = dark ? 0.16 : 0.22;
      for (let y = 0, row = 0; y < H; y += step, row++) {
        for (let x = (row % 2) * step; x < W; x += step * 2) ctx.fillRect(x, y, step, step);
      }
    } else if (pat === 'bubbles') {
      for (let i = 0; i < 34; i++) {
        const x = rnd() * W, y = rnd() * H, r = (16 + rnd() * 44) * u;
        ctx.globalAlpha = 0.22 + rnd() * 0.3;
        ctx.strokeStyle = i % 2 ? pal.accent : (dark ? '#ffffff' : '#ffffff');
        ctx.lineWidth = (4 + rnd() * 4) * u;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x - r * 0.34, y - r * 0.34, r * 0.16, 0, Math.PI * 2);
        ctx.fillStyle = dark ? '#ffffff' : '#ffffff';
        ctx.fill();
      }
    } else if (pat === 'waves') {
      ctx.strokeStyle = pal.accent;
      ctx.globalAlpha = dark ? 0.32 : 0.44;
      ctx.lineWidth = 5 * u;
      ctx.lineCap = 'round';
      const amp = 16 * u, wl = 170 * u;
      for (let y = 60 * u; y < H + amp; y += 110 * u) {
        ctx.beginPath();
        for (let x = -wl; x <= W + wl; x += 8 * u) {
          const yy = y + Math.sin((x / wl) * Math.PI * 2 + (y * 0.01)) * amp;
          if (x === -wl) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
        }
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  async function getBackground(frame, W, H) {
    const slotSig = Array.isArray(frame.slots) ? frame.slots.map((s) => s.who + s.pose + s.x + s.y).join(',') : '';
    const bgKey = [frame.kind, frame.id, frame.updatedAt || '', W, H, slotSig].join('|');
    if (bgCache && bgCache.key === bgKey) return bgCache.canvas;

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    if (frame.kind === 'builtin' && typeof frame.drawBg === 'function') {
      // kirim daftar slot asli supaya mat/bingkai di latar bawaan pas dengan kotak fotonya
      // (3 pose pasangan ataupun 1 kolom solo)
      frame.drawBg(ctx, W, H, frame.slots);
      bgCache = { key: bgKey, canvas };
      return canvas;
    }

    // custom: gambar background di-cover ke ukuran strip, atau pakai latar bawaan
    ctx.fillStyle = '#f6ece4';
    ctx.fillRect(0, 0, W, H);
    if (frame.bgBlob) {
      const bitmap = await U.decodeBlob(frame.bgBlob);
      const iw = bitmap.width || bitmap.naturalWidth;
      const ih = bitmap.height || bitmap.naturalHeight;
      const { sx, sy, sw, sh } = coverRect(iw, ih, W, H);
      ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, W, H);
    } else {
      drawGeneratedBg(ctx, W, H, F.normalizeBgStyle(frame.bgStyle));
    }
    bgCache = { key: bgKey, canvas };
    return canvas;
  }

  /* ---------- bentuk & foto ---------- */

  // bentuk kotak foto: round = sudut membulat, rect = kotak tegas, circle = lingkaran, heart = hati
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

  const FILTER_CSS = {
    none: 'none',
    bw: 'grayscale(1) contrast(1.08)',
    warm: 'sepia(0.32) saturate(1.25) brightness(1.04)',
    cool: 'hue-rotate(-14deg) saturate(1.08) brightness(1.03)',
    pink: 'saturate(1.15) brightness(1.06) sepia(0.14) hue-rotate(-10deg)',
    vintage: 'sepia(0.5) contrast(0.94) brightness(1.04) saturate(0.85)',
    fade: 'contrast(0.88) brightness(1.08) saturate(0.8)',
    vivid: 'saturate(1.5) contrast(1.1) brightness(1.02)'
  };

  function filterCss(id) {
    return FILTER_CSS[id] || 'none';
  }

  function cropPos(slot) {
    if (slot.crop === 'top') return 0.08;
    if (slot.crop === 'bottom') return 0.92;
    return 0.5;
  }

  function drawPhotoCover(ctx, img, slot, x, y, w, h, radius, u, mirror = false) {
    const shape = slot.shape || 'round';
    const fit = slot.fit || 'cover';
    const bw = Math.max(0, (slot.borderWidth || 0) * u);
    const fx = x + bw, fy = y + bw;
    const fw = Math.max(1, w - bw * 2), fh = Math.max(1, h - bw * 2);
    const borderCol = slot.borderColor || '#ffffff';

    ctx.save();
    if (slot.shadow) {
      ctx.save();
      ctx.shadowColor = 'rgba(70,35,55,0.30)';
      ctx.shadowBlur = 18 * u;
      ctx.shadowOffsetY = 7 * u;
      clipShape(ctx, shape, x, y, w, h, radius);
      ctx.fillStyle = bw > 0 ? borderCol : '#ffffff';
      ctx.fill();
      ctx.restore();
    }
    if (bw > 0) {
      clipShape(ctx, shape, x, y, w, h, radius);
      ctx.fillStyle = borderCol;
      ctx.fill();
    }
    clipShape(ctx, shape, fx, fy, fw, fh, Math.max(0, radius - bw));
    ctx.clip();

    const iw = img.videoWidth || img.width || img.naturalWidth;
    const ih = img.videoHeight || img.height || img.naturalHeight;
    if (!iw || !ih) { ctx.restore(); return; }
    const filter = filterCss(slot.filter);
    if (filter !== 'none') {
      try { ctx.filter = filter; } catch (e) { /* browser lama: tanpa filter */ }
    }
    if (mirror) {
      ctx.translate(fx + fw / 2, fy + fh / 2);
      ctx.scale(-1, 1);
      ctx.translate(-(fx + fw / 2), -(fy + fh / 2));
    }
    if (fit === 'contain') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(fx, fy, fw, fh);
      const sc = Math.min(fw / iw, fh / ih);
      const dw = iw * sc, dh = ih * sc;
      ctx.drawImage(img, fx + (fw - dw) / 2, fy + (fh - dh) / 2, dw, dh);
    } else {
      const { sx, sy, sw, sh } = coverRect(iw, ih, fw, fh, cropPos(slot));
      ctx.drawImage(img, sx, sy, sw, sh, fx, fy, fw, fh);
    }
    ctx.restore();
  }

  function drawPlaceholder(ctx, slot, x, y, w, h, radius, u, opts = {}) {
    // Kotak kosong HARUS terlihat batasnya di semua background terang
    // (dulu putih 0.82 di atas putih = hilang). Isi krem lembut + garis putus lebih tegas,
    // hati kecil di tengah. Ini cuma placeholder — foto asli tidak berubah sama sekali.
    const shape = slot.shape || 'round';
    const bw = Math.max(0, (slot.borderWidth || 0) * u);
    ctx.save();
    clipShape(ctx, shape, x, y, w, h, radius);
    ctx.fillStyle = '#fff3f6';
    ctx.fill();

    const inset = Math.max(4 * u, bw + 8 * u);
    ctx.save();
    clipShape(ctx, shape, x + inset, y + inset, w - inset * 2, h - inset * 2, Math.max(4 * u, radius - 6 * u));
    ctx.clip();
    ctx.setLineDash([12 * u, 9 * u]);
    ctx.lineWidth = Math.max(1.5, 4 * u);
    ctx.strokeStyle = 'rgba(190,90,125,0.75)';
    ctx.strokeRect(x + inset - 2, y + inset - 2, w - inset * 2 + 4, h - inset * 2 + 4);
    ctx.restore();

    // hati kecil di tengah biar langsung ketauan "kotaknya kosong, foto di sini"
    const cx = x + w / 2, cy = y + h / 2;
    const hs = Math.min(44 * u, w * 0.26);
    U.heartPath(ctx, cx, cy - hs * 0.42, hs);
    ctx.fillStyle = 'rgba(216,110,150,0.55)';
    ctx.fill();

    // Penanda kolom di pojok kiri atas kotak: A = kamu (kiri), B = pasangan (kanan).
    // Berada DI DALAM kotak jadi langsung ketauan posisinya tanpa nebak-nebak.
    // Thumbnail galeri (opts.noBadge) sengaja polos — badge-nya kekecilan di sana & bikin rame.
    if (!opts.noBadge) drawSlotBadge(ctx, slot, x, y, u, true);
    ctx.restore();
  }

  /* Badge kecil "A1".."B3" di pojok kiri atas kotak foto (placeholder strip).
   * opts.big: pakai ukuran besar buat preview Pilih Frame — di sana badge HARUS kebaca
   * jelas dari jauh, bukan titik kecil. opts.corner: 'tr' buat overlay kamera
   * (pojok kanan atas, jauh dari pill status di kiri atas). */
  function drawSlotBadge(ctx, slot, x, y, u, solid, opts = {}) {
    const label = F.labelForSlot(slot);
    const isB = slot.who === 'b';
    const fs = opts.big
      ? Math.max(26, Math.min(150 * u, 96))
      : Math.max(11, Math.min(46 * u, 60));
    ctx.save();
    ctx.font = `800 ${fs}px Quicksand, sans-serif`;
    const tw = ctx.measureText(label).width;
    const pw = tw + fs * 1.1, ph = fs * 1.45;
    const inset = fs * 0.45;
    const px = opts.corner === 'tr' && opts.boxW ? x + opts.boxW - pw - inset : x + inset;
    const py = y + inset;
    U.roundRect(ctx, px, py, pw, ph, ph / 2);
    ctx.fillStyle = solid
      ? (isB ? '#7c6cf0' : '#ff4f86')
      : (isB ? 'rgba(124,108,240,0.92)' : 'rgba(255,79,134,0.92)');
    ctx.fill();
    ctx.lineWidth = Math.max(1.2, 2.4 * u);
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, px + pw / 2, py + ph / 2 + 1);
    ctx.restore();
    return { label, px, py, pw, ph };
  }

  /* ---------- stiker & teks ---------- */

  function drawDecor(ctx, decor, W, H, u) {
    if (!Array.isArray(decor) || !decor.length) return;
    for (const d of decor) {
      const size = (d.size || 96) * u;
      ctx.save();
      ctx.translate(d.x * W, d.y * H);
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
    }
  }

  function drawDate(ctx, frame, W, H, u, dateStr, opts = {}) {
    const ds = frame.dateStyle || { family: 'Quicksand, sans-serif', weight: '700', style: '', size: 34, color: '#6b5560' };
    const y = opts.y != null ? opts.y : 2666;
    const scale = opts.scale != null ? opts.scale : 1;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${ds.style || ''} ${ds.weight || '600'} ${(ds.size || 34) * scale * u}px ${ds.family || 'Quicksand, sans-serif'}`.trim();
    ctx.fillStyle = ds.color || '#6b5560';
    ctx.fillText(dateStr, W / 2, (y / 2700) * H);
    ctx.restore();
  }

  function drawCaption(ctx, cap, W, H, u, y) {
    if (!cap || !cap.text) return;
    const c = F.normalizeCaption(cap);
    if (!c.text) return;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = F.fontCss(c.font, (c.size || 30) * u);
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(1.5, c.size * u * 0.14);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.strokeText(c.text, W / 2, (y / 2700) * H);
    ctx.fillStyle = c.color || '#8a5a6e';
    ctx.fillText(c.text, W / 2, (y / 2700) * H);
    ctx.restore();
  }

  function captionBand(cap) {
    // posisi (dalam koordinat design 1080x2700): caption di atas tanggal kalau dua-duanya tampil
    const hasCap = !!(cap && cap.text);
    return { hasCap, captionY: 2622, dateY: 2672 };
  }

  /**
   * Render strip ke canvas.
   * @param {HTMLCanvasElement} canvas
   * @param {object} frame
   * @param {{a: Array<string|null>, b: Array<string|null>}} shots
   * @param {{dateOn?: boolean, dateStr?: string, caption?: object, highlight?: {who:string,pose:number}}} opts
   */
  async function render(canvas, frame, shots, opts = {}) {
    if (!frame) throw new Error('Frame belum dipilih');
    await U.ensureFonts();

    const W = canvas.width;
    const H = canvas.height;
    const u = W / 1080;
    const ctx = canvas.getContext('2d');

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.restore();

    const bg = await getBackground(frame, W, H);
    ctx.drawImage(bg, 0, 0);

    const radius = Math.max(0, (frame.radius ?? 22) * u);
    const s = shots || { a: [], b: [] };

    for (const slot of frame.slots) {
      const x = slot.x * W;
      const y = slot.y * H;
      const w = slot.w * W;
      const h = slot.h * H;
      const data = s[slot.who] && s[slot.who][slot.pose];
      const lv = opts.liveVideos && opts.liveVideos[slot.who];
      const liveReady = !!(lv && lv.video && lv.video.readyState >= 2 && (lv.video.videoWidth || 0) > 0);
      const tryLive = () => {
        if (!liveReady) return false;
        try {
          drawPhotoCover(ctx, lv.video, slot, x, y, w, h, radius, u, !!lv.mirror);
          return true;
        } catch (e) {
          return false;
        }
      };
      const tryPhoto = async () => {
        if (!data) return false;
        try {
          const img = await getPhoto(data);
          drawPhotoCover(ctx, img, slot, x, y, w, h, radius, u);
          return true;
        } catch (e) {
          return false;
        }
      };
      let drawn = false;
      if (opts.liveFirst) {
        // preview di halaman Pilih Frame: utamakan video live, dummy jadi cadangan
        drawn = tryLive();
        if (!drawn) drawn = await tryPhoto();
      } else {
        drawn = await tryPhoto();
        if (!drawn) drawn = tryLive();
      }
      if (!drawn) drawPlaceholder(ctx, slot, x, y, w, h, radius, u, { noBadge: !!opts.noBadge || !!opts.thumb });
    }

    drawDecor(ctx, frame.decor, W, H, u);

    const cap = frame.caption || opts.caption;
    const band = captionBand(cap);
    const showDate = opts.dateOn !== false;
    if (band.hasCap) drawCaption(ctx, cap, W, H, u, band.captionY);
    if (showDate) {
      const hideOnStrip = opts.dateOn === false;
      drawDate(ctx, frame, W, H, u, opts.dateStr || U.todayStamp(), {
        y: band.hasCap && !hideOnStrip ? band.dateY : 2666,
        scale: band.hasCap && !hideOnStrip ? 0.82 : 1
      });
    }

    // sorotan kotak (dipakai buat retake di layar)
    if (opts.highlight) {
      const hs = frame.slots.find((x) => x.who === opts.highlight.who && x.pose === opts.highlight.pose);
      if (hs) {
        const x = hs.x * W, y = hs.y * H, w = hs.w * W, h = hs.h * H;
        ctx.save();
        traceShape(ctx, hs.shape || 'round', x + 6 * u, y + 6 * u, w - 12 * u, h - 12 * u, radius);
        ctx.setLineDash([22 * u, 14 * u]);
        ctx.lineWidth = 10 * u;
        ctx.strokeStyle = 'rgba(255,255,255,0.95)';
        ctx.stroke();
        ctx.strokeStyle = '#ff2e7a';
        ctx.lineWidth = 6 * u;
        ctx.stroke();
        ctx.restore();
      }
    }
    return canvas;
  }

  function traceShape(ctx, shape, x, y, w, h, r) {
    clipShape(ctx, shape, x, y, w, h, r);
  }

  /**
   * Overlay panduan live di atas video kamera: bentuk & bingkai kotak yang lagi difoto.
   * Kanvas overlay berukuran 3:4 (sesuai area foto), digambar di tengah cam-frame.
   */
  function drawLiveOverlay(canvas, frame, slot, opts = {}) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    if (!slot) return;
    const u = W / 1080;
    const pad = 4 * u + Math.min(W, H) * 0.045;
    const x = pad, y = pad, w = W - pad * 2, h = H - pad * 2;
    const shape = slot.shape || 'round';
    const radius = Math.max(0, (frame.radius ?? 22) * u);
    const bw = Math.max(2, (slot.borderWidth || 0) * u);

    // area di luar kotak panduan = TIDAK masuk foto -> gelapkan sedikit biar jelas batasnya
    // (pola crop-guide aplikasi kamera). Di HP kotak 3:4 hampir penuh, efeknya nyaris tak terasa.
    ctx.save();
    ctx.fillStyle = 'rgba(30,15,25,0.28)';
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.rect(x, y, w, h);
    ctx.fill('evenodd');
    ctx.restore();

    ctx.save();
    // garis luar: bayangan gelap + putih + warna bingkai
    traceShape(ctx, shape, x, y, w, h, radius);
    ctx.lineWidth = Math.max(10, bw + 12) * 1.1;
    ctx.strokeStyle = 'rgba(30,15,25,0.35)';
    ctx.stroke();
    traceShape(ctx, shape, x, y, w, h, radius);
    ctx.lineWidth = Math.max(8, bw + 8);
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.stroke();
    if (bw > 0) {
      traceShape(ctx, shape, x, y, w, h, radius);
      ctx.lineWidth = Math.max(4, bw);
      ctx.strokeStyle = slot.borderColor || '#ffffff';
      ctx.stroke();
    }
    // label kolom di pojok KANAN atas kotak panduan (A pink / B ungu) — pill status ada di kiri atas,
    // jadi badge tidak pernah ketutup lagi. Ukuran normal (bukan big) biar tidak mendominasi layar.
    drawSlotBadge(ctx, slot, x, y, u, true, { corner: 'tr', boxW: w });
    ctx.restore();
  }

  async function exportPNG(canvas, filename) {
    const blob = await U.canvasToBlob(canvas, 'image/png');
    U.downloadBlob(blob, filename);
  }

  PB.Strip = {
    render, exportPNG, clearPhotoCache, drawGeneratedBg, drawDecor, drawLiveOverlay,
    drawPhotoCover, traceShape, getBackground, filterCss, captionBand, drawSlotBadge
  };
})();
