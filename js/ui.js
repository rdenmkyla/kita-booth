/*
 * kita·booth — UI murni: pindah tampilan, status lobby/room, overlay kamera,
 * tombol & hint, tautan undangan. Nggak nyimpen alur sesi (itu di session.js).
 */
(function () {
  'use strict';

  const PB = window.PB;
  const U = PB.Util;
  const S = PB.State;
  const state = S.state;
  const $ = S.$;
  const MAX_POSES = S.MAX_POSES;

  /* ============================================================
   *  Overlay panduan kamera (kotak 3:4 di tengah, persis area foto)
   * ============================================================ */
  // Overlay panduan kamera = persis area foto yang diambil capture (crop tengah 3:4
  // di PB.Camera.drawCapture). Pola crop-guide aplikasi kamera: kotak 3:4 terbesar yang
  // muat di tengah cam-frame, selalu di tengah — di desktop maupun HP.
  //   ow = min(fw, fh * 3/4), oh = ow * 4/3
  // Di luar kotak itu TIDAK masuk foto (drawLiveOverlay menggelapkannya).
  function layoutOverlayCanvas() {
    const camFrame = $('cam-frame');
    const canvas = $('cam-overlay');
    if (!camFrame || !canvas) return;
    const fw = camFrame.clientWidth, fh = camFrame.clientHeight;
    if (!fw || !fh) return;
    const ow = Math.floor(Math.min(fw, fh * (3 / 4)));
    const oh = Math.floor(ow * (4 / 3));
    if (canvas.width !== ow || canvas.height !== oh) { canvas.width = ow; canvas.height = oh; }
    canvas.style.width = ow + 'px';
    canvas.style.height = oh + 'px';
    canvas.style.left = Math.round((fw - ow) / 2) + 'px';
    canvas.style.top = Math.round((fh - oh) / 2) + 'px';
  }

  function updateOverlay() {
    const canvas = $('cam-overlay');
    if (!canvas) return;
    // overlay panduan selalu nyala di halaman sesi foto (biar posisi pas di tengah)
    const on = state.cameraReady && state.view === 'room' && !!state.activeFrame;
    canvas.classList.toggle('hidden', !on);
    if (!on) return;
    try {
      layoutOverlayCanvas();
      PB.Strip.drawLiveOverlay(canvas, state.activeFrame, S.overlaySlot());
    } catch (e) { /* diam */ }
  }

  // posisi overlay & badge preview ikut berubah kalau ukuran jendela berubah
  window.addEventListener('resize', () => {
    if (state.view === 'room' && state.cameraReady) updateOverlay();
    if (state.view === 'frame' && state.activeFrame) PB.Preview.layoutBadges(state.activeFrame);
  });

  function setFrameStatus(text) {
    const el = $('frame-status');
    if (el) el.textContent = text || '';
  }

  /* ============================================================
   *  Lobby
   * ============================================================ */
  function updateConfigUI() {
    const ready = PB.isConfigReady();
    const note = $('config-note');
    if (!note) return;
    if (state.forceLocal) {
      note.textContent = 'Mode coba di perangkat ini saja: room cuma nyambung antar 2 tab browser yang sama.';
      note.className = 'hint warn';
    } else if (ready) {
      // kalimat privasi cuma ada SATU di lobby (di .sub), jangan diulang di sini
      note.textContent = 'Room online siap ✨ — berdua bisa foto dari tempat berbeda.';
      note.className = 'hint ok';
    } else {
      note.textContent = 'Sekarang room jalan di perangkat ini saja (2 tab browser yang sama). Mode Solo selalu bisa dipakai.';
      note.className = 'hint warn';
    }
  }

  function validateName() {
    const input = $('input-name');
    const name = ((input && input.value) || '').trim().slice(0, 16);
    if (!name) {
      U.toast('Isi nama panggilan dulu ya.', 'info');
      if (input) input.focus();
      return null;
    }
    state.name = name;
    S.storageSet('pb-name', name);
    return name;
  }

  function setBusy(busy, which) {
    const btnCreate = $('btn-create-room');
    const btnJoin = $('btn-join-room');
    const btnSolo = $('btn-solo');
    if (!btnCreate) return;
    [btnCreate, btnJoin, btnSolo].forEach((b) => { if (b) b.disabled = !!busy; });
    btnCreate.textContent = busy === 'create' ? 'Membuat room… 📷' : 'Buat Room 📷';
    btnJoin.textContent = busy === 'join' ? 'Gabung…' : 'Gabung';
  }

  // Latar hati melayang di halaman awal (dekoratif, cuma di lobby).
  // Elemen & animasinya CSS; di sini cuma diisi hati SVG dengan posisi/kecepatan beda-beda.
  function initHearts() {
    const bg = document.querySelector('#view-lobby .hearts-bg');
    if (!bg || bg.childElementCount) return;
    const hearts = [
      { x: 4, s: 20, d: 15, delay: -2, dx: 28, c: '#ffb3c9', o: .55 },
      { x: 10, s: 34, d: 19, delay: -11, dx: -34, c: '#ff9fbd', o: .42 },
      { x: 17, s: 14, d: 13, delay: -6, dx: 22, c: '#d9c2ff', o: .6 },
      { x: 24, s: 26, d: 17, delay: -14, dx: -26, c: '#ffc4d8', o: .5 },
      { x: 31, s: 16, d: 12, delay: -3, dx: 30, c: '#ff8fb0', o: .38 },
      { x: 39, s: 40, d: 22, delay: -17, dx: 36, c: '#ffd0e0', o: .5 },
      { x: 46, s: 18, d: 14, delay: -9, dx: -24, c: '#ffb3c9', o: .55 },
      { x: 53, s: 28, d: 18, delay: -1, dx: 32, c: '#e4d4ff', o: .5 },
      { x: 60, s: 15, d: 12, delay: -7, dx: -20, c: '#ff9fbd', o: .5 },
      { x: 67, s: 36, d: 20, delay: -13, dx: 40, c: '#ffbcd2', o: .45 },
      { x: 74, s: 20, d: 15, delay: -5, dx: -28, c: '#d9c2ff', o: .55 },
      { x: 81, s: 30, d: 17, delay: -16, dx: 30, c: '#ffc4d8', o: .5 },
      { x: 88, s: 16, d: 13, delay: -8, dx: -22, c: '#ff8fb0', o: .45 },
      { x: 94, s: 26, d: 19, delay: -12, dx: -32, c: '#ffb3c9', o: .5 },
      { x: 14, s: 24, d: 21, delay: -19, dx: 34, c: '#ffd0e0', o: .42 },
      { x: 71, s: 14, d: 11, delay: -4, dx: 24, c: '#ffe0ea', o: .7 }
    ];
    const svg = '<svg viewBox="0 0 32 29.6" aria-hidden="true" focusable="false"><path fill="currentColor" d="M23.6,0c-3.4,0-6.3,2.7-7.6,5.6C14.7,2.7,11.8,0,8.4,0C3.8,0,0,3.8,0,8.4c0,9.4,9.5,11.9,16,21.2c6.1-9.3,16-12.1,16-21.2C32,3.8,28.2,0,23.6,0z"/></svg>';
    for (const h of hearts) {
      const w = document.createElement('span');
      w.className = 'heart-float';
      w.style.setProperty('--x', h.x + '%');
      w.style.setProperty('--s', h.s + 'px');
      w.style.setProperty('--d', h.d + 's');
      w.style.setProperty('--delay', h.delay + 's');
      w.style.setProperty('--dx', h.dx + 'px');
      w.style.setProperty('--sway', (2 + (h.s % 5) * 0.25).toFixed(2) + 's');
      w.style.setProperty('--c', h.c);
      w.style.setProperty('--o', String(h.o));
      w.innerHTML = svg;
      bg.appendChild(w);
    }
  }

  /* ============================================================
   *  Pindah tampilan
   * ============================================================ */
  function showView(name) {
    state.view = name;
    const lobby = $('view-lobby');
    const frame = $('view-frame');
    const room = $('view-room');
    if (lobby) lobby.classList.toggle('hidden', name !== 'lobby');
    if (frame) frame.classList.toggle('hidden', name !== 'frame');
    if (room) room.classList.toggle('hidden', name !== 'room');
    document.body.dataset.view = name;
    // animasi masuk halus buat tampilan yang baru dibuka
    const active = name === 'lobby' ? lobby : (name === 'frame' ? frame : room);
    if (active) {
      active.classList.remove('enter');
      void active.offsetWidth;
      active.classList.add('enter');
    }
    if (name !== 'lobby') window.scrollTo({ top: 0, behavior: 'smooth' });
    updateLiveCamUI();
  }

  function showFramePage() {
    showView('frame');
    PB.Preview.mountGallery();
    PB.Preview.renderFramePreview();
    updateFramePageControls();
    updateLivePreviewUI();
    if (PB.Session && PB.Session.syncLiveLoop) PB.Session.syncLiveLoop();
  }

  function showPhotoPage() {
    showView('room');
    updateLivePreviewUI();
    if (PB.Session && PB.Session.syncLiveLoop) PB.Session.syncLiveLoop();
    if (state.cameraReady) { updateOverlay(); updateControls(); }
  }

  function updateFramePageControls() {
    const btn = $('btn-to-photo');
    const waitEl = $('frame-wait');
    const pvWait = $('pv-wait');
    const codeWrap = $('frame-room-code-wrap');
    const codeText = $('frame-room-code-text');
    if (codeWrap) codeWrap.classList.toggle('hidden', state.mode !== 'room' || !state.room);
    if (codeText && state.room) codeText.textContent = U.formatCode(state.room.code);
    const ready = state.mode === 'solo' || (state.mode === 'room' && !!state.partner);
    const toPhotoText = ready ? 'Lanjut Foto →' : 'Menunggu pasangan…';
    if (btn) {
      btn.disabled = !ready || state.phase === 'running';
      btn.textContent = toPhotoText;
    }
    // Bar bawah HP: tombol yang sama, cuma diposisikan ulang (bukan CTA kedua)
    const stickyBtn = $('btn-to-photo-sticky');
    const stickyName = $('sticky-frame-name');
    const stickyBar = $('frame-stickybar');
    if (stickyBtn) {
      stickyBtn.disabled = !ready || state.phase === 'running';
      stickyBtn.textContent = toPhotoText;
    }
    if (stickyName && state.activeFrame) stickyName.textContent = state.activeFrame.name;
    if (stickyBar) stickyBar.classList.toggle('hidden', state.view !== 'frame' || state.mode == null);
    if (waitEl) waitEl.classList.toggle('hidden', ready);
    if (pvWait) pvWait.classList.toggle('hidden', ready);
    const nameEl = $('stage-frame-name');
    if (nameEl && state.activeFrame) nameEl.textContent = state.activeFrame.name;
  }

  function showRoomError(err) {
    console.warn('[kita-booth] room error:', err);
    const code = err && err.code;
    if (code === 'room-full') {
      U.toast('Room sudah penuh — maksimal 2 orang (kamu & pasangan). Minta pembuat room bikin room baru buat sesi berikutnya ya.', 'error', 5600);
    } else if (code === 'not-found') {
      U.toast('Room nggak ketemu. Pastikan pembuat room masih membuka room-nya dan kodenya benar ya.', 'error', 4600);
    } else if (code === 'join-timeout') {
      U.toast('Belum bisa masuk room. Tunggu sebentar lalu coba Gabung lagi ya.', 'error', 4600);
    } else if (code === 'connect-timeout' || code === 'connect-failed') {
      U.toast('Layanan room lagi tidak bisa dihubungi. Coba lagi sebentar ya — kalau masih gagal, muat ulang halaman lalu coba lagi.', 'error', 6000);
    } else if (code === 'room-locked') {
      U.toast('Room online lagi dikunci buat keamanan, tapi pengaturan keamanannya belum lengkap. Lihat README bagian Keamanan ya.', 'error', 6000);
    } else if (code === 'no-config') {
      U.toast('Room online belum siap di perangkat ini. Coba Mode Solo dulu ya.', 'error', 4000);
    } else {
      U.toast('Gagal membuka room: ' + (err && err.message ? err.message : err), 'error', 5000);
    }
  }

  /* ============================================================
   *  Panel UI: status, hint, dots, tombol
   * ============================================================ */
  function updateMirrorUI() {
    const video = $('camera-video');
    if (video) video.classList.toggle('mirrored', state.mirror);
    const btn = $('btn-mirror');
    if (btn) {
      btn.textContent = state.mirror ? 'Mirror: ON' : 'Mirror: OFF';
      btn.setAttribute('aria-pressed', state.mirror ? 'true' : 'false');
    }
    updateLiveCamUI();
  }

  function updatePartnerUI() {
    const badge = $('status-partner');
    const text = $('status-text');
    if (!badge || !text) return;
    badge.classList.remove('ok', 'wait', 'off', 'solo');
    if (state.mode === 'solo') {
      badge.classList.add('solo');
      text.textContent = 'Mode solo';
    } else if (state.partner) {
      badge.classList.add('ok');
      text.textContent = 'Terhubung · ' + state.partner.name;
    } else if (state.role === 'host') {
      badge.classList.add('wait');
      text.textContent = state.local ? 'Mode lokal · menunggu pasangan…' : 'Menunggu pasangan…';
    } else {
      badge.classList.add('off');
      text.textContent = 'Pembuat room terputus';
    }
    updateLiveCamUI();
  }

  function updateStageHint() {
    const el = $('stage-hint');
    if (!el) return;
    let txt;
    if (state.phase === 'running') {
      const total = S.runningPoseTotal();
      const n = state.poseIndex >= 0 && state.poseIndex < total ? state.poseIndex + 1 : '…';
      txt = `Pose ${n}/${total} — ikuti hitungan mundur, jangan lupa senyum 😊`;
    } else if (state.phase === 'done') {
      txt = S.hasAnyPhoto()
        ? 'Selesai! Unduh atau bagikan stripnya, ulangi pose tertentu lewat preview, atau mulai sesi baru.'
        : 'Sesi selesai, tapi belum ada foto yang masuk. Coba lagi ya.';
    } else if (state.mode === 'solo') {
      txt = 'Mode solo: posisikan dirimu di kotak panduan, lalu tekan Mulai.';
    } else if (state.role === 'host') {
      txt = state.partner
        ? `Siap! Tekan "Mulai ${S.currentPoseCount()} Pose" — kamu & ${state.partner.name} bakal hitung mundur bareng.`
        : 'Bagikan kode room ke pasangan. Sesi bisa dimulai setelah dia masuk.';
    } else {
      txt = state.partner
        ? `Tunggu ${state.partner.name} (pembuat room) mulai sesi, lalu ikuti hitungan mundur.`
        : 'Tunggu pembuat room mulai sesi.';
    }
    el.textContent = txt;
  }

  function updateDots() {
    const wrap = $('pose-dots');
    if (!wrap) return;
    wrap.innerHTML = '';
    const total = (state.phase === 'running' || state.retakeMode) ? S.runningPoseTotal() : S.currentPoseCount();
    const activePose = state.retakeMode && state.retakeSel ? state.retakeSel.pose : state.poseIndex;
    for (let i = 0; i < total; i++) {
      const d = document.createElement('span');
      d.className = 'dot';
      const done = S.poseDone(i) || (state.role !== 'guest' && state.phase === 'done' && state.poseIndex > i);
      if (done) d.classList.add('done');
      if ((state.phase === 'running' || state.retakeMode) && activePose === i) d.classList.add('active');
      d.title = `Pose ${i + 1}`;
      wrap.appendChild(d);
    }
  }

  function updateControls() {
    const startBtn = $('btn-start');
    const cancelBtn = $('btn-cancel');
    const dlBtn = $('btn-download');
    if (!startBtn) return;
    const running = state.phase === 'running';
    if (cancelBtn) cancelBtn.classList.toggle('hidden', !(running && state.role !== 'guest'));

    startBtn.classList.remove('disabled-look');
    if (running) {
      startBtn.disabled = true;
      startBtn.textContent = 'Sesi berjalan…';
    } else if (state.role === 'guest') {
      startBtn.disabled = true;
      startBtn.textContent = state.partner ? `Tunggu ${state.partner.name} mulai…` : 'Tunggu pembuat room…';
    } else if (state.mode === 'room' && !state.partner) {
      startBtn.disabled = true;
      startBtn.textContent = 'Tunggu pasangan masuk…';
    } else if (!state.cameraReady) {
      startBtn.disabled = true;
      startBtn.textContent = 'Kamera belum siap';
    } else {
      startBtn.disabled = false;
      const total = S.currentPoseCount();
      startBtn.textContent = state.phase === 'done' ? `Ulangi ${total} Pose` : `Mulai ${total} Pose`;
    }

    if (dlBtn) dlBtn.disabled = running || !S.hasAnyPhoto();
    const shareBtn = $('btn-share');
    if (shareBtn) shareBtn.disabled = running || !S.hasAnyPhoto();

    // retake: muncul setelah sesi selesai & ada foto
    const retakeBar = $('retake-bar');
    const canRetake = state.phase === 'done' && !running && S.hasAnyPhoto() && !state.retakeMode;
    if (retakeBar) retakeBar.classList.toggle('hidden', !canRetake);
    const retakeBtn = $('btn-retake');
    if (retakeBtn) {
      const sel = state.retakeSel;
      retakeBtn.disabled = !canRetake || !sel || (state.mode === 'room' && !state.partner);
      retakeBtn.textContent = sel ? `↻ Ulangi pose ${sel.pose + 1}` : '↻ Ulangi pose terpilih';
    }
    const retakeHint = $('retake-hint');
    if (retakeHint && canRetake) {
      const sel = state.retakeSel;
      if (!sel) retakeHint.textContent = 'Klik kotak di preview strip buat pilih pose yang mau diulang.';
      else if (state.mode === 'room' && !state.partner) retakeHint.textContent = 'Tunggu pasangan online lagi buat ngulang pose.';
      else if (state.mode === 'solo') retakeHint.textContent = `Pose ${sel.pose + 1} dipilih — tekan tombol buat ulang.`;
      else retakeHint.textContent = sel.mine
        ? `Pose ${sel.pose + 1} dipilih — tekan tombol buat ulang (kamu yang motret).`
        : `Pose ${sel.pose + 1} dipilih — pasanganmu yang bakal motret ulang, kamu ikut hitung mundur.`;
    }

    const switchBtn = $('btn-switch-cam');
    if (switchBtn) switchBtn.disabled = !state.cameraReady;
    const mirrorBtn = $('btn-mirror');
    if (mirrorBtn) mirrorBtn.disabled = !state.cameraReady;
    const changeBtn = $('btn-change-frame');
    if (changeBtn) changeBtn.disabled = running;
    const stageName = $('stage-frame-name');
    if (stageName && state.activeFrame) stageName.textContent = state.activeFrame.name;
    updateOverlay();
  }

  /* ============================================================
   *  Link undangan room (?room=KODE)
   * ============================================================ */
  function roomInviteLink(code) {
    const clean = U.normalizeCode(code);
    const url = new URL(location.pathname, location.origin);
    url.searchParams.set('room', clean);
    return url.toString();
  }

  function readInviteParam() {
    try {
      const code = U.normalizeCode(new URLSearchParams(location.search).get('room') || '');
      return code.length === 8 ? code : '';
    } catch (e) { return ''; }
  }

  function prefillInviteFromUrl() {
    const code = readInviteParam();
    if (!code) return;
    const input = $('input-code');
    if (input && !input.value.trim()) {
      input.value = U.formatCode(code);
    }
  }

  function clearInviteParamFromUrl() {
    try {
      const url = new URL(location.href);
      if (url.searchParams.has('room')) {
        url.searchParams.delete('room');
        history.replaceState({}, '', url.toString());
      }
    } catch (e) { /* diam */ }
  }

  // Kamera live yang selalu kelihatan:
  //  - #live-dock di halaman Pilih Frame (kamu + pasangan)
  //  - #partner-pip di pojok kamera halaman Sesi Foto (pasangan)
  function updateLiveCamUI() {
    const dock = $('live-dock');
    if (dock) {
      const inFrame = state.view === 'frame' && !!state.mode;
      dock.classList.toggle('hidden', !inFrame);

      const selfTile = $('dock-self');
      const selfVid = $('self-dock-video');
      const selfEmpty = $('dock-self-empty');
      const stream = state.cameraReady && PB.Camera ? PB.Camera.getStream() : null;
      const selfLive = !!(stream && stream.getVideoTracks && stream.getVideoTracks().some((t) => t && t.readyState === 'live'));
      if (selfVid) {
        if (selfLive) {
          if (selfVid.srcObject !== stream) {
            selfVid.srcObject = stream;
            try {
              const p = selfVid.play();
              if (p && typeof p.catch === 'function') p.catch(() => {});
            } catch (e) { /* diam */ }
          }
        } else if (selfVid.srcObject) {
          try { selfVid.srcObject = null; } catch (e) { /* diam */ }
        }
        selfVid.classList.toggle('mirrored', !!state.mirror);
      }
      if (selfTile) selfTile.classList.toggle('is-live', selfLive);
      if (selfEmpty) selfEmpty.textContent = state.cameraReady ? 'Kamera mati' : 'Menyalakan kamera…';

      const partnerTile = $('dock-partner');
      const partnerRoom = state.mode === 'room';
      if (partnerTile) partnerTile.classList.toggle('hidden', !partnerRoom);
      const partnerLive = partnerRoom && !!(PB.RTC && PB.RTC.hasRemoteVideo && PB.RTC.hasRemoteVideo());
      if (partnerTile) partnerTile.classList.toggle('is-live', partnerLive);
      const partnerVid = $('partner-dock-video');
      if (partnerVid) partnerVid.classList.toggle('mirrored', !!state.partnerMirror);
      const partnerName = $('dock-partner-name');
      if (partnerName) partnerName.textContent = state.partner ? state.partner.name : 'Pasangan';
      const partnerEmpty = $('dock-partner-empty');
      if (partnerEmpty) {
        if (partnerLive) partnerEmpty.textContent = '';
        else if (!state.partner) partnerEmpty.textContent = 'Menunggu pasangan…';
        else if (state.rtcStatus === 'failed' || state.rtcStatus === 'unavailable') partnerEmpty.textContent = 'Video tidak tersedia';
        else partnerEmpty.textContent = 'Menyambungkan…';
      }
    }

    const pip = $('partner-pip');
    if (pip) {
      const showPip = state.view === 'room' && state.mode === 'room' && !!state.partner;
      pip.classList.toggle('hidden', !showPip);
      const remoteLive = showPip && !!(PB.RTC && PB.RTC.hasRemoteVideo && PB.RTC.hasRemoteVideo());
      pip.classList.toggle('is-live', remoteLive);
      const pipVid = $('partner-video');
      if (pipVid) pipVid.classList.toggle('mirrored', !!state.partnerMirror);
      const pipName = $('partner-pip-name');
      if (pipName) pipName.textContent = state.partner ? state.partner.name : 'Pasangan';
      const pipEmpty = $('partner-pip-empty');
      if (pipEmpty) {
        if (remoteLive) pipEmpty.textContent = '';
        else if (state.rtcStatus === 'failed' || state.rtcStatus === 'unavailable') pipEmpty.textContent = 'Video nggak tersedia';
        else pipEmpty.textContent = 'Menyambungkan…';
      }
    }
  }

  function updateLivePreviewUI() {
    const btn = $('btn-live-preview');
    if (btn) {
      btn.textContent = state.livePreviewOn ? 'Live: ON' : 'Live: OFF';
      btn.classList.toggle('active', !!state.livePreviewOn);
      btn.setAttribute('aria-pressed', state.livePreviewOn ? 'true' : 'false');
    }
    const statusEl = $('rtc-status');
    if (statusEl) {
      if (!state.livePreviewOn) {
        statusEl.textContent = '1080 × 2700 px';
      } else if (state.mode === 'solo') {
        statusEl.textContent = state.cameraReady ? 'Live preview aktif' : '1080 × 2700 px';
      } else if (!state.partner) {
        statusEl.textContent = 'Menunggu pasangan…';
      } else if (state.rtcStatus === 'connected') {
        statusEl.textContent = 'Video pasangan aktif ✨';
      } else if (state.rtcStatus === 'connecting') {
        statusEl.textContent = 'Menghubungkan video pasangan…';
      } else if (state.rtcStatus === 'failed' || state.rtcStatus === 'unavailable') {
        statusEl.textContent = 'Video pasangan tidak tersedia (foto tetap jalan)';
      } else {
        statusEl.textContent = '1080 × 2700 px';
      }
    }
    updateLiveCamUI();
  }

  PB.UI = {
    layoutOverlayCanvas, updateOverlay, setFrameStatus, updateConfigUI, validateName, setBusy,
    initHearts, showView, showFramePage, showPhotoPage, updateFramePageControls, showRoomError,
    updateMirrorUI, updatePartnerUI, updateStageHint, updateDots, updateControls, updateLiveCamUI, updateLivePreviewUI,
    roomInviteLink, readInviteParam, prefillInviteFromUrl, clearInviteParamFromUrl
  };
})();
