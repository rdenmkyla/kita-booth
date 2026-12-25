/*
 * Kamera: akses webcam/HP via getUserMedia, preview, capture 3:4, kompres JPEG
 * sampai ukurannya aman di bawah batas payload Supabase (256 KB).
 */
(function () {
  'use strict';

  const PB = window.PB;
  const U = PB.Util;

  const MAX_DATAURL_CHARS = 195000; // base64 JPEG; total payload JSON tetap < 256 KB

  let stream = null;
  let videoEl = null;
  let currentFacing = 'user';

  function friendlyError(err) {
    const name = err && err.name;
    if (name === 'NotAllowedError' || name === 'SecurityError') return 'Izin kamera ditolak. Buka pengaturan browser → izinkan kamera, lalu coba lagi.';
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return 'Kamera nggak ketemu di perangkat ini.';
    if (name === 'NotReadableError' || name === 'TrackStartError') return 'Kamera lagi dipakai aplikasi lain. Tutup aplikasi itu dulu ya.';
    if (name === 'OverconstrainedError') return 'Kamera nggak mendukung resolusi yang diminta.';
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return 'Browser ini belum bisa akses kamera. Pakai Chrome/Safari terbaru lewat HTTPS (atau localhost).';
    }
    return 'Kamera gagal dibuka: ' + (err && err.message ? err.message : 'unknown error');
  }

  function stop() {
    if (stream) {
      try { stream.getTracks().forEach((t) => t.stop()); } catch (e) { /* diam */ }
      stream = null;
    }
    if (videoEl) {
      try { videoEl.srcObject = null; } catch (e) { /* diam */ }
    }
  }

  async function start(video, opts = {}) {
    if (!video) throw new Error('Elemen video tidak ada');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error(friendlyError({ name: 'Unsupported' }));
    }
    stop();
    videoEl = video;
    currentFacing = opts.facingMode || currentFacing || 'user';
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: currentFacing },
          width: { ideal: 1280 },
          height: { ideal: 960 }
        }
      });
    } catch (err) {
      // beberapa perangkat nggak suka constraint ideal -> coba paling sederhana
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      } catch (err2) {
        throw new Error(friendlyError(err2));
      }
    }
    videoEl.srcObject = stream;
    videoEl.muted = true;
    videoEl.playsInline = true;
    try { await videoEl.play(); } catch (e) { /* autoplay kadang perlu gesture; preview tetap muncul */ }
    try {
      const track = stream.getVideoTracks()[0];
      const settings = track && track.getSettings ? track.getSettings() : {};
      if (settings.facingMode) currentFacing = settings.facingMode;
    } catch (e) { /* diam */ }
    // tunggu metadata/video benar-benar siap
    const t0 = Date.now();
    while (!videoEl.videoWidth && Date.now() - t0 < 2500) {
      await U.sleep(60);
    }
    return currentFacing;
  }

  async function switchCamera(video) {
    const next = currentFacing === 'user' ? 'environment' : 'user';
    return start(video || videoEl, { facingMode: next });
  }

  function getFacing() { return currentFacing; }
  function getStream() { return stream; }
  function isRunning() { return !!(stream && stream.getVideoTracks().some((t) => t.readyState === 'live')); }

  function drawCapture(video, mirror, width, height) {
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh) throw new Error('Kamera belum siap, tunggu sebentar lalu coba lagi.');
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');

    // crop tengah ke rasio 3:4
    const targetRatio = width / height;
    let sw = vw, sh = vh, sx = 0, sy = 0;
    if (vw / vh > targetRatio) {
      sh = vh;
      sw = sh * targetRatio;
      sx = (vw - sw) / 2;
    } else {
      sw = vw;
      sh = sw / targetRatio;
      sy = (vh - sh) / 2;
    }

    ctx.save();
    if (mirror) {
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, width, height);
    ctx.restore();
    return canvas;
  }

  function encodeJPEG(canvas, quality) {
    return canvas.toDataURL('image/jpeg', quality);
  }

  /**
   * Ambil foto dari video. Return dataURL JPEG yang sudah dikompres
   * sampai panjang string <= MAX_DATAURL_CHARS.
   */
  async function capture(opts = {}) {
    if (!videoEl) throw new Error('Kamera belum dinyalakan');
    const mirror = opts.mirror !== false;
    let width = opts.width || 720;
    let height = opts.height || 960;
    let canvas = drawCapture(videoEl, mirror, width, height);

    let quality = 0.8;
    let dataUrl = encodeJPEG(canvas, quality);

    while (dataUrl.length > MAX_DATAURL_CHARS && quality > 0.42) {
      quality = Math.round((quality - 0.08) * 100) / 100;
      dataUrl = encodeJPEG(canvas, quality);
    }

    // masih kegedean? perkecil dimensi bertahap
    let guard = 0;
    while (dataUrl.length > MAX_DATAURL_CHARS && guard < 4) {
      guard++;
      width = Math.round(width * 0.82);
      height = Math.round(height * 0.82);
      canvas = drawCapture(videoEl, mirror, width, height);
      dataUrl = encodeJPEG(canvas, 0.62);
    }

    if (!dataUrl || dataUrl.length < 500) throw new Error('Hasil foto kosong, coba lagi.');
    return dataUrl;
  }

  PB.Camera = { start, stop, switchCamera, capture, getFacing, getStream, isRunning, friendlyError };
})();
