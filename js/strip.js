/*
 * Mesin komposisi strip: background frame + 8 foto (2 orang x 4 pose) + tanggal.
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

  async function getBackground(frame, W, H) {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    if (frame.kind === 'builtin' && typeof frame.drawBg === 'function') {
      frame.drawBg(ctx, W, H);
      return canvas;
    }

    // custom: gambar background di-cover ke ukuran strip
    ctx.fillStyle = '#f6ece4';
    ctx.fillRect(0, 0, W, H);
    if (frame.bgBlob) {
      const bitmap = await U.decodeBlob(frame.bgBlob);
      const iw = bitmap.width || bitmap.naturalWidth;
      const ih = bitmap.height || bitmap.naturalHeight;
      const { sx, sy, sw, sh } = coverRect(iw, ih, W, H);
      ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, W, H);
    }
    return canvas;
  }

  function drawPhotoCover(ctx, img, x, y, w, h, radius) {
    ctx.save();
    U.roundRect(ctx, x, y, w, h, radius);
    ctx.clip();
    const iw = img.width || img.naturalWidth;
    const ih = img.height || img.naturalHeight;
    const { sx, sy, sw, sh } = coverRect(iw, ih, w, h);
    ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
    ctx.restore();
  }

  function drawPlaceholder(ctx, slot, x, y, w, h, radius, u) {
    ctx.save();
    U.roundRect(ctx, x, y, w, h, radius);
    ctx.fillStyle = 'rgba(255,255,255,0.82)';
    ctx.fill();

    const inset = 10 * u;
    ctx.setLineDash([10 * u, 8 * u]);
    ctx.lineWidth = Math.max(1, 3 * u);
    ctx.strokeStyle = 'rgba(214,120,150,0.55)';
    U.roundRect(ctx, x + inset, y + inset, w - inset * 2, h - inset * 2, Math.max(4 * u, radius - 6 * u));
    ctx.stroke();
    ctx.setLineDash([]);

    const cx = x + w / 2;
    const cy = y + h / 2;
    U.heartPath(ctx, cx, cy - 24 * u, 48 * u);
    ctx.fillStyle = 'rgba(240,140,170,0.78)';
    ctx.fill();

    ctx.fillStyle = '#b78294';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${Math.max(9, 34 * u)}px Quicksand, sans-serif`;
    ctx.fillText(F.labelForSlot(slot), cx, cy + 34 * u);
    ctx.restore();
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
          drawPhotoCover(ctx, img, x, y, w, h, radius);
          drawn = true;
        } catch (e) {
          drawn = false;
        }
      }
      if (!drawn) drawPlaceholder(ctx, slot, x, y, w, h, radius, u);
    }

    if (opts.dateOn !== false) {
      drawDate(ctx, frame, W, H, u, opts.dateStr || U.todayStamp());
    }
    return canvas;
  }

  async function exportPNG(canvas, filename) {
    const blob = await U.canvasToBlob(canvas, 'image/png');
    U.downloadBlob(blob, filename);
  }

  PB.Strip = { render, exportPNG, clearPhotoCache };
})();
