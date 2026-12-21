/* Utilitas kecil buat kita·booth */
(function () {
  'use strict';

  const PB = (window.PB = window.PB || {});

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

  function randChars(n, alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789') {
    const arr = new Uint32Array(n);
    crypto.getRandomValues(arr);
    let out = '';
    for (let i = 0; i < n; i++) out += alphabet[arr[i] % alphabet.length];
    return out;
  }

  function uid(len = 10) {
    return randChars(len);
  }

  function newRoomCode() {
    return randChars(8, CODE_ALPHABET);
  }

  function normalizeCode(str) {
    return String(str || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  }

  function formatCode(code) {
    const c = normalizeCode(code);
    return c.length > 4 ? c.slice(0, 4) + '-' + c.slice(4) : c;
  }

  function escapeHtml(str) {
    return String(str ?? '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
  }

  function todayStamp(d = new Date()) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}.${m}.${day}`;
  }

  /* ---------- canvas shapes ---------- */

  function roundRect(ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function heartPath(ctx, cx, cy, size) {
    const s = size / 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy + s * 0.92);
    ctx.bezierCurveTo(cx - s * 1.18, cy + s * 0.12, cx - s * 1.12, cy - s * 0.86, cx - s * 0.5, cy - s * 0.86);
    ctx.bezierCurveTo(cx - s * 0.16, cy - s * 0.86, cx, cy - s * 0.56, cx, cy - s * 0.36);
    ctx.bezierCurveTo(cx, cy - s * 0.56, cx + s * 0.16, cy - s * 0.86, cx + s * 0.5, cy - s * 0.86);
    ctx.bezierCurveTo(cx + s * 1.12, cy - s * 0.86, cx + s * 1.18, cy + s * 0.12, cx, cy + s * 0.92);
    ctx.closePath();
  }

  function sparklePath(ctx, cx, cy, r) {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const angle = (i * Math.PI) / 4 - Math.PI / 2;
      const rad = i % 2 === 0 ? r : r * 0.3;
      const x = cx + Math.cos(angle) * rad;
      const y = cy + Math.sin(angle) * rad;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  /* ---------- blob / image helpers ---------- */

  function blobToDataURL(blob) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = () => reject(fr.error || new Error('Gagal membaca file'));
      fr.readAsDataURL(blob);
    });
  }

  function dataURLToBlob(dataUrl) {
    const comma = dataUrl.indexOf(',');
    if (comma < 0) throw new Error('Data gambar tidak valid');
    const head = dataUrl.slice(0, comma);
    const body = dataUrl.slice(comma + 1);
    const mimeMatch = /data:([^;]+)/.exec(head);
    const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
    const bin = atob(body);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  const bitmapCache = new WeakMap();

  function decodeBlob(blob) {
    if (!blob) return Promise.reject(new Error('Gambar tidak ada'));
    if (bitmapCache.has(blob)) return bitmapCache.get(blob);
    const p = (async () => {
      if ('createImageBitmap' in window) {
        try {
          return await createImageBitmap(blob);
        } catch (e) { /* fallback ke Image */ }
      }
      return await new Promise((resolve, reject) => {
        const url = URL.createObjectURL(blob);
        const img = new Image();
        img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Gambar gagal dimuat')); };
        img.src = url;
      });
    })();
    bitmapCache.set(blob, p);
    p.catch(() => bitmapCache.delete(blob));
    return p;
  }

  function canvasToBlob(canvas, type = 'image/png', quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Gagal membuat gambar'))), type, quality);
    });
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  /* ---------- fonts ---------- */

  let fontsPromise = null;
  function ensureFonts() {
    if (fontsPromise) return fontsPromise;
    fontsPromise = (async () => {
      if (!document.fonts || !document.fonts.load) return;
      const loads = [
        '400 40px Pacifico',
        '400 40px Bungee',
        'italic 600 40px "Playfair Display"',
        '500 40px "Playfair Display"',
        '700 40px "Space Mono"',
        '400 40px Quicksand',
        '500 40px Quicksand',
        '600 40px Quicksand',
        '700 40px Quicksand'
      ];
      try {
        await Promise.allSettled(loads.map((f) => document.fonts.load(f, 'AaBbCc123')));
      } catch (e) { /* biarin, pakai fallback font */ }
    })();
    return fontsPromise;
  }

  /* ---------- toast ---------- */

  let toastTimer = null;
  function toast(message, type = 'info', ms = 3400) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = message;
    el.className = 'toast show ' + type;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = 'toast ' + type; }, ms);
  }

  /* ---------- clipboard ---------- */

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) { /* fallback di bawah */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (e) {
      return false;
    }
  }

  /* ---------- suara kecil (opsional, dibungkus try/catch) ---------- */

  const Sfx = (() => {
    let ctx = null;
    function ac() {
      if (!ctx) {
        try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { ctx = null; }
      }
      if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
      return ctx;
    }
    function tone(freq, dur, type = 'sine', vol = 0.05, delay = 0) {
      const c = ac();
      if (!c) return;
      try {
        const o = c.createOscillator();
        const g = c.createGain();
        o.type = type;
        o.frequency.value = freq;
        g.gain.value = 0;
        o.connect(g);
        g.connect(c.destination);
        const t = c.currentTime + delay;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(vol, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.start(t);
        o.stop(t + dur + 0.03);
      } catch (e) { /* diam */ }
    }
    return {
      beep(freq = 660, dur = 0.08) { tone(freq, dur, 'sine', 0.06); },
      shutter() { tone(1100, 0.05, 'triangle', 0.07); tone(520, 0.07, 'square', 0.025, 0.03); },
      unlock() { ac(); }
    };
  })();

  PB.Util = {
    $, $$, uid, newRoomCode, normalizeCode, formatCode, escapeHtml, sleep, clamp,
    todayStamp, roundRect, heartPath, sparklePath, blobToDataURL, dataURLToBlob,
    decodeBlob, canvasToBlob, downloadBlob, ensureFonts, toast, copyText, Sfx
  };
  // alias pendek buat modul lain
  PB.$ = $;
})();
