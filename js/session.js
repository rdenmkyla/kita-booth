/*
 * kita·booth — alur sesi:
 *  masuk / keluar room -> kamera -> sesi 3 pose (countdown 5 detik, retake 1 pose)
 *  -> strip -> unduh / bagikan PNG. Pesan room cuma diterima dari pasangan yang sah
 *  (penyaringan ada di js/room.js; di sini validasi isi pesan).
 */
(function () {
  'use strict';

  const PB = window.PB;
  const U = PB.Util;
  const S = PB.State;
  const UI = PB.UI;
  const state = S.state;
  const $ = S.$;
  const sleep = U.sleep;
  const MAX_POSES = S.MAX_POSES;
  const FIXED_POSES = S.FIXED_POSES;
  const COUNTDOWN_SEC = S.COUNTDOWN_SEC;
  const emptyShots = S.emptyShots;

  /* ============================================================
   *  Masuk / keluar room
   * ============================================================ */
  async function createRoom() {
    const name = UI.validateName();
    if (!name) return;
    const local = S.localModeActive();
    UI.setBusy('create');
    try {
      const code = U.newRoomCode();
      const room = await PB.Room.open({ code, name, isHost: true, local });
      state.local = !!local;
      await enterRoom({ mode: 'room', room, role: 'host', name, local, code });
      if (local) {
        U.toast('Room lokal dibuat! Buka tab kedua di browser yang sama, lalu Gabung pakai kode ini.', 'info', 5200);
      }
    } catch (err) {
      UI.showRoomError(err);
    } finally {
      UI.setBusy(false);
    }
  }

  async function joinRoom() {
    const code = U.normalizeCode($('input-code').value) || UI.readInviteParam();
    if (code.length !== 8) {
      U.toast('Kode room harus 8 karakter, contoh: ABCD-2345', 'error');
      return;
    }
    const name = UI.validateName();
    if (!name) return;
    const local = S.localModeActive();
    UI.setBusy('join');
    try {
      const room = await PB.Room.open({ code, name, isHost: false, local });
      state.local = !!local;
      await enterRoom({ mode: 'room', room, role: 'guest', name, local, code });
      UI.clearInviteParamFromUrl();
      U.toast('Berhasil masuk room! Tunggu pembuat room mulai sesi ya.', 'success', 3200);
    } catch (err) {
      UI.showRoomError(err);
    } finally {
      UI.setBusy(false);
    }
  }

  async function startSolo() {
    const nameInput = $('input-name');
    const name = ((nameInput && nameInput.value) || '').trim().slice(0, 16) || 'Kamu';
    state.name = name;
    if (nameInput && nameInput.value.trim()) S.storageSet('pb-name', name);
    UI.setBusy('solo');
    try {
      await enterRoom({ mode: 'solo', room: null, role: 'host', name, local: false, code: '' });
    } catch (err) {
      U.toast('Gagal mulai mode solo: ' + (err.message || err), 'error');
    } finally {
      UI.setBusy(false);
    }
  }

  async function enterRoom({ mode, room, role, name, local, code }) {
    state.mode = mode;
    state.room = room || null;
    state.role = role;
    state.side = role === 'guest' ? 'b' : 'a';
    state.local = !!local;
    state.name = name;
    state.partner = null;
    state.syncedPartnerSid = null;
    state.lastFrameSyncSid = null;
    state.lastFrameSyncAt = 0;
    clearTimeout(state.syncTimer);
    state.syncTimer = null;
    state.phase = 'idle';
    state.sessionId = null;
    state.cancelFlag = false;
    state.stripDownloaded = false;
    state.poseIndex = -1;
    state.poseRunning = null;
    state.sessionPoses = 0;
    state.shots = emptyShots();
    state.retakeSel = null;
    state.retakeMode = false;
    state.retakeId = null;
    state.poseOption = FIXED_POSES;
    state.runtimeFrames.clear();
    state.incomingTransfers.clear();
    state.frameAckWaiters.clear();
    state.photoAckWaiters.clear();
    state.outgoingTransfer = null;
    state.outgoingFrameId = null;
    clearTimeout(state.frameReqTimer);
    state.frameReqTimer = null;
    state.cameraReady = false;
    state.facing = 'user';
    PB.Strip.clearPhotoCache();

    UI.showView('frame');

    // header
    const codeWrap = $('room-code-wrap');
    if (codeWrap) codeWrap.classList.toggle('hidden', mode !== 'room');
    if (mode === 'room') {
      const txt = $('room-code-text');
      if (txt) txt.textContent = U.formatCode(code);
    }

    // kalau tadi sempat pilih frame, pakai itu; sesuaikan sama mode (pasangan 2 kolom / solo 1 kolom)
    const preferred = state.preferredFrameId ? state.customFrames.find((f) => f.id === state.preferredFrameId) : null;
    state.activeFrame = S.modeFrame(preferred || S.defaultFrame());
    state.poseOption = FIXED_POSES;
    const dateToggle = $('toggle-date-frame');
    if (dateToggle) dateToggle.checked = state.dateOn;
    UI.setFrameStatus('');

    // pasang listener room (setelah state siap); abaikan event dari room lama yang sudah ditinggal
    if (state.room) {
      const roomRef = state.room;
      const isCurrent = () => state.room === roomRef && state.mode === 'room';
      state.room.on('message', (msg) => {
        if (!isCurrent()) return;
        handleMessage(msg).catch((e) => console.error('[kita-booth] handleMessage:', e));
      });
      state.room.on('partner', (p) => { if (isCurrent()) onPartnerChange(p); });
      state.room.on('status', (status) => {
        if (!isCurrent()) return;
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          U.toast('Koneksi room lagi goyang — lagi nyambung ulang…', 'info', 2800);
        }
      });
    }

    UI.updateMirrorUI();
    UI.updatePartnerUI();
    UI.updateStageHint();
    UI.updateDots();
    UI.updateControls();
    PB.Preview.refreshFrameGallery(); // render ulang thumbnail sesuai mode (pasangan / solo) + tandai pilihan
    PB.Preview.renderFramePreview();
    UI.updateFramePageControls();
    await renderStripPreview();

    // kalau host dan pasangan ternyata sudah masuk duluan
    if (state.room) onPartnerChange(state.room.partner || null);

    // tamu memberi tahu host "aku sudah siap" -> host mengirim frame + tanggal terbaru
    if (state.room && role === 'guest') {
      state.room.send({ type: 'hello', name }).catch(() => {});
    }

    await startCamera();
  }

  async function leaveRoom() {
    if (state.phase === 'running') {
      if (!confirm('Sesi masih jalan. Yakin mau keluar? Foto yang belum diunduh bakal hilang.')) return;
    } else if (S.hasAnyPhoto() && !state.stripDownloaded) {
      // sesi sudah selesai tapi strip belum pernah diunduh/dibagikan — jangan hilang diam-diam
      if (!confirm('Stripnya belum diunduh nih. Kalau keluar sekarang, foto sesi ini hilang.\nYakin keluar tetap?')) return;
    }
    state.cancelFlag = true;
    if (state.room && state.role === 'host' && state.sessionId) {
      state.room.send({ type: 'session-cancel', sessionId: state.sessionId }).catch(() => {});
    }
    state.sessionId = null;
    state.poseRunning = null;
    state.sessionPoses = 0;
    state.retakeSel = null;
    state.retakeMode = false;
    state.retakeId = null;
    state.poseOption = FIXED_POSES;
    state.phase = 'idle';
    clearTimeout(state.syncTimer);
    state.syncTimer = null;
    state.lastFrameSyncSid = null;
    state.lastFrameSyncAt = 0;
    $('countdown').classList.add('hidden');

    if (state.room) { try { state.room.leave(); } catch (e) { /* diam */ } }
    if (PB.RTC) PB.RTC.close();
    stopLiveLoop();
    state.room = null;
    state.partner = null;
    state.syncedPartnerSid = null;
    state.runtimeFrames.clear();
    state.incomingTransfers.clear();
    state.frameAckWaiters.clear();
    state.photoAckWaiters.clear();
    state.outgoingTransfer = null;
    state.outgoingFrameId = null;
    clearTimeout(state.frameReqTimer);
    state.frameReqTimer = null;

    state.shots = emptyShots();
    state.poseIndex = -1;
    state.poseOption = FIXED_POSES;
    state.activeFrame = S.modeFrame(S.defaultFrame());
    UI.setFrameStatus('');
    UI.setBusy(false);
    PB.Camera.stop();
    state.cameraReady = false;
    PB.Strip.clearPhotoCache();

    UI.showView('lobby');
    window.scrollTo(0, 0);
  }

  /* ============================================================
   *  Kamera
   * ============================================================ */
  async function startCamera() {
    const video = $('camera-video');
    const ph = $('cam-placeholder');
    const phText = $('cam-placeholder-text');
    state.cameraReady = false;
    UI.updateControls();
    if (ph) ph.classList.remove('hidden');
    if (phText) phText.textContent = 'Menyalakan kamera…';
    try {
      await PB.Camera.start(video, { facingMode: state.facing });
      state.cameraReady = true;
      state.facing = PB.Camera.getFacing();
      if (ph) ph.classList.add('hidden');
      if (PB.RTC) PB.RTC.setLocalStream(PB.Camera.getStream());
      UI.updateMirrorUI();
      UI.updateOverlay();
      UI.updateControls();
      UI.updateLivePreviewUI();
      syncLiveLoop();
    } catch (err) {
      state.cameraReady = false;
      UI.updateOverlay();
      if (ph) ph.classList.remove('hidden');
      const inApp = S.inAppBrowser();
      if (phText) {
        phText.textContent = inApp
          ? 'Kamera diblokir di browser dalam aplikasi ini. Ketuk menu ⋯ lalu pilih "Buka di browser" (Chrome/Safari), terus masuk lagi ke sini ya.'
          : ((err && err.message) || 'Kamera gagal dibuka. Ketuk buat coba lagi.');
      }
      U.toast(inApp
        ? 'Browser dalam aplikasi (Instagram/TikTok/Line dll) sering nggak ngasih akses kamera. Buka link ini di Chrome atau Safari ya.'
        : ((err && err.message) || 'Kamera gagal dibuka'), 'error', 5200);
    }
    UI.updateControls();
    UI.updateLiveCamUI();
  }

  async function switchCamera() {
    if (!state.cameraReady) { await startCamera(); return; }
    try {
      const facing = await PB.Camera.switchCamera($('camera-video'));
      state.facing = facing || PB.Camera.getFacing();
      if (PB.RTC) PB.RTC.setLocalStream(PB.Camera.getStream());
      UI.updateMirrorUI();
      UI.updateOverlay();
    } catch (err) {
      U.toast((err && err.message) || 'Gagal ganti kamera', 'error', 4000);
    }
  }

  /* ============================================================
   *  Preview strip (halaman sesi) + Live Video di dalam Frame
   * ============================================================ */
  let liveTimer = null;
  let liveRendering = false;
  let liveCanvas = null;

  function buildLiveVideos() {
    if (!state.livePreviewOn) return null;
    const onFrame = state.view === 'frame';
    if (!onFrame && state.view !== 'room') return null;
    if (!onFrame && state.phase === 'done' && !state.retakeMode) return null;
    const out = {};
    const mine = S.mySide();
    const localVid = onFrame ? ($('self-dock-video') || $('camera-video')) : $('camera-video');
    if (state.cameraReady && localVid && localVid.readyState >= 2 && (localVid.videoWidth || 0) > 0) {
      out[mine] = { video: localVid, mirror: !!state.mirror };
    }
    if (state.mode === 'room' && state.partner && PB.RTC) {
      const remoteVid = PB.RTC.getRemoteVideo();
      if (remoteVid) {
        const partnerSide = mine === 'a' ? 'b' : 'a';
        out[partnerSide] = { video: remoteVid, mirror: !!state.partnerMirror };
      }
    }
    return (out.a || out.b) ? out : null;
  }

  async function renderLiveTick() {
    if (liveRendering) return;
    const view = state.view;
    if (view !== 'room' && view !== 'frame') return;
    const liveVideos = buildLiveVideos();
    if (!liveVideos) return;
    liveRendering = true;
    try {
      if (!liveCanvas) liveCanvas = document.createElement('canvas');

      // Halaman Pilih Frame: live video masuk ke kotak-kotak frame yang lagi dipilih.
      if (view === 'frame') {
        const frame = state.activeFrame;
        const target = $('preview-strip-canvas');
        if (!frame || !target) return;
        const lw = 360;
        const lh = 900;
        if (liveCanvas.width !== lw || liveCanvas.height !== lh) {
          liveCanvas.width = lw;
          liveCanvas.height = lh;
        }
        await PB.Strip.render(liveCanvas, frame, PB.Preview.dummyShots(frame), {
          dateOn: state.dateOn,
          caption: S.currentCaption(),
          liveVideos,
          liveFirst: true
        });
        if (state.view !== 'frame') return;
        if (target.width !== lw || target.height !== lh) {
          target.width = lw;
          target.height = lh;
        }
        const ctx = target.getContext('2d');
        ctx.clearRect(0, 0, lw, lh);
        ctx.drawImage(liveCanvas, 0, 0);
        return;
      }

      const lw = Math.round(PB.Frames.STRIP_W / 2); // 540x1350 biar mulus & hemat baterai HP
      const lh = Math.round(PB.Frames.STRIP_H / 2);
      if (liveCanvas.width !== lw || liveCanvas.height !== lh) {
        liveCanvas.width = lw;
        liveCanvas.height = lh;
      }
      await PB.Strip.render(liveCanvas, state.activeFrame, state.shots, {
        dateOn: state.dateOn,
        caption: S.currentCaption(),
        liveVideos,
        highlight: state.retakeSel && !state.retakeMode ? state.retakeSel : null
      });
      if (state.view !== 'room') return;
      const target = $('strip-canvas');
      if (!target) return;
      if (target.width !== lw || target.height !== lh) {
        target.width = lw;
        target.height = lh;
      }
      const ctx = target.getContext('2d');
      ctx.clearRect(0, 0, lw, lh);
      ctx.drawImage(liveCanvas, 0, 0);
    } catch (e) {
      /* diam saat frame video belum siap */
    } finally {
      liveRendering = false;
    }
  }

  function stopLiveLoop() {
    if (liveTimer) {
      clearInterval(liveTimer);
      liveTimer = null;
    }
  }

  function liveLoopAllowed() {
    if (!state.livePreviewOn) return false;
    if (state.view === 'frame') {
      return !!state.mode && (state.cameraReady || !!(PB.RTC && PB.RTC.hasRemoteVideo && PB.RTC.hasRemoteVideo()));
    }
    if (state.view === 'room') return state.phase !== 'done' || state.retakeMode;
    return false;
  }

  function syncLiveLoop() {
    stopLiveLoop();
    if (!liveLoopAllowed()) return;
    const delay = state.view === 'frame' ? 80 : 60; // ~12 fps di Pilih Frame, ~16 fps di Sesi Foto
    liveTimer = setInterval(() => {
      if (!liveLoopAllowed()) {
        stopLiveLoop();
        return;
      }
      renderLiveTick();
    }, delay);
    renderLiveTick();
  }

  async function renderStripPreview() {
    if (!state.activeFrame) return;
    const seq = ++state.renderSeq;
    const liveVideos = state.view === 'room' ? buildLiveVideos() : null;
    const tmp = document.createElement('canvas');
    tmp.width = liveVideos ? Math.round(PB.Frames.STRIP_W / 2) : PB.Frames.STRIP_W;
    tmp.height = liveVideos ? Math.round(PB.Frames.STRIP_H / 2) : PB.Frames.STRIP_H;
    try {
      await PB.Strip.render(tmp, state.activeFrame, state.shots, {
        dateOn: state.dateOn,
        caption: S.currentCaption(),
        liveVideos,
        highlight: state.retakeSel && !state.retakeMode ? state.retakeSel : null
      });
    } catch (e) {
      console.warn('[kita-booth] render strip gagal:', e);
      return;
    }
    if (seq !== state.renderSeq) return;
    const target = $('strip-canvas');
    if (!target) return;
    if (target.width !== tmp.width || target.height !== tmp.height) {
      target.width = tmp.width;
      target.height = tmp.height;
    }
    const ctx = target.getContext('2d');
    ctx.clearRect(0, 0, target.width, target.height);
    ctx.drawImage(tmp, 0, 0);
    // denyut halus tiap preview di-render ulang (foto baru / pilih retake)
    if (!liveVideos) {
      target.classList.remove('updated');
      void target.offsetWidth;
      target.classList.add('updated');
    }
  }

  /* ============================================================
   *  Tanggal otomatis
   * ============================================================ */
  function applyDateOn(on, { broadcast = false } = {}) {
    state.dateOn = !!on;
    const t = $('toggle-date-frame');
    if (t) t.checked = state.dateOn;
    renderStripPreview();
    if (state.view === 'frame') PB.Preview.renderFramePreview();
    if (broadcast && state.mode === 'room' && state.room) {
      state.room.send({ type: 'date-toggle', on: state.dateOn }).catch(() => {});
    }
  }

  /* ============================================================
   *  Sesi foto (semua frame 3 pose, countdown 5 detik)
   * ============================================================ */
  function sfxBeep(freq, dur) { U.Sfx.beep(freq, dur); }
  function sfxShutter() { U.Sfx.shutter(); }

  async function runCountdown(sid, secOverride) {
    const el = $('countdown');
    if (!el) return;
    // selalu 5 detik buat semua pose & kedua sisi (biar tetap sinkron)
    const sec = COUNTDOWN_SEC;
    void secOverride;
    el.classList.remove('hidden');
    for (let n = sec; n >= 1; n--) {
      if (state.cancelFlag || state.sessionId !== sid) {
        el.classList.add('hidden');
        const e = new Error('cancelled');
        e.cancelled = true;
        throw e;
      }
      el.textContent = String(n);
      el.classList.remove('pop');
      void el.offsetWidth;
      el.classList.add('pop');
      sfxBeep(560 + (sec - n) * 70, 0.08);
      await sleep(1000); // 1 detik per angka → hitungan pas 5 detik
    }
    el.classList.add('hidden');
  }

  function doFlash() {
    const f = $('flash');
    if (!f) return;
    f.classList.remove('go');
    void f.offsetWidth;
    f.classList.add('go');
    setTimeout(() => f.classList.remove('go'), 520);
  }

  async function captureOne(mirror) {
    try {
      const dataUrl = await PB.Camera.capture({ mirror, width: 720, height: 960 });
      if (!dataUrl) throw new Error('Hasil foto kosong');
      return dataUrl;
    } catch (err) {
      throw new Error(err.message || 'Gagal mengambil foto');
    }
  }

  async function runBurstCapture(sid) {
    // burst dihapus: satu jepretan per pose (countdown 5 detik tetap di runPoseLocal)
    void sid;
    doFlash();
    sfxShutter();
    return await captureOne(state.mirror);
  }

  function publishShot(side, pose, dataUrl) {
    state.shots[side][pose] = dataUrl;
    state.shotRev[side][pose]++;
    renderStripPreview();
    UI.updateDots();
    UI.updateControls();
  }

  async function runPoseLocal(sid, pose, opts = {}) {
    const side = opts.side || S.mySide();
    const retake = !!opts.retake;
    if (state.shots[side][pose] && !retake) return;
    // sisi ini nggak punya kotak di pose tersebut -> nggak perlu motret
    if (!S.sideHasPose(side, pose)) return;
    if (!state.cameraReady || !PB.Camera.isRunning()) {
      throw new Error('Kamera belum siap — pose ini dilewati.');
    }
    await runCountdown(sid);
    if (state.cancelFlag || state.sessionId !== sid) {
      const e = new Error('cancelled');
      e.cancelled = true;
      throw e;
    }
    let dataUrl;
    try {
      dataUrl = await runBurstCapture(sid);
    } catch (err) {
      throw new Error(err.message || 'Gagal mengambil foto');
    }
    if (state.cancelFlag || state.sessionId !== sid) return;
    if (!dataUrl) return;
    publishShot(side, pose, dataUrl);
    if (state.mode === 'room') {
      PB.Transfer.sendPhotoReliable(sid, pose, side, dataUrl, retake).catch((e) => console.error('[kita-booth] sendPhoto:', e));
    }
  }

  function launchPose(sid, pose, opts = {}) {
    if (!opts.retake) {
      if (state.poseRunning === pose) return;
      state.poseRunning = pose;
    }
    runPoseLocal(sid, pose, opts)
      .catch((err) => {
        if (err && err.cancelled) return;
        U.toast(err && err.message ? err.message : 'Gagal mengambil foto', 'error', 4000);
      })
      .finally(() => {
        if (state.poseRunning === pose) state.poseRunning = null;
      });
  }

  async function waitPoseDone(sid, pose, needA, needB, timeoutMs) {
    const t0 = performance.now();
    while (performance.now() - t0 < timeoutMs) {
      if (state.cancelFlag || state.sessionId !== sid) return true;
      const aOk = !needA || !!state.shots.a[pose];
      const bOk = !needB || !!state.shots.b[pose];
      if (aOk && bOk) return true;
      await sleep(110);
    }
    return false;
  }

  async function hostLoop(sid) {
    const total = S.runningPoseTotal();
    for (let pose = 0; pose < total; pose++) {
      if (state.cancelFlag || state.sessionId !== sid) return;
      await sleep(700);
      if (state.cancelFlag || state.sessionId !== sid) return;

      state.poseIndex = pose;
      UI.updateDots();
      UI.updateStageHint();

      // tentukan sisi mana yang punya kotak di pose ini
      const partnerOnline = state.mode === 'room' && !!state.partner;
      const solo = state.mode === 'solo';
      const needA = solo ? (S.soloSide() === 'a' && S.sideHasPose('a', pose)) : S.sideHasPose('a', pose);
      const needB = solo
        ? (S.soloSide() === 'b' && S.sideHasPose('b', pose))
        : (partnerOnline && state.role === 'host' && S.sideHasPose('b', pose));
      if (state.mode === 'room' && partnerOnline) {
        await state.room.send({ type: 'pose', sessionId: sid, pose, total, needA, needB });
      }
      launchPose(sid, pose);

      const poseWait = COUNTDOWN_SEC * 1000 + 6000;
      const retryWait = 4500;
      let ok = await waitPoseDone(sid, pose, needA, needB, poseWait);
      if (!ok && state.sessionId === sid && !state.cancelFlag) {
        // minta kirim ulang foto pasangan yang belum masuk (kalau pasangan masih online)
        const stillNeedsB = needB && !!state.partner && !state.shots.b[pose];
        if (stillNeedsB) {
          await state.room.send({ type: 'need-photo', sessionId: sid, pose, side: 'b' });
          await waitPoseDone(sid, pose, needA, needB, retryWait);
        }
      }
      await sleep(450);
    }
    if (state.cancelFlag || state.sessionId !== sid) return;
    if (state.mode === 'room') {
      await state.room.send({ type: 'session-done', sessionId: sid });
    }
    await finishSession();
  }

  async function startSession() {
    if (state.phase === 'running') return;
    if (state.role === 'guest') return;
    if (state.view !== 'room') return;
    if (!state.cameraReady) { U.toast('Kamera belum siap.', 'error'); return; }
    if (state.mode === 'room' && !state.partner) return;

    U.Sfx.unlock();
    PB.Strip.clearPhotoCache();
    state.sessionId = U.uid(12);
    state.cancelFlag = false;
    state.phase = 'running';
    state.poseIndex = -1;
    state.poseRunning = null;
    state.retakeSel = null;
    state.retakeMode = false;
    state.retakeId = null;
    state.sessionPoses = S.currentPoseCount();
    state.photoAckWaiters.clear();
    state.shots = emptyShots();
    $('countdown').classList.add('hidden');
    UI.setFrameStatus(state.mode === 'room' && state.partner ? '' : ($('frame-status') ? $('frame-status').textContent : ''));

    UI.updateDots();
    UI.updateStageHint();
    UI.updateControls();
    syncLiveLoop();
    await renderStripPreview();

    const sid = state.sessionId;
    if (state.mode === 'room') {
      await state.room.send({ type: 'session-start', sessionId: sid, total: state.sessionPoses });
    }
    hostLoop(sid).catch((err) => {
      console.error('[kita-booth] hostLoop:', err);
      U.toast('Sesi berhenti karena error: ' + (err.message || err), 'error', 4500);
      finishSession().catch(() => {});
    });
  }

  async function cancelSession() {
    if (state.phase !== 'running' && !state.retakeMode) return;
    const sid = state.sessionId;
    state.cancelFlag = true;
    const wasRetake = state.retakeMode;
    state.retakeMode = false;
    state.retakeId = null;
    state.phase = 'idle';
    state.sessionId = null;
    state.poseIndex = -1;
    state.poseRunning = null;
    state.sessionPoses = 0;
    const cd = $('countdown');
    if (cd) cd.classList.add('hidden');
    if (state.mode === 'room' && state.room) {
      state.room.send({ type: 'session-cancel', sessionId: sid }).catch(() => {});
    }
    UI.updateDots();
    UI.updateStageHint();
    UI.updateControls();
    syncLiveLoop();
    await renderStripPreview();
    U.toast(wasRetake ? 'Retake dibatalkan.' : 'Sesi dibatalkan.', 'info', 2200);
  }

  async function finishSession() {
    if (state.view !== 'room') return;
    state.phase = 'done';
    state.retakeMode = false;
    state.retakeId = null;
    state.poseIndex = -1;
    state.poseRunning = null;
    const cd = $('countdown');
    if (cd) cd.classList.add('hidden');
    stopLiveLoop();
    UI.updateDots();
    UI.updateControls();
    UI.updateStageHint();
    await renderStripPreview();

    if (!S.hasAnyPhoto()) {
      U.toast('Sesi selesai, tapi belum ada foto yang masuk.', 'info', 3200);
      return;
    }
    if (state.mode === 'room') {
      const slots = S.activeSlots();
      const anyMissing = slots.some((s) => !state.shots[s.who] || !state.shots[s.who][s.pose]);
      if (anyMissing) {
        U.toast('Sesi selesai! Ada foto yang belum masuk — slotnya ditandai di strip.', 'info', 4600);
        return;
      }
    }
    if (state.mode === 'solo') {
      const solo = S.soloSide();
      const anyMissing = S.activeSlots().some((s) => s.who === solo && !state.shots[solo][s.pose]);
      if (anyMissing) {
        U.toast('Sesi selesai! Ada kotak yang belum kebagian foto — coba ulangi ya.', 'info', 4200);
        return;
      }
    }

    U.toast('Sesi selesai! Stripnya siap diunduh ✨', 'success', 3200);
  }

  /* ============================================================
   *  Unduh / bagikan strip
   * ============================================================ */
  async function renderStripToCanvas() {
    const tmp = document.createElement('canvas');
    tmp.width = PB.Frames.STRIP_W;
    tmp.height = PB.Frames.STRIP_H;
    await PB.Strip.render(tmp, state.activeFrame, state.shots, { dateOn: state.dateOn, caption: S.currentCaption() });
    return tmp;
  }

  async function downloadStrip() {
    if (!S.hasAnyPhoto()) {
      U.toast('Belum ada foto buat diunduh.', 'info');
      return;
    }
    try {
      const tmp = await renderStripToCanvas();
      const blob = await U.canvasToBlob(tmp, 'image/png');
      U.downloadBlob(blob, S.stripFilename());
      state.stripDownloaded = true;
      U.toast('Strip PNG terunduh 🎉', 'success', 2400);
    } catch (err) {
      console.error('[kita-booth] download:', err);
      U.toast('Gagal membuat file PNG: ' + (err.message || err), 'error');
    }
  }

  // Bagikan / simpan ke Galeri lewat Web Share API (HP), fallback unduh PNG.
  async function shareStrip() {
    if (!S.hasAnyPhoto()) {
      U.toast('Belum ada foto buat dibagikan.', 'info');
      return;
    }
    try {
      const tmp = await renderStripToCanvas();
      const blob = await U.canvasToBlob(tmp, 'image/png');
      const filename = S.stripFilename();
      const file = new File([blob], filename, { type: 'image/png' });
      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: 'kita·booth', text: 'Strip foto kita 💕' });
          state.stripDownloaded = true;
          U.toast('Strip dibagikan 🎉', 'success', 2200);
          return;
        } catch (err) {
          if (err && err.name === 'AbortError') return;
          console.warn('[kita-booth] share gagal, fallback unduh:', err);
        }
      }
      U.downloadBlob(blob, filename);
      state.stripDownloaded = true;
      U.toast('Browser ini belum support share langsung — PNG diunduh. Di HP, simpan ke Galeri dari folder Unduhan ya.', 'info', 4200);
    } catch (err) {
      console.error('[kita-booth] share:', err);
      U.toast('Gagal membagikan strip: ' + (err.message || err), 'error');
    }
  }

  /* ============================================================
   *  Retake 1 pose (setelah sesi selesai)
   * ============================================================ */
  function waitRetakeDone(sid, side, pose, revBefore, timeoutMs) {
    return new Promise((resolve) => {
      const t0 = performance.now();
      const tick = () => {
        if (state.cancelFlag || state.sessionId !== sid) { resolve(false); return; }
        if (state.shotRev[side][pose] > revBefore) { resolve(true); return; }
        if (performance.now() - t0 > timeoutMs) { resolve(false); return; }
        setTimeout(tick, 120);
      };
      tick();
    });
  }

  async function finishRetake(ok) {
    state.retakeMode = false;
    state.retakeId = null;
    state.cancelFlag = false;
    state.phase = state.view === 'room' ? 'done' : 'idle';
    state.sessionId = null;
    state.poseIndex = -1;
    state.poseRunning = null;
    const cd = $('countdown');
    if (cd) cd.classList.add('hidden');
    stopLiveLoop();
    UI.updateDots();
    UI.updateControls();
    UI.updateStageHint();
    await renderStripPreview();
    if (ok) U.toast('Pose berhasil diulang ✨', 'success', 2400);
    else U.toast('Pose belum berhasil diulang — coba lagi ya.', 'info', 2800);
  }

  async function startRetake() {
    if (state.phase === 'running' || state.retakeMode) return;
    const sel = state.retakeSel;
    if (!sel) return;
    const side = S.retakeShooter(sel.who);
    const mine = side === S.mySide();
    // kamera cuma perlu kalau yang diulang kotak kita sendiri; minta pasangan
    // mengulang kotaknya tetap bisa walau kamera kita belum siap
    if (mine && !state.cameraReady) { U.toast('Kamera belum siap.', 'error'); return; }
    if (state.mode === 'room' && !state.partner) { U.toast('Pasangan harus online buat ulangi pose di mode room.', 'info', 3000); return; }
    const pose = sel.pose;
    const slot = S.activeSlots().find((s) => s.who === side && s.pose === pose);
    if (!slot) { U.toast('Kotak itu nggak ada di frame aktif.', 'info', 2600); return; }

    U.Sfx.unlock();
    const revBefore = state.shotRev[side][pose];
    const rid = U.uid(12);
    state.sessionId = rid;
    state.cancelFlag = false;
    state.retakeMode = true;
    state.retakeId = rid;
    state.phase = 'running';
    state.poseIndex = pose;
    state.poseRunning = null;
    state.sessionPoses = S.currentPoseCount();
    state.photoAckWaiters.clear();
    syncLiveLoop();
    await renderStripPreview();
    UI.updateDots();
    UI.updateStageHint();
    UI.updateControls();

    const partnerOnline = state.mode === 'room' && !!state.partner;
    if (partnerOnline) {
      await state.room.send({ type: 'retake-start', sessionId: rid, pose, total: state.sessionPoses, side }).catch(() => {});
    }
    if (mine) {
      await runPoseLocal(rid, pose, { retake: true, side }).catch((err) => { if (!err.cancelled) U.toast(err.message || 'Gagal mengambil foto', 'error'); });
    } else {
      // sisi pasangan yang motret: kita cuma lihat hitungan mundur & tunggu foto barunya masuk
      await runCountdown(rid).catch(() => {});
    }
    if (state.cancelFlag || state.sessionId !== rid) {
      if (state.retakeMode) await finishRetake(false);
      return;
    }
    const ok = await waitRetakeDone(rid, side, pose, revBefore, COUNTDOWN_SEC * 1000 + 6000);
    if (state.cancelFlag || state.sessionId !== rid) {
      if (state.retakeMode) await finishRetake(false);
      return;
    }
    if (partnerOnline) await state.room.send({ type: 'retake-done', sessionId: rid, ok }).catch(() => {});
    await finishRetake(ok);
  }

  // Dipanggil di kedua sisi (pembuat room / pasangan) saat ada permintaan retake.
  function onRetakeStart(msg) {
    if (state.mode !== 'room') return;
    if (state.view === 'frame') UI.showPhotoPage();
    const pose = Number(msg.pose);
    if (!Number.isInteger(pose) || pose < 0 || pose >= MAX_POSES) return;
    const total = Number(msg.total);
    const side = msg.side === 'b' ? 'b' : (msg.side === 'a' ? 'a' : null);
    state.sessionId = msg.sessionId;
    state.cancelFlag = false;
    state.retakeMode = true;
    state.retakeId = msg.sessionId;
    state.phase = 'running';
    state.poseIndex = pose;
    state.poseRunning = null;
    state.sessionPoses = Number.isInteger(total) && total >= 1 && total <= MAX_POSES ? total : S.currentPoseCount();
    state.photoAckWaiters.clear();
    UI.updateDots();
    UI.updateStageHint();
    UI.updateControls();
    // permintaan retake dari pasangan: siapa yang motret ikut sisi kotaknya (A = host, B = tamu)
    const mine = S.retakeShooter(side) === S.mySide();
    const partnerName = state.partner ? state.partner.name : 'Pasangan';
    if (mine) {
      U.toast(`${partnerName} minta kamu mengulang pose ${pose + 1} — siap-siap!`, 'info', 3000);
      launchPose(state.sessionId, pose, { retake: true, side });
    } else {
      const actor = state.role === 'host' ? 'Kamu' : partnerName;
      U.toast(`${actor} mengulang pose ${pose + 1} — ikuti hitungan mundurnya!`, 'info', 2600);
      runCountdown(state.sessionId).catch(() => {});
    }
  }

  async function onRetakeDone(msg) {
    if (state.retakeMode && msg.sessionId === state.sessionId) {
      await finishRetake(msg.ok !== false);
    }
  }

  /* ============================================================
   *  Pesan masuk dari pasangan (sudah disaring & didekripsi room.js)
   * ============================================================ */
  async function onSessionStart(msg) {
    if (state.role !== 'guest') return;
    if (state.view === 'frame') UI.showPhotoPage();
    state.sessionId = msg.sessionId;
    state.gallerySessionId = msg.sessionId;
    state.stripSavedFor = null;
    state.cancelFlag = false;
    state.phase = 'running';
    state.poseIndex = -1;
    state.poseRunning = null;
    state.retakeMode = false;
    state.retakeId = null;
    state.retakeSel = null;
    const total = Number(msg.total);
    state.sessionPoses = Number.isInteger(total) && total >= 1 && total <= MAX_POSES ? total : S.currentPoseCount();
    state.photoAckWaiters.clear();
    state.shots = emptyShots();
    PB.Strip.clearPhotoCache();
    const cd = $('countdown');
    if (cd) cd.classList.add('hidden');
    UI.setFrameStatus('');
    UI.updateDots();
    UI.updateStageHint();
    UI.updateControls();
    await renderStripPreview();
  }

  async function onPose(msg) {
    if (state.role !== 'guest') return;
    if (state.view === 'frame') UI.showPhotoPage();
    const pose = Number(msg.pose);
    if (!Number.isInteger(pose) || pose < 0 || pose >= MAX_POSES) return;
    const total = Number(msg.total);
    if (msg.sessionId !== state.sessionId) {
      // session-start mungkin kelewat -> mulai dari sini
      state.sessionId = msg.sessionId;
      state.cancelFlag = false;
      state.phase = 'running';
      state.poseIndex = -1;
      state.poseRunning = null;
      state.retakeMode = false;
      state.retakeId = null;
      state.retakeSel = null;
      state.sessionPoses = Number.isInteger(total) && total >= 1 && total <= MAX_POSES ? total : S.currentPoseCount();
      state.photoAckWaiters.clear();
      state.shots = emptyShots();
      PB.Strip.clearPhotoCache();
      renderStripPreview();
    } else if (Number.isInteger(total) && total >= 1 && total <= MAX_POSES) {
      state.sessionPoses = total;
    }
    if (state.phase !== 'running') {
      state.phase = 'running';
      state.cancelFlag = false;
    }
    state.poseIndex = pose;
    UI.updateDots();
    UI.updateStageHint();
    UI.updateControls();
    launchPose(state.sessionId, pose);
  }

  // Di mode room, host cuma boleh menerima foto dari kolom B (pasangan) dan tamu cuma dari kolom A (host).
  function expectedRemoteSide() {
    return state.role === 'host' ? 'b' : 'a';
  }

  function onPhoto(msg) {
    if (msg.sessionId !== state.sessionId) return;
    const side = msg.side, pose = Number(msg.pose);
    if ((side !== 'a' && side !== 'b') || !Number.isInteger(pose) || pose < 0 || pose >= MAX_POSES) return;
    if (typeof msg.data !== 'string' || !msg.data.startsWith('data:image/')) return;
    if (state.mode !== 'room' || side !== expectedRemoteSide()) return;

    // selalu ack (biar pengirim berhenti retry)
    if (state.room) state.room.send({ type: 'photo-ack', sessionId: msg.sessionId, pose, side }).catch(() => {});
    if (!state.shots[side] || !state.shots[side][pose]) {
      state.shots[side][pose] = msg.data;
      state.shotRev[side][pose]++;
      renderStripPreview();
      UI.updateDots();
    }
  }

  // Terima foto hasil retake dari pasangan (selalu menimpa foto lama).
  function onPhotoReplace(msg) {
    if (msg.sessionId !== state.sessionId) return;
    const side = msg.side, pose = Number(msg.pose);
    if ((side !== 'a' && side !== 'b') || !Number.isInteger(pose) || pose < 0 || pose >= MAX_POSES) return;
    if (typeof msg.data !== 'string' || !msg.data.startsWith('data:image/')) return;
    if (state.mode !== 'room' || side !== expectedRemoteSide()) return;
    if (state.role === 'host' && !state.retakeMode) return; // replace cuma pas retake
    if (state.room) state.room.send({ type: 'photo-ack', sessionId: msg.sessionId, pose, side }).catch(() => {});
    state.shots[side][pose] = msg.data;
    state.shotRev[side][pose]++;
    renderStripPreview();
    UI.updateDots();
  }

  function onRemoteCancel(msg) {
    if (state.retakeMode && msg.sessionId === state.sessionId) {
      state.cancelFlag = true;
      finishRetake(false).catch(() => {});
      return;
    }
    if (state.role !== 'guest') return;
    state.cancelFlag = true;
    if (state.phase === 'running') state.phase = 'idle';
    state.sessionId = null;
    state.poseIndex = -1;
    state.poseRunning = null;
    state.sessionPoses = 0;
    const cd = $('countdown');
    if (cd) cd.classList.add('hidden');
    UI.updateDots();
    UI.updateStageHint();
    UI.updateControls();
    U.toast('Sesi dibatalkan pembuat room.', 'info', 3200);
  }

  async function handleMessage(msg) {
    if (!msg || typeof msg.type !== 'string') return;
    switch (msg.type) {
      case 'session-start': await onSessionStart(msg); break;
      case 'pose': await onPose(msg); break;
      case 'photo': onPhoto(msg); break;
      case 'photo-replace': onPhotoReplace(msg); break;
      case 'retake-start': onRetakeStart(msg); break;
      case 'retake-done': await onRetakeDone(msg); break;
      case 'photo-ack': {
        const entry = state.photoAckWaiters.get(`${msg.sessionId}:${msg.pose}:${msg.side}`);
        if (entry) entry.resolve();
        break;
      }
      case 'need-photo': {
        if (msg.sessionId === state.sessionId && msg.side === S.mySide()) {
          const data = state.shots[state.side] && state.shots[state.side][msg.pose];
          if (data) PB.Transfer.sendPhotoReliable(msg.sessionId, msg.pose, state.side, data, !!state.retakeMode).catch(() => {});
        }
        break;
      }
      case 'session-done': {
        if (state.role === 'guest' && msg.sessionId === state.sessionId) await finishSession();
        break;
      }
      case 'session-cancel': onRemoteCancel(msg); break;
      case 'hello': {
        // tamu bilang sudah siap -> host kirim frame + tanggal terbaru
        if (state.role === 'host' && state.mode === 'room' && state.partner) {
          clearTimeout(state.syncTimer);
          state.syncTimer = null;
          PB.Preview.hostSyncFrame(false);
        }
        break;
      }
      case 'frame-select': PB.Preview.onFrameSelect(msg); break;
      case 'date-toggle': if (!!msg.on !== state.dateOn) applyDateOn(!!msg.on, { broadcast: false }); break;
      case 'frame-start':
      case 'frame-chunk':
      case 'frame-end':
      case 'frame-ack': await PB.Transfer.handleFrameMessage(msg); break;
      case 'rtc-ready':
      case 'rtc-offer':
      case 'rtc-answer':
      case 'rtc-ice':
      case 'rtc-mirror':
        if (PB.RTC) await PB.RTC.handleSignal(msg);
        break;
      default: break;
    }
  }

  /* ============================================================
   *  Pasangan online / offline
   * ============================================================ */
  function onPartnerChange(partner) {
    const prev = state.partner;
    state.partner = partner || null;
    if (PB.RTC) PB.RTC.onPartnerChange(state.partner);
    UI.updatePartnerUI();
    UI.updateStageHint();
    UI.updateControls();
    UI.updateFramePageControls();

    if (state.mode !== 'room' || !state.room) return;

    if (state.role === 'host') {
      if (state.partner) {
        if (state.syncedPartnerSid !== state.partner.sid) {
          state.syncedPartnerSid = state.partner.sid;
          state.lastFrameSyncSid = null;
          state.lastFrameSyncAt = 0;
          // beri jeda sebentar biar tamu selesai pasang listener; kalau tamu mengirim "hello", langsung disinkronkan
          const sid = state.partner.sid;
          clearTimeout(state.syncTimer);
          state.syncTimer = setTimeout(() => {
            state.syncTimer = null;
            if (state.role === 'host' && state.partner && state.partner.sid === sid) PB.Preview.hostSyncFrame(false);
          }, 500);
          U.toast(`${state.partner.name} masuk room 🎉`, 'success', 2600);
        }
      } else {
        state.syncedPartnerSid = null;
        state.lastFrameSyncSid = null;
        clearTimeout(state.syncTimer);
        state.syncTimer = null;
        if (prev) U.toast('Pasangan keluar room. Tunggu dia gabung lagi ya.', 'info', 3600);
      }
    } else if (prev && !state.partner) {
      U.toast('Pembuat room terputus. Kalau sesi lagi jalan, fotomu tetap bisa diunduh.', 'error', 4600);
      if (state.phase === 'running') {
        state.cancelFlag = true;
        state.poseRunning = null;
        const cd = $('countdown');
        if (cd) cd.classList.add('hidden');
        finishSession().catch(() => {});
      }
    }
  }

  PB.Session = {
    createRoom, joinRoom, startSolo, enterRoom, leaveRoom, startCamera, switchCamera,
    renderStripPreview, getLiveVideos: buildLiveVideos, syncLiveLoop, stopLiveLoop, applyDateOn, startSession, cancelSession, finishSession,
    downloadStrip, shareStrip, startRetake, handleMessage, onPartnerChange
  };
})();
