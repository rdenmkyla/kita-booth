/*
 * kita·booth — alur utama (ramping):
 * lobby -> pilih frame (preview hasil + saat foto, jumlah pose 1..6) -> sesi foto
 * (overlay tengah, countdown 5 detik, retake 1 pose) -> strip -> unduh/bagikan PNG.
 */
(function () {
  'use strict';

  const PB = window.PB;
  const U = PB.Util;
  const $ = (id) => document.getElementById(id);
  const sleep = U.sleep;
  const MAX_POSES = PB.Frames.MAX_POSES || 8;
  const COUNTDOWN_SEC = 5; // selalu 5 detik buat semua pose & kedua sisi
  const emptyShots = () => ({ a: new Array(MAX_POSES).fill(null), b: new Array(MAX_POSES).fill(null) });

  const state = {
    view: 'lobby',        // 'lobby' | 'frame' | 'room'
    mode: null,          // 'solo' | 'room'
    room: null,
    role: null,          // 'host' | 'guest'
    side: 'a',           // 'a' = pembuat room (kiri), 'b' = pasangan (kanan)
    name: '',
    partner: null,
    syncedPartnerSid: null,
    syncTimer: null,
    lastFrameSyncSid: null,
    lastFrameSyncAt: 0,
    preferredFrameId: null,
    activeFrame: null,
    dateOn: true,
    mirror: true,
    cameraReady: false,
    facing: 'user',
    phase: 'idle',       // 'idle' | 'running' | 'done'
    sessionId: null,
    cancelFlag: false,
    poseIndex: -1,
    poseRunning: null,
    sessionPoses: 0,
    shots: emptyShots(),
    poseOption: 0,       // jumlah pose terpilih di halaman Pilih Frame (0 = bawaan frame)
    pvTab: 'hasil',      // 'hasil' | 'saat'
    retakeSel: null,     // { who, pose } kotak yang dipilih buat diulang
    retakeMode: false,
    retakeId: null,
    shotRev: { a: new Array(MAX_POSES).fill(0), b: new Array(MAX_POSES).fill(0) },
    customFrames: [],
    runtimeFrames: new Map(),
    incomingTransfers: new Map(),
    outgoingTransfer: null,
    outgoingFrameId: null,
    frameReqTimer: null,
    frameAckWaiters: new Map(),
    photoAckWaiters: new Map(),
    renderSeq: 0,
    pickerSeq: 0,
    previewSeq: 0,
    frameGallery: null,
    forceLocal: new URLSearchParams(location.search).has('local'),
    soloBoth: false,
    soloBothStep: 'a'
  };

  /* ============================================================
   *  Helper kecil
   * ============================================================ */
  const builtinById = (id) => PB.Frames.builtins.find((f) => f.id === id);
  const defaultFrame = () => PB.Frames.builtins[0];
  const frameKey = (f) => (f ? (f.kind || 'custom') + ':' + f.id : '');
  const hasAnyPhoto = () => [...state.shots.a, ...state.shots.b].some(Boolean);
  const activeSlots = () => (state.activeFrame && Array.isArray(state.activeFrame.slots) ? state.activeFrame.slots : []);
  const sideHasPose = (who, pose) => activeSlots().some((s) => s.who === who && s.pose === pose);
  // di mode solo, fotomu masuk sisi yang punya kotak (biasanya A; kalau frame cuma punya kotak B, pakai B)
  function soloSide() {
    const slots = activeSlots();
    const a = slots.filter((s) => s.who === 'a').length;
    const b = slots.filter((s) => s.who === 'b').length;
    return a === 0 && b > 0 ? 'b' : 'a';
  }
  // solo "dua kolom": satu orang motret semua kotak (A lalu B tiap pose)
  function soloBothActive() {
    if (state.mode !== 'solo' || !state.soloBoth) return false;
    const slots = activeSlots();
    return slots.some((s) => s.who === 'a') && slots.some((s) => s.who === 'b');
  }
  const mySide = () => (state.mode === 'solo' ? soloSide() : state.side);
  // di mode online, host selalu motret kotak A dan tamu selalu motret kotak B
  const retakeShooter = (who) => (state.mode === 'solo' ? (soloBothActive() ? who : soloSide()) : who);
  function poseDone(i) {
    const slots = activeSlots();
    if (!slots.some((s) => s.pose === i)) return false;
    if (state.mode === 'solo') {
      if (soloBothActive()) {
        const needA = slots.some((s) => s.who === 'a' && s.pose === i);
        const needB = slots.some((s) => s.who === 'b' && s.pose === i);
        return (!needA || !!state.shots.a[i]) && (!needB || !!state.shots.b[i]);
      }
      // solo biasa cuma motret satu sisi; sisi lain boleh tetap kosong
      const side = soloSide();
      return sideHasPose(side, i) ? !!state.shots[side][i] : true;
    }
    const needA = slots.some((s) => s.who === 'a' && s.pose === i);
    const needB = slots.some((s) => s.who === 'b' && s.pose === i);
    return (!needA || !!state.shots.a[i]) && (!needB || !!state.shots.b[i]);
  }
  const currentPoseCount = () => {
    const n = PB.Frames.poseCount(state.activeFrame);
    return Math.max(1, Math.min(MAX_POSES, n || 1));
  };
  const runningPoseTotal = () => (state.sessionPoses >= 1 && state.sessionPoses <= MAX_POSES ? state.sessionPoses : currentPoseCount());

  function currentCaption() {
    return (state.activeFrame && state.activeFrame.caption) || PB.Frames.normalizeCaption(null);
  }

  function stripFilename() {
    const code = state.mode === 'room' && state.room ? '-' + state.room.code.toLowerCase() : '';
    return `kita-booth-${U.todayStamp().replace(/\./g, '-')}${slugName()}${code}.png`;
  }

  function syncCaptionFromFrame(frame) {
    // caption sekarang bawaan frame saja (nggak ada lagi input caption di UI)
    void frame;
  }

  // Overlay panduan di kamera: kotak milik kita buat pose yang lagi jalan (atau pose 1).
  function overlaySlot() {
    const slots = activeSlots();
    const side = mySide();
    const pose = state.phase === 'running' && state.poseIndex >= 0 ? state.poseIndex : 0;
    const mine = slots.filter((s) => s.who === side);
    if (mine.length) {
      const exact = mine.find((s) => s.pose === pose);
      if (exact) return exact;
      return mine.reduce((best, s) => (Math.abs(s.pose - pose) < Math.abs(best.pose - pose) ? s : best), mine[0]);
    }
    return slots[0];
  }

  // Kotak yang sedang dituju overlay saat solo dua kolom: urutan A1, B1, A2, B2, ...
  function soloOverlaySlot() {
    const slots = activeSlots();
    const pose = state.poseIndex >= 0 ? state.poseIndex : 0;
    const both = state.soloBothStep === 'b' && slots.some((s) => s.who === 'b' && s.pose === pose);
    const side = both ? 'b' : (slots.some((s) => s.who === 'a' && s.pose === pose) ? 'a' : soloSide());
    return slots.find((s) => s.who === side && s.pose === pose) || overlaySlot();
  }

  // overlay panduan frame di atas video kamera (rasio 3:4, pas dengan area yang difoto)
  function layoutOverlayCanvas() {
    const camFrame = $('cam-frame');
    const camVideo = $('camera-video');
    const canvas = $('cam-overlay');
    if (!camFrame || !camVideo || !canvas) return;
    const fw = camFrame.clientWidth, fh = camFrame.clientHeight;
    if (!fw || !fh) return;
    const vr = camVideo.videoWidth && camVideo.videoHeight ? camVideo.videoWidth / camVideo.videoHeight : 4 / 3;
    // video object-fit: cover di dalam cam-frame -> area 3:4 yang kelihatan (sama seperti hasil capture)
    const frameR = fw / fh, target = 3 / 4;
    let visW, visH;
    if (vr > frameR) { visH = fh; visW = fh * vr; } else { visW = fw; visH = fw / vr; }
    let ow, oh;
    if (visW / visH > target) { oh = visH; ow = oh * target; } else { ow = visW; oh = ow / target; }
    const cw = Math.max(1, Math.round(ow)), ch = Math.max(1, Math.round(oh));
    if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
    canvas.style.width = cw + 'px';
    canvas.style.height = ch + 'px';
    canvas.style.left = Math.round((fw - cw) / 2) + 'px';
    canvas.style.top = Math.round((fh - ch) / 2) + 'px';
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
      PB.Strip.drawLiveOverlay(canvas, state.activeFrame, soloBothActive() ? soloOverlaySlot() : overlaySlot());
    } catch (e) { /* diam */ }
  }

  // posisi overlay ikut berubah kalau ukuran jendela berubah
  window.addEventListener('resize', () => { if (state.view === 'room' && state.cameraReady) updateOverlay(); });

  function localModeActive() {
    return !PB.isConfigReady() || state.forceLocal;
  }

  // Browser dalam aplikasi (Instagram/TikTok/Line dll) sering blokir kamera & unduhan
  function inAppBrowser() {
    const ua = navigator.userAgent || '';
    return /Instagram|FBAN|FBAV|FB_IAB|Line\/|MicroMessenger|TikTok|BytedanceWebview|Musical_ly|Snapchat|Twitter|WhatsApp|KAKAOTALK|NAVER/i.test(ua);
  }

  function setFrameStatus(text) {
    const el = $('frame-status');
    if (el) el.textContent = text || '';
  }

  function storageGet(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }
  function storageSet(key, val) {
    try { localStorage.setItem(key, val); } catch (e) { /* diam */ }
  }

  function slugName() {
    const n = (state.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 16);
    return n ? '-' + n : '';
  }

  /* ============================================================
   *  Lobby
   * ============================================================ */
  function updateConfigUI() {
    const ready = PB.isConfigReady();
    const note = $('config-note');
    if (!note) return;
    if (state.forceLocal) {
      note.textContent = 'Mode lokal aktif (?local=1): room cuma jalan di 2 tab browser yang sama.';
      note.className = 'hint warn';
    } else if (ready) {
      note.textContent = 'Room online siap ✨ — foto dikirim langsung lewat Supabase Realtime, nggak disimpan di server.';
      note.className = 'hint ok';
    } else {
      note.textContent = 'Room online belum aktif (Supabase belum diatur di js/config.js). Tombol Buat/Gabung sekarang jalan dalam Mode lokal: cuma bisa 2 tab di browser yang sama. Mode Solo selalu bisa.';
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
    storageSet('pb-name', name);
    return name;
  }

  function setBusy(busy, which) {
    const btnCreate = $('btn-create-room');
    const btnJoin = $('btn-join-room');
    const btnSolo = $('btn-solo');
    if (!btnCreate) return;
    [btnCreate, btnJoin, btnSolo].forEach((b) => { if (b) b.disabled = !!busy; });
    btnCreate.textContent = busy === 'create' ? 'Membuat room…' : 'Buat Room';
    btnJoin.textContent = busy === 'join' ? 'Gabung…' : 'Gabung';
  }

  async function renderLobbyPreview() {
    const canvas = $('lobby-preview-canvas');
    if (!canvas) return;
    try {
      await PB.Strip.render(canvas, defaultFrame(), emptyShots(), { dateOn: true });
    } catch (e) { /* diam */ }
  }

  /* ============================================================
   *  Masuk / keluar room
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
  }

  function showFramePage() {
    showView('frame');
    mountFrameGallery();
    renderFramePreview();
    updateFramePageControls();
  }

  function showPhotoPage() {
    showView('room');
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
    if (btn) {
      btn.disabled = !ready || state.phase === 'running';
      btn.textContent = ready
        ? `Lanjut Foto · ${currentPoseCount()} Pose →`
        : 'Menunggu pasangan…';
    }
    if (waitEl) waitEl.classList.toggle('hidden', ready);
    if (pvWait) pvWait.classList.toggle('hidden', ready);
    const nameEl = $('stage-frame-name');
    if (nameEl && state.activeFrame) nameEl.textContent = state.activeFrame.name + ' · ' + currentPoseCount() + ' pose';
    const soloRow = $('solo-both-row-frame');
    if (soloRow) soloRow.classList.toggle('hidden', state.mode !== 'solo');
  }

  async function createRoom() {
    const name = validateName();
    if (!name) return;
    const local = localModeActive();
    setBusy('create');
    try {
      const code = U.newRoomCode();
      const room = await PB.Room.open({ code, name, isHost: true, local });
      state.local = !!local;
      await enterRoom({ mode: 'room', room, role: 'host', name, local, code });
      if (local) {
        U.toast('Room lokal dibuat! Buka tab kedua di browser yang sama, lalu Gabung pakai kode ini.', 'info', 5200);
      }
    } catch (err) {
      showRoomError(err);
    } finally {
      setBusy(false);
    }
  }

  async function joinRoom() {
    const code = U.normalizeCode($('input-code').value) || readInviteParam();
    if (code.length !== 8) {
      U.toast('Kode room harus 8 karakter, contoh: ABCD-2345', 'error');
      return;
    }
    const name = validateName();
    if (!name) return;
    const local = localModeActive();
    setBusy('join');
    try {
      const room = await PB.Room.open({ code, name, isHost: false, local });
      state.local = !!local;
      await enterRoom({ mode: 'room', room, role: 'guest', name, local, code });
      clearInviteParamFromUrl();
      U.toast('Berhasil masuk room! Tunggu pembuat room mulai sesi ya.', 'success', 3200);
    } catch (err) {
      showRoomError(err);
    } finally {
      setBusy(false);
    }
  }

  async function startSolo() {
    const nameInput = $('input-name');
    const name = ((nameInput && nameInput.value) || '').trim().slice(0, 16) || 'Kamu';
    state.name = name;
    if (nameInput && nameInput.value.trim()) storageSet('pb-name', name);
    setBusy('solo');
    try {
      await enterRoom({ mode: 'solo', room: null, role: 'host', name, local: false, code: '' });
    } catch (err) {
      U.toast('Gagal mulai mode solo: ' + (err.message || err), 'error');
    } finally {
      setBusy(false);
    }
  }

  function showRoomError(err) {
    console.warn('[kita-booth] room error:', err);
    const code = err && err.code;
    if (code === 'not-found') {
      U.toast('Room nggak ketemu. Pastikan pembuat room udah buka room dan kodenya benar.', 'error', 4600);
    } else if (code === 'connect-timeout' || code === 'connect-failed') {
      U.toast('Gagal nyambung ke layanan room.\nKalau proyek Supabase gratis lagi di-pause (setelah 7 hari sepi): buka dashboard.supabase.com → pilih proyek → Resume project, lalu coba lagi.', 'error', 8500);
    } else if (code === 'no-config') {
      U.toast('Supabase belum diatur di js/config.js.', 'error', 4000);
    } else {
      U.toast('Gagal membuka room: ' + (err && err.message ? err.message : err), 'error', 5000);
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
    state.poseIndex = -1;
    state.poseRunning = null;
    state.sessionPoses = 0;
    state.shots = emptyShots();
    state.retakeSel = null;
    state.retakeMode = false;
    state.retakeId = null;
    state.soloBothStep = 'a';
    state.poseOption = 0;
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

    showView('frame');

    // header
    const codeWrap = $('room-code-wrap');
    if (codeWrap) codeWrap.classList.toggle('hidden', mode !== 'room');
    if (mode === 'room') {
      const txt = $('room-code-text');
      if (txt) txt.textContent = U.formatCode(code);
    }

    // kalau tadi di lobby kamu sempat simpan & pilih frame custom, pakai itu
    const preferred = state.preferredFrameId ? state.customFrames.find((f) => f.id === state.preferredFrameId) : null;
    state.activeFrame = preferred || defaultFrame();
    state.poseOption = PB.Frames.poseCount(state.activeFrame) || 4;
    const dateToggle = $('toggle-date-frame');
    if (dateToggle) dateToggle.checked = state.dateOn;
    const soloBothRow = $('solo-both-row-frame');
    if (soloBothRow) soloBothRow.classList.toggle('hidden', mode !== 'solo');
    if (state.mode === 'solo' && soloBothRow) {
      const tb = $('toggle-solo-both-frame');
      if (tb) tb.checked = !!state.soloBoth;
    }
    setFrameStatus('');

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

    updateMirrorUI();
    updatePartnerUI();
    updateStageHint();
    updateDots();
    updateControls();
    mountFrameGallery();
    renderFramePreview();
    updateFramePageControls();
    markSelectedInGallery();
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
    state.poseOption = 0;
    state.phase = 'idle';
    clearTimeout(state.syncTimer);
    state.syncTimer = null;
    state.lastFrameSyncSid = null;
    state.lastFrameSyncAt = 0;
    $('countdown').classList.add('hidden');

    if (state.room) { try { state.room.leave(); } catch (e) { /* diam */ } }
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
    state.poseOption = 0;
    state.activeFrame = defaultFrame();
    setFrameStatus('');
    setBusy(false);
    PB.Camera.stop();
    state.cameraReady = false;
    PB.Strip.clearPhotoCache();

    showView('lobby');
    window.scrollTo(0, 0);
    renderLobbyPreview();
  }

  /* ============================================================
   *  Kamera
   * ============================================================ */
  function updateMirrorUI() {
    const video = $('camera-video');
    if (video) video.classList.toggle('mirrored', state.mirror);
    const btn = $('btn-mirror');
    if (btn) {
      btn.textContent = state.mirror ? 'Mirror: ON' : 'Mirror: OFF';
      btn.setAttribute('aria-pressed', state.mirror ? 'true' : 'false');
    }
  }

  async function startCamera() {
    const video = $('camera-video');
    const ph = $('cam-placeholder');
    const phText = $('cam-placeholder-text');
    state.cameraReady = false;
    updateControls();
    if (ph) ph.classList.remove('hidden');
    if (phText) phText.textContent = 'Menyalakan kamera…';
    try {
      await PB.Camera.start(video, { facingMode: state.facing });
      state.cameraReady = true;
      state.facing = PB.Camera.getFacing();
      if (ph) ph.classList.add('hidden');
      updateMirrorUI();
      updateOverlay();
      updateControls();
    } catch (err) {
      state.cameraReady = false;
      updateOverlay();
      if (ph) ph.classList.remove('hidden');
      const inApp = inAppBrowser();
      if (phText) {
        phText.textContent = inApp
          ? 'Kamera diblokir di browser dalam aplikasi ini. Ketuk menu ⋯ lalu pilih "Buka di browser" (Chrome/Safari), terus masuk lagi ke sini ya.'
          : ((err && err.message) || 'Kamera gagal dibuka. Ketuk buat coba lagi.');
      }
      U.toast(inApp
        ? 'Browser dalam aplikasi (Instagram/TikTok/Line dll) sering nggak ngasih akses kamera. Buka link ini di Chrome atau Safari ya.'
        : ((err && err.message) || 'Kamera gagal dibuka'), 'error', 5200);
    }
    updateControls();
  }

  async function switchCamera() {
    if (!state.cameraReady) { await startCamera(); return; }
    try {
      const facing = await PB.Camera.switchCamera($('camera-video'));
      state.facing = facing || PB.Camera.getFacing();
      updateMirrorUI();
      updateOverlay();
    } catch (err) {
      U.toast((err && err.message) || 'Gagal ganti kamera', 'error', 4000);
    }
  }

  /* ============================================================
   *  Panel UI: status, hint, dots, tombol
   * ============================================================ */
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
  }

  function updateStageHint() {
    const el = $('stage-hint');
    if (!el) return;
    let txt;
    if (state.phase === 'running') {
      const total = runningPoseTotal();
      const n = state.poseIndex >= 0 && state.poseIndex < total ? state.poseIndex + 1 : '…';
      txt = `Pose ${n}/${total} — ikuti hitungan mundur, jangan lupa senyum 😊`;
    } else if (state.phase === 'done') {
      txt = hasAnyPhoto()
        ? 'Selesai! Unduh atau bagikan stripnya, ulangi pose tertentu lewat preview, atau mulai sesi baru.'
        : 'Sesi selesai, tapi belum ada foto yang masuk. Coba lagi ya.';
    } else if (state.mode === 'solo') {
      txt = soloBothActive()
        ? 'Mode solo dua kolom: kamu motret kotak A lalu B tiap pose — strip jadi lengkap sendiri!'
        : 'Mode solo: posisikan dirimu di kotak panduan, lalu tekan Mulai.';
    } else if (state.role === 'host') {
      txt = state.partner
        ? `Siap! Tekan "Mulai ${currentPoseCount()} Pose" — kamu & ${state.partner.name} bakal hitung mundur bareng.`
        : 'Bagikan kode room ke pasangan. Sesi bisa dimulai setelah dia masuk.';
    } else {
      txt = state.partner
        ? `Tunggu ${state.partner.name} (pembuat room) mulai sesi, lalu ikuti hitungan mundur.`
        : 'Tunggu pembuat room mulai sesi.';
    }
    el.textContent = txt;
  }

  function poseBothDone(i) {
    return poseDone(i);
  }

  function updateDots() {
    const wrap = $('pose-dots');
    if (!wrap) return;
    wrap.innerHTML = '';
    const total = (state.phase === 'running' || state.retakeMode) ? runningPoseTotal() : currentPoseCount();
    const activePose = state.retakeMode && state.retakeSel ? state.retakeSel.pose : state.poseIndex;
    for (let i = 0; i < total; i++) {
      const d = document.createElement('span');
      d.className = 'dot';
      const done = poseBothDone(i) || (state.role !== 'guest' && state.phase === 'done' && state.poseIndex > i);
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
      const total = currentPoseCount();
      startBtn.textContent = state.phase === 'done' ? `Ulangi ${total} Pose` : `Mulai ${total} Pose`;
    }

    if (dlBtn) dlBtn.disabled = running || !hasAnyPhoto();
    const shareBtn = $('btn-share');
    if (shareBtn) shareBtn.disabled = running || !hasAnyPhoto();

    // retake: muncul setelah sesi selesai & ada foto
    const retakeBar = $('retake-bar');
    const canRetake = state.phase === 'done' && !running && hasAnyPhoto() && !state.retakeMode;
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
      else if (state.mode === 'solo') retakeHint.textContent = soloBothActive()
        ? `Pose ${sel.pose + 1} (${sel.who.toUpperCase()}${sel.pose + 1}) dipilih — tekan tombol buat ulang.`
        : `Pose ${sel.pose + 1} dipilih — tekan tombol buat ulang.`;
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
    if (stageName && state.activeFrame) stageName.textContent = state.activeFrame.name + ' · ' + currentPoseCount() + ' pose';
    updateOverlay();
  }

  /* ============================================================
   *  Halaman Pilih Frame: galeri (bawaan + template) & preview
   * ============================================================ */

  // Foto dummy berwarna buat preview "Hasil Strip" — biar kerasa hasil akhirnya.
  function previewShots(frame) {
    const dummyUri = (hue) => {
      const c = document.createElement('canvas');
      c.width = 360; c.height = 480;
      const x = c.getContext('2d');
      const g = x.createLinearGradient(0, 0, 360, 480);
      g.addColorStop(0, `hsl(${hue} 82% 72%)`);
      g.addColorStop(1, `hsl(${(hue + 48) % 360} 82% 58%)`);
      x.fillStyle = g; x.fillRect(0, 0, 360, 480);
      x.fillStyle = 'rgba(255,255,255,0.32)';
      x.beginPath(); x.arc(180, 210, 84, 0, Math.PI * 2); x.fill();
      x.fillStyle = 'rgba(255,255,255,0.55)';
      x.beginPath(); x.arc(120, 140, 26, 0, Math.PI * 2); x.fill();
      x.beginPath(); x.arc(255, 330, 20, 0, Math.PI * 2); x.fill();
      x.font = '700 92px Quicksand, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillStyle = 'rgba(255,255,255,0.92)';
      x.fillText('📸', 180, 240);
      return c.toDataURL('image/jpeg', 0.82);
    };
    const slots = frame && Array.isArray(frame.slots) ? frame.slots : [];
    const cache = previewShots._cache || (previewShots._cache = new Map());
    const out = { a: [], b: [] };
    for (const s of slots) {
      const key = s.who + ':' + s.pose;
      if (!cache.has(key)) cache.set(key, dummyUri((s.pose * 47 + (s.who === 'b' ? 160 : 330)) % 360));
      if (!out[s.who]) out[s.who] = [];
      out[s.who][s.pose] = cache.get(key);
    }
    return out;
  }

  function galleryItems() {
    const builtins = PB.Frames.builtins.map((f) => ({
      id: f.id, name: f.name, cat: 'builtin', poses: PB.Frames.poseCount(f) || 4,
      builtin: true, frame: f
    }));
    // frame custom lama (dari IndexedDB) tetap bisa dipilih, masuk kategori Bawaan & urutan akhir
    const customs = (state.customFrames || []).map((f) => ({
      id: f.id, name: f.name, cat: fcustCat(f), poses: PB.Frames.poseCount(f) || 4,
      frame: f
    }));
    return [...builtins, ...customs];
  }

  function fcustCat(f) {
    if (f && String(f.id || '').startsWith('tpl-')) return 'template';
    return 'builtin';
  }

  let frameGallery = null;
  let frameGalleryMounted = false;

  function galleryFrameFor(item) {
    if (!item) return null;
    if (item.builtin && item.frame) return item.frame;
    if (item.frame) return item.frame;
    const tpl = PB.Frames.TEMPLATES.find((t) => t.id === item.id);
    if (tpl) return PB.Frames.buildTemplateFrame(tpl, { poses: state.poseOption || tpl.poses });
    return null;
  }

  // Frame yang benar-benar dipakai sesi: aktif + jumlah pose terpilih (1..6).
  function frameForPoses(frame, poses) {
    if (!frame) return null;
    const n = Math.max(1, Math.min(6, parseInt(poses, 10) || PB.Frames.poseCount(frame) || 4));
    if (PB.Frames.poseCount(frame) === n) return frame;
    return PB.Frames.buildFrameWithPoses(frame, n);
  }

  function selectedGalleryItem() {
    const f = state.activeFrame;
    if (!f) return null;
    if (f.kind === 'builtin') return { id: f.id, name: f.name, builtin: true, frame: f };
    const tplId = String(f.id || '').replace(/^tpl-/, '');
    const tpl = PB.Frames.TEMPLATES.find((t) => t.id === tplId);
    if (tpl) return { id: tpl.id, name: tpl.name, cat: tpl.cat, poses: tpl.poses, frame: f };
    return { id: f.id, name: f.name, frame: f };
  }

  function mountFrameGallery() {
    if (frameGalleryMounted && frameGallery) return frameGallery;
    const wrap = $('frame-picker-page');
    if (!wrap) return null;
    frameGalleryMounted = true;
    frameGallery = PB.TemplateGallery.mount(wrap, {
      ids: { search: 'frame-search', cats: 'frame-cats', grid: 'frame-grid', empty: 'frame-empty', count: 'frame-count' },
      extra: galleryItems(),
      onPick: (item) => { pickGalleryItem(item); }
    });
    return frameGallery;
  }

  function refreshFrameGallery() {
    // extra (bawaan + custom lama) bisa berubah; mount ulang simpelnya dengan refresh
    const wrap = $('frame-picker-page');
    if (!wrap) return;
    wrap.innerHTML = '';
    frameGalleryMounted = false;
    frameGallery = null;
    mountFrameGallery();
    markSelectedInGallery();
  }

  function markSelectedInGallery() {
    requestAnimationFrame(() => {
      const selId = selectedGalleryItem() ? selectedGalleryItem().id : null;
      document.querySelectorAll('#frame-grid .tpl-card').forEach((card) => {
        const on = !!selId && card.dataset.template === selId;
        card.classList.toggle('selected', on);
        let check = card.querySelector('.tpl-check');
        if (on && !check) {
          check = document.createElement('span');
          check.className = 'tpl-check';
          check.textContent = '✓ Terpilih';
          card.appendChild(check);
        } else if (!on && check) {
          check.remove();
        }
      });
    });
  }

  async function pickGalleryItem(item) {
    if (!item) return;
    if (state.phase === 'running') {
      U.toast('Sesi lagi jalan — tunggu selesai dulu ya.', 'info', 2400);
      return;
    }
    const base = item.builtin && item.frame ? item.frame : (item.frame || null);
    if (base) {
      // bawaan / custom lama: pakai frame aslinya dengan jumlah pose terpilih
      const poses = state.poseOption || PB.Frames.poseCount(base) || 4;
      const frame = frameForPoses(base, poses);
      await chooseFrame(frame, { broadcast: true });
      return;
    }
    const tpl = PB.Frames.TEMPLATES.find((t) => t.id === item.id);
    if (!tpl) return;
    await applyTemplateFromRoom(tpl, { poses: state.poseOption || tpl.poses });
  }

  async function renderFramePreview() {
    const canvas = $('preview-strip-canvas');
    const camCanvas = $('preview-cam-canvas');
    const nameEl = $('pv-name');
    const metaEl = $('pv-meta');
    const frame = state.activeFrame;
    if (!frame) return;
    const seq = ++state.previewSeq;
    const poses = currentPoseCount();
    if (nameEl) nameEl.textContent = frame.name;
    const catLabel = frame.kind === 'builtin' ? 'Frame Bawaan'
      : (String(frame.id || '').startsWith('tpl-') ? 'Template' : 'Frame Tersimpan');
    if (metaEl) metaEl.textContent = `${catLabel} · ${poses} pose · ${frame.slots.length} kotak foto · kolom kiri = kamu, kanan = pasangan`;
    renderPoseOptions();
    // preview hasil strip (foto dummy)
    if (canvas) {
      try {
        await PB.Strip.render(canvas, frame, previewShots(frame), {
          dateOn: state.dateOn,
          caption: frame.caption
        });
      } catch (e) { /* diam */ }
    }
    if (seq !== state.previewSeq) return;
    // preview saat foto: kotak panduan punyamu + angka 5
    if (camCanvas) {
      try {
        const ctx = camCanvas.getContext('2d');
        ctx.clearRect(0, 0, camCanvas.width, camCanvas.height);
        const grad = ctx.createLinearGradient(0, 0, camCanvas.width, camCanvas.height);
        grad.addColorStop(0, '#ffe0ec'); grad.addColorStop(1, '#e6e0ff');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, camCanvas.width, camCanvas.height);
        const side = state.mode === 'room' && state.role === 'guest' ? 'b' : 'a';
        const slot = (frame.slots || []).find((s) => s.who === side && s.pose === 0) ||
          (frame.slots || []).find((s) => s.pose === 0) || (frame.slots || [])[0];
        PB.Strip.drawLiveOverlay(camCanvas, frame, slot);
      } catch (e) { /* diam */ }
    }
    markSelectedInGallery();
    updateFramePageControls();
  }

  function renderPoseOptions() {
    const wrap = $('pose-opts');
    if (!wrap) return;
    const opts = PB.Frames.POSE_OPTIONS || [1, 2, 3, 4, 5, 6];
    const cur = Math.max(1, Math.min(6, state.poseOption || currentPoseCount() || 4));
    wrap.innerHTML = '';
    for (const n of opts) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pose-opt' + (n === cur ? ' selected' : '');
      b.dataset.poses = String(n);
      b.textContent = n + (n === 1 ? ' foto' : ' foto');
      wrap.appendChild(b);
    }
    const hint = $('pose-hint');
    if (hint) hint.textContent = `Strip jadi ${cur} pose × 2 kotak = ${cur * 2} foto (${cur} pose buat kamu, ${cur} buat pasangan).`;
  }

  async function setPoseOption(n) {
    const poses = Math.max(1, Math.min(6, parseInt(n, 10) || 4));
    state.poseOption = poses;
    renderPoseOptions();
    const base = state.activeFrame;
    if (!base) return;
    if (state.phase === 'running') { U.toast('Sesi lagi jalan — tunggu selesai dulu ya.', 'info', 2200); return; }
    const frame = frameForPoses(base, poses);
    // simpan varian pose ini sebagai frame aktif (dan sinkronkan ke pasangan)
    state.activeFrame = frame;
    syncCaptionFromFrame(frame);
    updateDots();
    updateStageHint();
    updateControls();
    await renderStripPreview();
    renderFramePreview();
    if (state.mode === 'room' && state.room && state.partner) {
      // frame dengan jumlah pose baru harus ikut terkirim penuh (id sama, slots beda)
      await chooseFrame(frame, { broadcast: true });
    }
  }

  function setPvTab(tab) {
    state.pvTab = tab === 'saat' ? 'saat' : 'hasil';
    const tHasil = $('tab-pv-hasil'), tSaat = $('tab-pv-saat');
    const pHasil = $('pv-hasil'), pSaat = $('pv-saat');
    if (tHasil) { tHasil.classList.toggle('selected', state.pvTab === 'hasil'); tHasil.setAttribute('aria-selected', state.pvTab === 'hasil' ? 'true' : 'false'); }
    if (tSaat) { tSaat.classList.toggle('selected', state.pvTab === 'saat'); tSaat.setAttribute('aria-selected', state.pvTab === 'saat' ? 'true' : 'false'); }
    if (pHasil) pHasil.classList.toggle('hidden', state.pvTab !== 'hasil');
    if (pSaat) pSaat.classList.toggle('hidden', state.pvTab !== 'saat');
    if (state.pvTab === 'saat') renderFramePreview();
  }

  /* ============================================================
   *  Frame picker & preview strip (halaman sesi)
   * ============================================================ */
  function getSelectableFrames() {
    const out = [...PB.Frames.builtins, ...state.customFrames];
    for (const rt of state.runtimeFrames.values()) {
      const dup = out.some((f) => f.id === rt.id);
      if (!dup) out.push(rt);
    }
    return out;
  }

  function findLocalFrame(id) {
    return state.customFrames.find((f) => f.id === id) || state.runtimeFrames.get(id) || null;
  }

  function renderFramePicker() {
    mountFrameGallery();
    markSelectedInGallery();
  }

  async function renderStripPreview() {
    if (!state.activeFrame) return;
    const seq = ++state.renderSeq;
    const tmp = document.createElement('canvas');
    tmp.width = PB.Frames.STRIP_W;
    tmp.height = PB.Frames.STRIP_H;
    try {
      await PB.Strip.render(tmp, state.activeFrame, state.shots, {
        dateOn: state.dateOn,
        caption: currentCaption(),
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
    target.classList.remove('updated');
    void target.offsetWidth;
    target.classList.add('updated');
  }

  function applyRemoteFrame(frame) {
    if (!frame) return;
    state.activeFrame = frame;
    state.poseOption = PB.Frames.poseCount(frame) || 4;
    syncCaptionFromFrame(frame);
    if (state.view === 'frame') renderFramePreview();
    renderFramePicker();
    updateDots();
    updateStageHint();
    updateControls();
    renderStripPreview();
  }

  async function chooseFrame(frame, { broadcast = true } = {}) {
    if (!frame) return;
    if (state.phase === 'running') {
      U.toast('Sesi lagi jalan — tunggu selesai atau batalkan dulu ya.', 'info', 2400);
      return;
    }
    state.activeFrame = frame;
    state.poseOption = PB.Frames.poseCount(frame) || 4;
    syncCaptionFromFrame(frame);
    renderFramePicker();
    if (state.view === 'frame') renderFramePreview();
    updateDots();
    updateStageHint();
    updateControls();
    await renderStripPreview();

    if (!broadcast || state.mode !== 'room' || !state.room || !state.partner) return;

    state.room.send({
      type: 'frame-select',
      frame: { kind: frame.kind, id: frame.id },
      poses: PB.Frames.poseCount(frame) || undefined,
      dateOn: state.dateOn
    }).catch(() => {});

    if (frame.kind === 'custom' && !frame.runtime) {
      sendCustomFrame(frame).catch((e) => console.error(e));
    } else {
      setFrameStatus('');
    }
  }

  async function reloadCustomFrames(opts = {}) {
    let frames = [];
    try {
      const rows = await PB.FrameStore.getAll();
      frames = rows.map((r) => {
        try { return PB.Frames.normalizeCustomFrame(r); } catch (e) {
          return PB.Frames.normalizeCustomFrame(Object.assign({}, r, {
            slots: PB.Frames.defaultSlots(), bgStyle: null, decor: [], radius: 22
          }));
        }
      });
    } catch (e) {
      console.warn('[kita-booth] gagal memuat frame custom:', e);
      frames = [];
    }
    state.customFrames = frames;

    // kalau frame aktif custom diubah/dihapus, sinkronkan
    if (state.activeFrame && state.activeFrame.kind === 'custom' && !state.activeFrame.runtime) {
      const fresh = frames.find((f) => f.id === state.activeFrame.id);
      if (fresh) {
        state.activeFrame = fresh;
        state.poseOption = PB.Frames.poseCount(fresh) || 4;
      } else if (state.view === 'room' || state.view === 'frame') {
        const fallback = defaultFrame();
        state.preferredFrameId = null;
        state.activeFrame = PB.Frames.buildFrameWithPoses(fallback, state.poseOption || 4);
        state.poseOption = PB.Frames.poseCount(state.activeFrame) || 4;
        if (state.room && state.partner) {
          state.room.send({
            type: 'frame-select',
            frame: { kind: 'builtin', id: fallback.id },
            poses: state.poseOption || undefined,
            dateOn: state.dateOn
          }).catch(() => {});
        }
        setFrameStatus('');
        updateDots();
        updateStageHint();
        renderStripPreview();
        if (state.view === 'frame') renderFramePreview();
      }
    }

    if (state.view === 'room' || state.view === 'frame') {
      renderFramePicker();
      updateControls();
      if (state.view === 'frame') { refreshFrameGallery(); updateFramePageControls(); }
    }
  }

  async function onFrameSaved(frame) {
    await reloadCustomFrames();
    const fresh = state.customFrames.find((f) => f.id === frame.id) || frame;
    state.preferredFrameId = fresh.id;
    if (state.view === 'lobby') return;
    state.poseOption = PB.Frames.poseCount(fresh) || 4;
    await chooseFrame(fresh, { broadcast: true });
  }

  /* ============================================================
   *  Kirim frame custom ke pasangan (chunking via broadcast)
   * ============================================================ */
  function waitFrameAck(transferId, ms) {
    return new Promise((resolve) => {
      const entry = { resolve: null, timer: null };
      const done = (v) => {
        if (state.frameAckWaiters.get(transferId) === entry) state.frameAckWaiters.delete(transferId);
        clearTimeout(entry.timer);
        resolve(v);
      };
      entry.resolve = () => done(true);
      entry.timer = setTimeout(() => done(false), ms);
      state.frameAckWaiters.set(transferId, entry);
    });
  }

  async function sendCustomFrame(frame) {
    if (state.mode !== 'room' || !state.room || !state.partner) return;
    if (!frame || (!frame.bgBlob && !Array.isArray(frame.slots))) return;
    const transferId = U.uid(10);
    state.outgoingTransfer = transferId;
    const statusEl = () => $('frame-status');
    try {
      let base64 = '';
      let mime = 'image/webp';
      if (frame.bgBlob) {
        const dataUrl = await U.blobToDataURL(frame.bgBlob);
        const comma = dataUrl.indexOf(',');
        base64 = comma >= 0 ? dataUrl.slice(comma + 1) : '';
        if (!base64) throw new Error('Gambar frame kosong');
        mime = frame.bgBlob.type || 'image/webp';
      }
      const CHUNK = 120000;
      const chunks = Math.max(1, Math.ceil(base64.length / CHUNK));
      if (chunks > 80) throw new Error('Gambar frame terlalu besar buat dikirim otomatis');
      const meta = {
        id: frame.id, name: frame.name,
        width: frame.width || PB.Frames.STRIP_W,
        height: frame.height || PB.Frames.STRIP_H,
        radius: frame.radius ?? 22,
        slots: frame.slots,
        bgStyle: frame.bgStyle || null,
        decor: frame.decor || [],
        date: frame.date || null,
        caption: frame.caption || null,
        mime, total: base64.length, chunks
      };

      for (let attempt = 1; attempt <= 2; attempt++) {
        if (state.activeFrame !== frame || state.outgoingTransfer !== transferId) return;
        if (statusEl()) statusEl().textContent = chunks > 1
          ? `Mengirim frame ke pasangan… 0/${chunks}${attempt > 1 ? ' (ulang)' : ''}`
          : `Mengirim frame ke pasangan…${attempt > 1 ? ' (ulang)' : ''}`;
        let ok = await state.room.send({ type: 'frame-start', transferId, meta });
        for (let i = 0; i < chunks && ok; i++) {
          if (state.activeFrame !== frame || state.outgoingTransfer !== transferId) return;
          ok = await state.room.send({ type: 'frame-chunk', transferId, i, data: base64.slice(i * CHUNK, (i + 1) * CHUNK) });
          if (chunks > 1 && statusEl()) statusEl().textContent = `Mengirim frame ke pasangan… ${i + 1}/${chunks}${attempt > 1 ? ' (ulang)' : ''}`;
        }
        if (ok) {
          await state.room.send({ type: 'frame-end', transferId });
          const acked = await waitFrameAck(transferId, 5000);
          if (acked) {
            if (state.outgoingTransfer === transferId && statusEl()) {
              statusEl().textContent = `✓ Frame "${frame.name}" terkirim ke pasangan`;
            }
            return;
          }
        }
        await sleep(300);
      }
      if (state.outgoingTransfer === transferId && statusEl()) {
        statusEl().textContent = 'Gagal kirim otomatis — ekspor .pbframe lalu kirim manual ke pasangan.';
      }
      U.toast('Frame custom gagal terkirim otomatis. Ekspor .pbframe dari editor lalu kirim ke pasangan buat di-import.', 'info', 5200);
    } catch (err) {
      console.error('[kita-booth] sendCustomFrame:', err);
      if (statusEl()) statusEl().textContent = 'Gagal mengirim frame custom: ' + (err.message || err);
    }
  }

  async function handleFrameMessage(msg) {
    if (msg.type === 'frame-ack') {
      const entry = state.frameAckWaiters.get(msg.transferId);
      if (entry) entry.resolve();
      return;
    }

    if (msg.type === 'frame-start') {
      const meta = msg.meta;
      if (!meta || !msg.transferId) return;
      const chunks = Number(meta.chunks);
      const total = Number(meta.total);
      if (!Number.isInteger(chunks) || chunks < 1 || chunks > 80 || !Number.isFinite(total) || total > 9000000) return;
      state.incomingTransfers.set(msg.transferId, {
        meta, chunks: new Array(chunks).fill(null), got: 0, total
      });
      setFrameStatus(`Menerima frame "${meta.name || 'custom'}" dari pasangan… 0/${chunks}`);
      return;
    }

    if (msg.type === 'frame-chunk') {
      const t = state.incomingTransfers.get(msg.transferId);
      if (!t) return;
      const i = Number(msg.i);
      if (!Number.isInteger(i) || i < 0 || i >= t.chunks.length) return;
      if (t.chunks[i] === null && typeof msg.data === 'string') {
        t.chunks[i] = msg.data;
        t.got++;
        setFrameStatus(`Menerima frame "${t.meta.name || 'custom'}" dari pasangan… ${t.got}/${t.chunks.length}`);
      }
      return;
    }

    if (msg.type === 'frame-end') {
      const t = state.incomingTransfers.get(msg.transferId);
      if (!t) return;
      state.incomingTransfers.delete(msg.transferId);
      if (t.got !== t.chunks.length) {
        setFrameStatus('Frame dari pasangan belum lengkap — minta kirim ulang ya.');
        return;
      }
      const base64 = t.chunks.join('');
      if (base64.length !== t.total) {
        setFrameStatus('Frame dari pasangan korup — minta kirim ulang ya.');
        return;
      }
      try {
        let slots;
        try { slots = PB.Frames.normalizeSlots(t.meta.slots); } catch (e) { throw new Error('Slot frame tidak valid'); }
        const mime = /^image\/(png|jpeg|webp)$/.test(t.meta.mime) ? t.meta.mime : 'image/webp';
        const blob = base64 ? U.dataURLToBlob(`data:${mime};base64,${base64}`) : null;
        const frame = PB.Frames.normalizeCustomFrame({
          id: t.meta.id || ('rt-' + msg.transferId),
          runtime: true,
          name: String(t.meta.name || 'Frame Pasangan').slice(0, 30),
          width: PB.Frames.STRIP_W,
          height: PB.Frames.STRIP_H,
          radius: Number.isFinite(Number(t.meta.radius)) ? Number(t.meta.radius) : 22,
          slots,
          bgStyle: t.meta.bgStyle,
          decor: t.meta.decor,
          date: t.meta.date,
          caption: t.meta.caption,
          bgBlob: blob,
          mime: blob ? mime : ''
        });
        state.runtimeFrames.set(frame.id, frame);
        if (state.room) state.room.send({ type: 'frame-ack', transferId: msg.transferId }).catch(() => {});
        applyRemoteFrame(frame);
        setFrameStatus(`✓ Frame "${frame.name}" dari pasangan siap dipakai`);
        U.toast(`Frame "${frame.name}" dari pasangan sudah masuk ✨`, 'success', 3200);
      } catch (err) {
        console.error('[kita-booth] frame decode:', err);
        setFrameStatus('Gagal memproses frame dari pasangan.');
      }
    }
  }

  function syncActiveFrameToPartner() {
    if (!state.room || !state.partner || !state.activeFrame) return;
    if (state.role === 'host') {
      state.lastFrameSyncSid = state.partner.sid;
      state.lastFrameSyncAt = Date.now();
    }
    state.room.send({
      type: 'frame-select',
      frame: { kind: state.activeFrame.kind, id: state.activeFrame.id },
      poses: PB.Frames.poseCount(state.activeFrame) || undefined,
      dateOn: state.dateOn
    }).catch(() => {});
    if (state.activeFrame.kind === 'custom' && !state.activeFrame.runtime) {
      sendCustomFrame(state.activeFrame).catch((e) => console.error(e));
    }
  }

  // host mengirim frame aktif ke pasangan, sekali saja per kehadiran (kecuali dipaksa)
  function hostSyncFrame(force = false) {
    if (state.role !== 'host' || state.mode !== 'room' || !state.partner) return false;
    if (!force && state.lastFrameSyncSid === state.partner.sid && Date.now() - state.lastFrameSyncAt < 1500) return false;
    syncActiveFrameToPartner();
    return true;
  }

  /* ============================================================
   *  Tanggal otomatis
   * ============================================================ */
  function applyDateOn(on, { broadcast = false } = {}) {
    state.dateOn = !!on;
    const t = $('toggle-date-frame');
    if (t) t.checked = state.dateOn;
    renderStripPreview();
    if (state.view === 'frame') renderFramePreview();
    if (broadcast && state.mode === 'room' && state.room) {
      state.room.send({ type: 'date-toggle', on: state.dateOn }).catch(() => {});
    }
  }

  /* ============================================================
   *  Sesi foto (jumlah pose ikut frame aktif; frame bawaan 4 pose)
   * ============================================================ */
  function waitPhotoAck(key, ms) {
    return new Promise((resolve) => {
      const entry = { resolve: null, timer: null };
      const done = (v) => {
        if (state.photoAckWaiters.get(key) === entry) state.photoAckWaiters.delete(key);
        clearTimeout(entry.timer);
        resolve(v);
      };
      entry.resolve = () => done(true);
      entry.timer = setTimeout(() => done(false), ms);
      state.photoAckWaiters.set(key, entry);
    });
  }

  async function sendPhotoReliable(sid, pose, side, data, replace = false) {
    if (!state.room || state.mode !== 'room') return;
    const key = `${sid}:${pose}:${side}`;
    for (let attempt = 1; attempt <= 4; attempt++) {
      if (state.sessionId !== sid) return;
      const ackP = waitPhotoAck(key, 1700);
      const ok = await state.room.send(replace
        ? { type: 'photo-replace', sessionId: sid, pose, side, data }
        : { type: 'photo', sessionId: sid, pose, side, data });
      const acked = await ackP;
      if (acked) return;
      if (!ok) await sleep(220 * attempt);
    }
  }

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
      await sleep(700);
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
    updateDots();
    updateControls();
  }

  async function runPoseLocal(sid, pose, opts = {}) {
    const side = opts.side || mySide();
    const retake = !!opts.retake;
    if (state.shots[side][pose] && !retake) return;
    // sisi ini nggak punya kotak di pose tersebut -> nggak perlu motret
    if (!sideHasPose(side, pose)) return;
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
      sendPhotoReliable(sid, pose, side, dataUrl, retake).catch((e) => console.error('[kita-booth] sendPhoto:', e));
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

  // Solo dua kolom: motret kotak A lalu B buat satu pose (countdown & jepret terpisah).
  async function runSoloPose(sid, pose) {
    const hasA = sideHasPose('a', pose), hasB = sideHasPose('b', pose);
    if (!hasA && !hasB) return;
    if (hasA) {
      state.soloBothStep = 'a';
      updateOverlay();
      await runPoseLocal(sid, pose, { side: 'a' }).catch((err) => { if (!err.cancelled) U.toast(err.message || 'Gagal mengambil foto', 'error', 3600); });
    }
    if (state.cancelFlag || state.sessionId !== sid) return;
    if (hasB) {
      state.soloBothStep = 'b';
      updateOverlay();
      await sleep(380);
      await runPoseLocal(sid, pose, { side: 'b' }).catch((err) => { if (!err.cancelled) U.toast(err.message || 'Gagal mengambil foto', 'error', 3600); });
      state.soloBothStep = 'a';
    }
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
    const total = runningPoseTotal();
    for (let pose = 0; pose < total; pose++) {
      if (state.cancelFlag || state.sessionId !== sid) return;
      await sleep(700);
      if (state.cancelFlag || state.sessionId !== sid) return;

      state.poseIndex = pose;
      updateDots();
      updateStageHint();

      // tentukan sisi mana yang punya kotak di pose ini
      const partnerOnline = state.mode === 'room' && !!state.partner;
      const solo = state.mode === 'solo';
      const bothSolo = soloBothActive();
      const needA = solo
        ? (!bothSolo && soloSide() === 'a' ? sideHasPose('a', pose) : (bothSolo ? sideHasPose('a', pose) : sideHasPose('a', pose)))
        : sideHasPose('a', pose);
      const needB = solo
        ? (bothSolo ? sideHasPose('b', pose) : (soloSide() === 'b' && sideHasPose('b', pose)))
        : (partnerOnline && state.role === 'host' && sideHasPose('b', pose));
      if (state.mode === 'room' && partnerOnline) {
        await state.room.send({ type: 'pose', sessionId: sid, pose, total, needA, needB });
      }
      if (bothSolo) {
        await runSoloPose(sid, pose);
      } else {
        launchPose(sid, pose);
      }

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
    state.sessionPoses = currentPoseCount();
    state.photoAckWaiters.clear();
    state.shots = emptyShots();
    $('countdown').classList.add('hidden');
    setFrameStatus(state.mode === 'room' && state.partner ? '' : ($('frame-status') ? $('frame-status').textContent : ''));

    updateDots();
    updateStageHint();
    updateControls();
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
    updateDots();
    updateStageHint();
    updateControls();
    await renderStripPreview();
    U.toast(wasRetake ? 'Retake dibatalkan.' : 'Sesi dibatalkan.', 'info', 2200);
  }

  async function finishSession() {
    if (state.view !== 'room') return;
    state.phase = 'done';
    state.retakeMode = false;
    state.retakeId = null;
    state.soloBothStep = 'a';
    state.poseIndex = -1;
    state.poseRunning = null;
    const cd = $('countdown');
    if (cd) cd.classList.add('hidden');
    updateDots();
    updateControls();
    updateStageHint();
    await renderStripPreview();

    if (!hasAnyPhoto()) {
      U.toast('Sesi selesai, tapi belum ada foto yang masuk.', 'info', 3200);
      return;
    }
    if (state.mode === 'room') {
      const slots = activeSlots();
      const anyMissing = slots.some((s) => !state.shots[s.who] || !state.shots[s.who][s.pose]);
      if (anyMissing) {
        U.toast('Sesi selesai! Ada foto yang belum masuk — slotnya ditandai di strip.', 'info', 4600);
        
        return;
      }
    }
    if (state.mode === 'solo') {
      if (soloBothActive()) {
        const anyMissing = activeSlots().some((s) => !state.shots[s.who] || !state.shots[s.who][s.pose]);
        if (anyMissing) {
          U.toast('Sesi selesai! Ada kotak yang belum kebagian foto — coba ulangi ya.', 'info', 4200);
          
          return;
        }
      } else {
        const solo = soloSide();
        const anyMissing = activeSlots().some((s) => s.who === solo && !state.shots[solo][s.pose]);
        if (anyMissing) {
          U.toast('Sesi selesai! Ada kotak yang belum kebagian foto — coba ulangi ya.', 'info', 4200);
          
          return;
        }
      }
    }
    
    U.toast('Sesi selesai! Stripnya siap diunduh ✨', 'success', 3200);
  }

  async function renderStripToCanvas() {
    const tmp = document.createElement('canvas');
    tmp.width = PB.Frames.STRIP_W;
    tmp.height = PB.Frames.STRIP_H;
    await PB.Strip.render(tmp, state.activeFrame, state.shots, { dateOn: state.dateOn, caption: currentCaption() });
    return tmp;
  }

  function stripThumbBlob(canvas) {
    return (async () => {
      const t = document.createElement('canvas');
      t.width = 216; t.height = 540;
      t.getContext('2d').drawImage(canvas, 0, 0, 216, 540);
      return U.canvasToBlob(t, 'image/jpeg', 0.72);
    })();
  }

  async function downloadStrip() {
    if (!hasAnyPhoto()) {
      U.toast('Belum ada foto buat diunduh.', 'info');
      return;
    }
    try {
      const tmp = await renderStripToCanvas();
      const blob = await U.canvasToBlob(tmp, 'image/png');
      U.downloadBlob(blob, stripFilename());
      U.toast('Strip PNG terunduh 🎉', 'success', 2400);
    } catch (err) {
      console.error('[kita-booth] download:', err);
      U.toast('Gagal membuat file PNG: ' + (err.message || err), 'error');
    }
  }

  // Bagikan / simpan ke Galeri lewat Web Share API (HP), fallback unduh PNG.
  async function shareStrip() {
    if (!hasAnyPhoto()) {
      U.toast('Belum ada foto buat dibagikan.', 'info');
      return;
    }
    try {
      const tmp = await renderStripToCanvas();
      const blob = await U.canvasToBlob(tmp, 'image/png');
      const filename = stripFilename();
      const file = new File([blob], filename, { type: 'image/png' });
      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: 'kita·booth', text: 'Strip foto kita 💕' });
          U.toast('Strip dibagikan 🎉', 'success', 2200);
          return;
        } catch (err) {
          if (err && err.name === 'AbortError') return;
          console.warn('[kita-booth] share gagal, fallback unduh:', err);
        }
      }
      U.downloadBlob(blob, filename);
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
    updateDots();
    updateControls();
    updateStageHint();
    await renderStripPreview();
    if (ok) U.toast('Pose berhasil diulang ✨', 'success', 2400);
    else U.toast('Pose belum berhasil diulang — coba lagi ya.', 'info', 2800);
  }

  async function startRetake() {
    if (state.phase === 'running' || state.retakeMode) return;
    const sel = state.retakeSel;
    if (!sel) return;
    const side = retakeShooter(sel.who);
    if (!state.cameraReady) { U.toast('Kamera belum siap.', 'error'); return; }
    if (state.mode === 'room' && !state.partner) { U.toast('Pasangan harus online buat ulangi pose di mode room.', 'info', 3000); return; }
    const pose = sel.pose;
    const slot = activeSlots().find((s) => s.who === side && s.pose === pose);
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
    state.sessionPoses = currentPoseCount();
    state.photoAckWaiters.clear();
    await renderStripPreview();
    updateDots();
    updateStageHint();
    updateControls();

    const partnerOnline = state.mode === 'room' && !!state.partner;
    const mine = side === mySide();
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
    if (state.view === 'frame') showPhotoPage();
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
    state.soloBothStep = 'a';
    state.sessionPoses = Number.isInteger(total) && total >= 1 && total <= MAX_POSES ? total : currentPoseCount();
    state.photoAckWaiters.clear();
    updateDots();
    updateStageHint();
    updateControls();
    // permintaan retake dari pasangan: siapa yang motret ikut sisi kotaknya (A = host, B = tamu)
    const mine = retakeShooter(side) === mySide();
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
   *  Pesan masuk dari pasangan (broadcast)
   * ============================================================ */
  async function onSessionStart(msg) {
    if (state.role !== 'guest') return;
    if (state.view === 'frame') showPhotoPage();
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
    state.sessionPoses = Number.isInteger(total) && total >= 1 && total <= MAX_POSES ? total : currentPoseCount();
    state.photoAckWaiters.clear();
    state.shots = emptyShots();
    PB.Strip.clearPhotoCache();
    const cd = $('countdown');
    if (cd) cd.classList.add('hidden');
    setFrameStatus('');
    updateDots();
    updateStageHint();
    updateControls();
    await renderStripPreview();
  }

  async function onPose(msg) {
    if (state.role !== 'guest') return;
    if (state.view === 'frame') showPhotoPage();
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
      state.sessionPoses = Number.isInteger(total) && total >= 1 && total <= MAX_POSES ? total : currentPoseCount();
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
    updateDots();
    updateStageHint();
    updateControls();
    launchPose(state.sessionId, pose);
  }

  function onPhoto(msg) {
    if (msg.sessionId !== state.sessionId) return;
    const side = msg.side, pose = Number(msg.pose);
    if ((side !== 'a' && side !== 'b') || !Number.isInteger(pose) || pose < 0 || pose >= MAX_POSES) return;
    if (typeof msg.data !== 'string' || !msg.data.startsWith('data:image/')) return;

    // selalu ack (biar pengirim berhenti retry)
    if (state.mode === 'room' && state.room) {
      state.room.send({ type: 'photo-ack', sessionId: msg.sessionId, pose, side }).catch(() => {});
    }
    if (!state.shots[side] || !state.shots[side][pose]) {
      state.shots[side][pose] = msg.data;
      state.shotRev[side][pose]++;
      renderStripPreview();
      updateDots();
    }
  }

  // Terima foto hasil retake dari pasangan (selalu menimpa foto lama).
  function onPhotoReplace(msg) {
    if (msg.sessionId !== state.sessionId) return;
    const side = msg.side, pose = Number(msg.pose);
    if ((side !== 'a' && side !== 'b') || !Number.isInteger(pose) || pose < 0 || pose >= MAX_POSES) return;
    if (typeof msg.data !== 'string' || !msg.data.startsWith('data:image/')) return;
    if (state.mode === 'room' && state.room) {
      state.room.send({ type: 'photo-ack', sessionId: msg.sessionId, pose, side }).catch(() => {});
    }
    state.shots[side][pose] = msg.data;
    state.shotRev[side][pose]++;
    renderStripPreview();
    updateDots();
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
    updateDots();
    updateStageHint();
    updateControls();
    U.toast('Sesi dibatalkan pembuat room.', 'info', 3200);
  }

  function onFrameSelect(msg) {
    if (typeof msg.dateOn === 'boolean' && msg.dateOn !== state.dateOn) {
      applyDateOn(msg.dateOn, { broadcast: false });
    }
    const f = msg.frame;
    if (!f || !f.id) return;
    // jumlah pose ikut terkirim (1..6) — penting buat frame bawaan yang variannya cuma ada di sisi pengirim
    const poses = Number.isInteger(msg.poses) && msg.poses >= 1 && msg.poses <= 6 ? msg.poses : null;
    if (f.kind === 'builtin') {
      const b = builtinById(f.id);
      if (b) applyRemoteFrame(poses ? frameForPoses(b, poses) : b);
    } else {
      const found = findLocalFrame(f.id);
      if (found) {
        // frame custom lama: kalau jumlah pose beda, pakai varian lokalnya (lalu ikut tersinkron ulang)
        applyRemoteFrame(poses && PB.Frames.poseCount(found) !== poses ? frameForPoses(found, poses) : found);
        if (!found.runtime) setFrameStatus('');
      } else if (poses) {
        // template dari pasangan yang belum ada lokal: bangun dari katalog template
        // (transfer frame penuh menyusul; ini cuma jaga-jaga biar preview langsung kebentuk)
        const tpl = PB.Frames.TEMPLATES.find((t) => ('tpl-' + t.id) === f.id);
        if (tpl) {
          const built = PB.Frames.buildTemplateFrame(tpl, { poses });
          built.id = f.id;
          state.runtimeFrames.set(built.id, built);
          applyRemoteFrame(built);
        }
      }
    }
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
        if (msg.sessionId === state.sessionId && msg.side === mySide()) {
          const data = state.shots[state.side] && state.shots[state.side][msg.pose];
          if (data) sendPhotoReliable(msg.sessionId, msg.pose, state.side, data, !!state.retakeMode).catch(() => {});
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
          hostSyncFrame(false);
        }
        break;
      }
      case 'frame-select': onFrameSelect(msg); break;
      case 'date-toggle': if (!!msg.on !== state.dateOn) applyDateOn(!!msg.on, { broadcast: false }); break;
      case 'frame-start':
      case 'frame-chunk':
      case 'frame-end':
      case 'frame-ack': await handleFrameMessage(msg); break;
      default: break;
    }
  }

  /* ============================================================
   *  Pasangan online / offline
   * ============================================================ */
  function onPartnerChange(partner) {
    const prev = state.partner;
    state.partner = partner || null;
    updatePartnerUI();
    updateStageHint();
    updateControls();
    updateFramePageControls();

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
            if (state.role === 'host' && state.partner && state.partner.sid === sid) hostSyncFrame(false);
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

  /* ============================================================
   *  Template langsung dari halaman Pilih Frame
   * ============================================================ */
  // Klik template di halaman Pilih Frame: bangun frame dengan jumlah pose terpilih,
  // simpan sebagai frame custom (sekali per template+pose), aktifkan & kirim ke pasangan.
  async function applyTemplateFromRoom(tpl, opts = {}) {
    if (!tpl) return;
    if (state.phase === 'running') {
      U.toast('Sesi lagi jalan — tunggu selesai atau batalkan dulu ya.', 'info', 2400);
      return;
    }
    const poses = Math.max(1, Math.min(6, parseInt(opts.poses, 10) || tpl.poses || 4));
    state.poseOption = poses;
    let frame;
    try { frame = PB.Frames.buildTemplateFrame(tpl, { poses }); } catch (err) { U.toast('Template gagal dimuat: ' + err.message, 'error'); return; }
    frame.id = 'tpl-' + tpl.id;
    const now = Date.now();
    const existing = await PB.FrameStore.get(frame.id);
    const record = PB.Frames.normalizeCustomFrame(Object.assign({}, frame, {
      id: frame.id,
      name: tpl.name,
      bgBlob: null,
      mime: '',
      createdAt: (existing && existing.createdAt) || now,
      updatedAt: now
    }));
    try {
      await PB.FrameStore.save(record);
    } catch (err) {
      U.toast('Gagal menyimpan template: ' + err.message, 'error');
      return;
    }
    await reloadCustomFrames();
    const fresh = state.customFrames.find((f) => f.id === record.id) || record;
    state.preferredFrameId = fresh.id;
    await chooseFrame(fresh, { broadcast: true });
    U.toast(`Template "${tpl.name}" dipasang ✨`, 'success', 2400);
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
  /* ============================================================
   *  Binding UI
   * ============================================================ */
  function bindEvents() {
    $('btn-create-room').addEventListener('click', createRoom);
    $('btn-join-room').addEventListener('click', joinRoom);
    $('btn-solo').addEventListener('click', startSolo);

    const codeInput = $('input-code');
    codeInput.addEventListener('input', () => {
      const pos = codeInput.selectionStart;
      const formatted = U.formatCode(codeInput.value);
      codeInput.value = formatted;
      if (typeof pos === 'number' && document.activeElement === codeInput) {
        try { codeInput.setSelectionRange(Math.min(formatted.length, pos + 1), Math.min(formatted.length, pos + 1)); } catch (e) { /* diam */ }
      }
    });
    codeInput.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') joinRoom(); });
    $('input-name').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') createRoom(); });

    $('btn-leave').addEventListener('click', leaveRoom);
    $('btn-leave-frame').addEventListener('click', leaveRoom);
    $('btn-copy-code').addEventListener('click', async () => {
      if (state.mode !== 'room' || !state.room) return;
      const code = U.formatCode(state.room.code);
      const ok = await U.copyText(code);
      if (ok) U.toast(`Kode room disalin: ${code}`, 'success', 2200);
      else U.toast('Gagal menyalin. Kode room: ' + code, 'info', 3200);
    });
    $('btn-copy-link').addEventListener('click', async () => {
      if (state.mode !== 'room' || !state.room) return;
      const link = roomInviteLink(state.room.code);
      const ok = await U.copyText(link);
      if (ok) U.toast('Link undangan disalin 🔗 — kirim ke pasangan, tinggal klik!', 'success', 2800);
      else U.toast('Link: ' + link, 'info', 3800);
    });
    const copyLinkFrame = $('btn-copy-link-frame');
    if (copyLinkFrame) copyLinkFrame.addEventListener('click', async () => {
      if (state.mode !== 'room' || !state.room) return;
      const link = roomInviteLink(state.room.code);
      const ok = await U.copyText(link);
      if (ok) U.toast('Link undangan disalin 🔗 — kirim ke pasangan, tinggal klik!', 'success', 2800);
      else U.toast('Link: ' + link, 'info', 3800);
    });

    $('btn-start').addEventListener('click', startSession);
    $('btn-cancel').addEventListener('click', cancelSession);
    $('btn-download').addEventListener('click', downloadStrip);
    $('btn-share').addEventListener('click', shareStrip);
    $('btn-retake').addEventListener('click', startRetake);
    $('btn-change-frame').addEventListener('click', () => {
      if (state.phase === 'running') { U.toast('Tunggu sesi selesai dulu ya.', 'info', 2200); return; }
      state.retakeSel = null;
      showFramePage();
    });
    $('btn-to-photo').addEventListener('click', () => {
      if (state.mode === 'room' && !state.partner) { U.toast('Tunggu pasangan masuk dulu ya.', 'info', 2600); return; }
      showPhotoPage();
      renderStripPreview();
      updateControls();
    });
    $('tab-pv-hasil').addEventListener('click', () => setPvTab('hasil'));
    $('tab-pv-saat').addEventListener('click', () => setPvTab('saat'));
    $('pose-opts').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-poses]');
      if (b) setPoseOption(parseInt(b.dataset.poses, 10));
    });
    $('btn-frame-random').addEventListener('click', () => {
      const g = mountFrameGallery();
      const pick = g ? g.random() : null;
      if (pick) pickGalleryItem(pick);
    });

    $('btn-mirror').addEventListener('click', () => { state.mirror = !state.mirror; updateMirrorUI(); });
    $('btn-switch-cam').addEventListener('click', switchCamera);
    $('cam-placeholder').addEventListener('click', () => { if (!state.cameraReady) startCamera(); });

  // klik kotak di preview strip = pilih pose buat di-retake (pointer events biar jalan di mouse & sentuhan)
  let stripDown = null;
  $('strip-canvas').addEventListener('pointerdown', (ev) => { stripDown = { x: ev.clientX, y: ev.clientY }; });
  $('strip-canvas').addEventListener('pointerup', (ev) => {
    if (!stripDown) return;
    const moved = Math.hypot(ev.clientX - stripDown.x, ev.clientY - stripDown.y);
    stripDown = null;
    if (moved > 14) return;
    if (state.phase !== 'done') return;
    const c = $('strip-canvas');
    const rect = c.getBoundingClientRect();
    const nx = (ev.clientX - rect.left) / rect.width;
    const ny = (ev.clientY - rect.top) / rect.height;
    const slots = activeSlots();
    let hit = null;
    for (const s of slots) {
      if (nx >= s.x && nx <= s.x + s.w && ny >= s.y && ny <= s.y + s.h) { hit = s; break; }
    }
    if (!hit) { state.retakeSel = null; updateControls(); renderStripPreview(); return; }
    const mine = retakeShooter(hit.who) === mySide();
    state.retakeSel = { who: hit.who, pose: hit.pose, mine };
    updateControls();
    renderStripPreview();
  });

    $('toggle-date-frame').addEventListener('change', (ev) => {
      applyDateOn(!!ev.target.checked, { broadcast: true });
    });

    const tgSoloBoth = $('toggle-solo-both-frame');
    if (tgSoloBoth) {
      state.soloBoth = storageGet('pb-solo-both') === '1';
      tgSoloBoth.checked = state.soloBoth;
      tgSoloBoth.addEventListener('change', () => {
        state.soloBoth = !!tgSoloBoth.checked;
        storageSet('pb-solo-both', state.soloBoth ? '1' : '0');
        state.soloBothStep = 'a';
        updateStageHint();
        updateControls();
        renderStripPreview();
      });
    }

    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && state.view === 'frame') {
        // Escape di halaman Pilih Frame nggak keluar room — cuma abaikan
      }
    });

    // service worker buat PWA / offline shell (cuma di https atau localhost)
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch((e) => console.warn('[kita-booth] SW gagal daftar:', e && e.message));
      });
    }

    window.addEventListener('beforeunload', () => {
      if (state.room) { try { state.room.leave(); } catch (e) { /* diam */ } }
    });
  }

  async function init() {
    PB.App = {
      chooseFrame,
      onFrameSaved,
      reloadCustomFrames,
      isSessionActive: () => state.view === 'room',
      getState: () => state
    };

    const savedName = storageGet('pb-name');
    if (savedName) $('input-name').value = savedName.slice(0, 16);

    bindEvents();
    prefillInviteFromUrl();
    updateConfigUI();

    await reloadCustomFrames();
    state.activeFrame = defaultFrame();
    state.poseOption = 4;
    await renderLobbyPreview();

    PB.Room.pingSupabase();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
