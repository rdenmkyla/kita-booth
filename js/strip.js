/*
 * Mesin komposisi strip: background frame (gambar upload / latar bawaan) + kotak foto
 * (bentuk, bingkai, filter, fit bebas) + stiker/teks + tanggal.
 * Semua digambar di browser pakai canvas; tidak ada upload ke server.
 */
(function () {
  'use strict';

  const PB = window.PB;
  const U = PB.Util;
  const F = PB.Frames;

  const photoCache = new Map();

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
  }

  function coverRect(iw, ih, w, h) {
    const sr = w / h;
    const ir = iw / ih;
    let sw, sh, sx, sy;
    if (ir > sr) {
      sh = ih;
      sw = sh * sr;
      sx = (iw - sw) / 2;
      sy = 0;
    } else {
      sw = iw;
      sh = sw / sr;
      sx = 0;
      sy = (ih - sh) / 2;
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

    const dark = pal.id === 'mono';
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
      ctx.globalAlpha = dark ? 0.10 : 0.16;
      for (let x = 0; x < W; x += step) ctx.fillRect(x, 0, bar, H);
      for (let y = 0; y < H; y += step) ctx.fillRect(0, y, W, bar);
    } else if (pat === 'grid') {
      ctx.strokeStyle = pal.accent;
      ctx.globalAlpha = dark ? 0.22 : 0.30;
      ctx.lineWidth = 2.5 * u;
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
    }
    ctx.restore();
  }

  async function getBackground(frame, W, H) {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    if (frame.kind === 'builtin' && typeof frame.drawBg === 'function') {
      frame.drawBg(ctx, W, H);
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

  function drawPhotoCover(ctx, img, slot, x, y, w, h, radius, u) {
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

    const iw = img.width || img.naturalWidth;
    const ih = img.height || img.naturalHeight;
    const filter = FILTER_CSS[slot.filter] || 'none';
    if (filter !== 'none') {
      try { ctx.filter = filter; } catch (e) { /* browser lama: tanpa filter */ }
    }
    if (fit === 'contain') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(fx, fy, fw, fh);
      const sc = Math.min(fw / iw, fh / ih);
      const dw = iw * sc, dh = ih * sc;
      ctx.drawImage(img, fx + (fw - dw) / 2, fy + (fh - dh) / 2, dw, dh);
    } else {
      const { sx, sy, sw, sh } = coverRect(iw, ih, fw, fh);
      ctx.drawImage(img, sx, sy, sw, sh, fx, fy, fw, fh);
    }
    ctx.restore();
  }

  function drawPlaceholder(ctx, slot, x, y, w, h, radius, u) {
    const shape = slot.shape || 'round';
    const bw = Math.max(0, (slot.borderWidth || 0) * u);
    ctx.save();
    clipShape(ctx, shape, x, y, w, h, radius);
    ctx.fillStyle = 'rgba(255,255,255,0.82)';
    ctx.fill();

    const inset = Math.max(3 * u, bw + 6 * u);
    ctx.save();
    clipShape(ctx, shape, x + inset, y + inset, w - inset * 2, h - inset * 2, Math.max(4 * u, radius - 6 * u));
    ctx.clip();
    ctx.setLineDash([10 * u, 8 * u]);
    ctx.lineWidth = Math.max(1, 3 * u);
    ctx.strokeStyle = 'rgba(214,120,150,0.55)';
    ctx.strokeRect(x + inset - 2, y + inset - 2, w - inset * 2 + 4, h - inset * 2 + 4);
    ctx.restore();

    const cx = x + w / 2;
    const cy = y + h / 2;
    const hs = Math.min(48 * u, w * 0.34);
    U.heartPath(ctx, cx, cy - hs * 0.5, hs);
    ctx.fillStyle = 'rgba(240,140,170,0.78)';
    ctx.fill();

    ctx.fillStyle = '#b78294';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${Math.max(9, Math.min(34 * u, w * 0.2))}px Quicksand, sans-serif`;
    ctx.fillText(F.labelForSlot(slot), cx, cy + hs * 0.7);
    ctx.restore();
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

  function drawDate(ctx, frame, W, H, u, dateStr) {
    const ds = frame.dateStyle || { family: 'Quicksand, sans-serif', weight: '700', style: '', size: 34, color: '#6b5560' };
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${ds.style || ''} ${ds.weight || '600'} ${(ds.size || 34) * u}px ${ds.family || 'Quicksand, sans-serif'}`.trim();
    ctx.fillStyle = ds.color || '#6b5560';
    ctx.fillText(dateStr, W / 2, (2666 / 2700) * H);
    ctx.restore();
  }

  /**
   * Render strip ke canvas.
   * @param {HTMLCanvasElement} canvas
   * @param {object} frame
   * @param {{a: Array<string|null>, b: Array<string|null>}} shots
   * @param {{dateOn?: boolean, dateStr?: string}} opts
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
      let drawn = false;
      if (data) {
        try {
          const img = await getPhoto(data);
          drawPhotoCover(ctx, img, slot, x, y, w, h, radius, u);
          drawn = true;
        } catch (e) {
          drawn = false;
        }
      }
      if (!drawn) drawPlaceholder(ctx, slot, x, y, w, h, radius, u);
    }

    drawDecor(ctx, frame.decor, W, H, u);

    if (opts.dateOn !== false) {
      drawDate(ctx, frame, W, H, u, opts.dateStr || U.todayStamp());
    }
    return canvas;
  }

  async function exportPNG(canvas, filename) {
    const blob = await U.canvasToBlob(canvas, 'image/png');
    U.downloadBlob(blob, filename);
  }

  PB.Strip = { render, exportPNG, clearPhotoCache, drawGeneratedBg, drawDecor };
})();
