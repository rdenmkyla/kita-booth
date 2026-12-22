/*
 * kita·booth — alur utama:
 * lobby -> room/solo -> pilih frame -> pose (countdown sinkron, jumlah ikut frame) -> strip -> unduh PNG
 */
(function () {
  'use strict';

  const PB = window.PB;
  const U = PB.Util;
  const $ = (id) => document.getElementById(id);
  const sleep = U.sleep;
  const MAX_POSES = PB.Frames.MAX_POSES || 8;
  const emptyShots = () => ({ a: new Array(MAX_POSES).fill(null), b: new Array(MAX_POSES).fill(null) });

  const state = {
    view: 'lobby',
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
    overlayOn: true,
    countdownSec: 3,
    burstCount: 1,
    ideasOn: true,
    sfxOn: true,
    captionText: '',
    retakeSel: null,     // { who, pose } kotak yang dipilih buat diulang
    retakeMode: false,
    retakeId: null,
    shotRev: { a: new Array(MAX_POSES).fill(0), b: new Array(MAX_POSES).fill(0) },
    burstResolve: null,
    burstPick: null,
    burstTimer: null,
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
    forceLocal: new URLSearchParams(location.search).has('local'),
    soloBoth: false,
    soloBothStep: 'a',
    stripSavedFor: null,
    gallerySessionId: null,
    galleryOpen: false,
    galleryDetailId: null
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
    const base = (state.activeFrame && state.activeFrame.caption) || PB.Frames.normalizeCaption(null);
    return Object.assign({}, base, { text: (state.captionText || '').trim() });
  }

  function stripFilename() {
    const code = state.mode === 'room' && state.room ? '-' + state.room.code.toLowerCase() : '';
    return `kita-booth-${U.todayStamp().replace(/\./g, '-')}${slugName()}${code}.png`;
  }

  function syncCaptionFromFrame(frame) {
    const input = $('input-caption');
    if (!input) return;
    const ftxt = frame && frame.caption && frame.caption.text ? frame.caption.text : '';
    if (!input.value.trim() && ftxt) {
      input.value = ftxt.slice(0, 48);
      state.captionText = input.value;
    }
  }

  // Overlay panduan di kamera: kotak milik kita buat pose yang lagi jalan (atau pose 1).
  function overlaySlot() {
    const slots = activeSlots();
    const side = mySide();
    const pose = state.phase === 'running' && state.poseIndex >= 0 ? state.poseIndex : 0;
    const mine = slots.filter((s) => s.who === side);
    if (mine.length) {
      if (state.retakeMode && state.retakeSel) {
        const target = mine.find((s) => s.pose === state.retakeSel.pose);
        if (target) return target;
      }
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
    const btn = $('btn-overlay');
    if (btn) {
      btn.textContent = state.overlayOn ? 'Overlay: ON' : 'Overlay: OFF';
      btn.setAttribute('aria-pressed', state.overlayOn ? 'true' : 'false');
    }
    if (!canvas) return;
    const on = state.overlayOn && state.cameraReady && state.view === 'room' && !!state.activeFrame;
    canvas.classList.toggle('hidden', !on);
    if (!on) return;
    try {
      layoutOverlayCanvas();
      PB.Strip.drawLiveOverlay(canvas, state.activeFrame, soloBothActive() ? soloOverlaySlot() : overlaySlot());
    } catch (e) { /* diam */ }
  }

  // posisi overlay ikut berubah kalau ukuran jendela berubah
  window.addEventListener('resize', () => { if (state.view === 'room' && state.cameraReady) updateOverlay(); });

  function showIdea(idea, pose) {
    const el = $('pose-idea');
    if (!el) return;
    if (!idea || !state.ideasOn) { el.classList.add('hidden'); return; }
    el.textContent = `Ide pose ${pose + 1}: ${idea}`;
    el.classList.remove('hidden');
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
  }

  function hideIdea() {
    const el = $('pose-idea');
    if (el) el.classList.add('hidden');
  }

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
    const room = $('view-room');
    if (lobby) lobby.classList.toggle('hidden', name !== 'lobby');
    if (room) room.classList.toggle('hidden', name !== 'room');
    document.body.dataset.view = name;
    // animasi masuk halus buat tampilan yang baru dibuka
    const active = name === 'lobby' ? lobby : room;
    if (active) {
      active.classList.remove('enter');
      void active.offsetWidth;
      active.classList.add('enter');
    }
    if (name === 'room') window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function createRoom() {
    const name = validateName();
    if (!name) return;
    const local = localModeActive();
    setBusy('create');
    try {
      const code = U.newRoomCode();
      const room = await PB.Room.open({ code, name, isHost: true, local });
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
    state.gallerySessionId = null;
    state.stripSavedFor = null;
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
    cancelBurst();
    hideIdea();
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

    showView('room');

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
    const dateToggle = $('toggle-date');
    if (dateToggle) dateToggle.checked = state.dateOn;
    const soloBothRow = document.querySelector('.solo-only');
    if (soloBothRow) soloBothRow.classList.toggle('hidden', mode !== 'solo');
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
    renderFramePicker();
    syncCaptionFromFrame(state.activeFrame);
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
    cancelBurst();
    hideIdea();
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
      const idea = state.poseIndex >= 0 && state.ideasOn ? PB.Frames.poseIdea(state.sessionId, state.poseIndex) : '';
      txt = idea
        ? `Pose ${n}/${total} — ${idea} — ikuti hitungan mundur, jangan lupa senyum 😊`
        : `Pose ${n}/${total} — ikuti hitungan mundur, jangan lupa senyum 😊`;
    } else if (state.retakeMode) {
      txt = `Retake pose ${state.retakeSel ? state.retakeSel.pose + 1 : ''}… siap-siap ya!`;
    } else if (state.phase === 'done') {
      txt = hasAnyPhoto()
        ? 'Selesai! Unduh atau bagikan stripnya, ulangi pose tertentu lewat preview, atau mulai sesi baru.'
        : 'Sesi selesai, tapi belum ada foto yang masuk. Coba lagi ya.';
    } else if (state.mode === 'solo') {
      const soloA = activeSlots().filter((s) => s.who === 'a').length;
      const soloB = activeSlots().filter((s) => s.who === 'b').length;
      txt = soloBothActive()
        ? 'Mode solo dua kolom: kamu motret kotak A lalu B tiap pose — strip jadi lengkap sendiri!'
        : soloA && soloB
          ? 'Mode solo: fotomu masuk kolom A. Aktifkan "Isi kolom B juga" buat strip lengkap sendiri, atau ajak pasangan buat isi kolom B bareng.'
          : soloA
            ? 'Mode solo: fotomu masuk kotak-kotak di frame ini. Ajak pasangan buat foto bareng lewat room ya.'
            : 'Mode solo: frame ini cuma punya kotak sisi B, jadi fotomu masuk ke sana.';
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
        : sel.mine ? `Pose ${sel.pose + 1} dipilih — tekan tombol buat ulang.` : 'Kotak ini bakal difoto ulang di mode solo.';
      else retakeHint.textContent = sel.mine
        ? `Pose ${sel.pose + 1} dipilih — tekan tombol buat ulang (kamu yang motret).`
        : `Pose ${sel.pose + 1} dipilih — pasanganmu yang bakal motret ulang, kamu ikut hitung mundur.`;
    }

    const switchBtn = $('btn-switch-cam');
    if (switchBtn) switchBtn.disabled = !state.cameraReady;
    const mirrorBtn = $('btn-mirror');
    if (mirrorBtn) mirrorBtn.disabled = !state.cameraReady;
    const overlayBtn = $('btn-overlay');
    if (overlayBtn) overlayBtn.disabled = !state.cameraReady;
    updateOverlay();
  }

  /* ============================================================
   *  Frame picker & preview strip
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
    const wrap = $('frame-picker');
    if (!wrap) return;
    state.pickerSeq++;
    wrap.innerHTML = '';
    const frames = getSelectableFrames();
    const activeKey = frameKey(state.activeFrame);
    for (const frame of frames) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'frame-card' + (frameKey(frame) === activeKey ? ' selected' : '');
      btn.title = frame.name;
      btn.dataset.frameKey = frameKey(frame);

      const c = document.createElement('canvas');
      c.width = 216;
      c.height = 540;
      c.className = 'frame-thumb';
      const nm = document.createElement('span');
      nm.className = 'frame-name';
      nm.textContent = frame.name;
      if (frame.runtime) {
        const badge = document.createElement('span');
        badge.className = 'frame-badge';
        badge.textContent = 'dari pasangan';
        nm.appendChild(badge);
      }
      const poseN = Math.max(1, PB.Frames.poseCount(frame) || 1);
      const poseBadge = document.createElement('span');
      poseBadge.className = 'frame-poses';
      poseBadge.textContent = `${poseN} pose`;
      btn.append(c, nm, poseBadge);
      btn.addEventListener('click', () => {
        chooseFrame(frame, { broadcast: true }).catch((e) => U.toast('Gagal pilih frame: ' + e.message, 'error'));
      });
      wrap.appendChild(btn);

      PB.Strip.render(c, frame, emptyShots(), { dateOn: state.dateOn, caption: frame.caption }).catch(() => {});
    }
    if (!frames.length) {
      wrap.innerHTML = '<p class="hint">Frame belum tersedia.</p>';
      return;
    }
    // gulir picker supaya frame yang aktif kelihatan (penting buat frame custom dari pasangan)
    const selBtn = wrap.querySelector('.frame-card.selected');
    if (selBtn) {
      const wr = wrap.getBoundingClientRect();
      const sr = selBtn.getBoundingClientRect();
      if (wr.width > 0) {
        const targetLeft = Math.max(0, wrap.scrollLeft + (sr.left - wr.left) - (wr.width - sr.width) / 2);
        try { wrap.scrollTo({ left: targetLeft, behavior: 'smooth' }); } catch (e) { wrap.scrollLeft = targetLeft; }
      }
    }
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
    syncCaptionFromFrame(frame);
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
    syncCaptionFromFrame(frame);
    renderFramePicker();
    updateDots();
    updateStageHint();
    updateControls();
    await renderStripPreview();

    if (!broadcast || state.mode !== 'room' || !state.room || !state.partner) return;

    state.room.send({
      type: 'frame-select',
      frame: { kind: frame.kind, id: frame.id },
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
      } else if (state.view === 'room') {
        const fallback = defaultFrame();
        state.preferredFrameId = null;
        state.activeFrame = fallback;
        if (state.room && state.partner) {
          state.room.send({
            type: 'frame-select',
            frame: { kind: 'builtin', id: fallback.id },
            dateOn: state.dateOn
          }).catch(() => {});
        }
        setFrameStatus('');
        updateDots();
        updateStageHint();
        renderStripPreview();
      }
    }

    if (state.view === 'room') {
      renderFramePicker();
      updateControls();
    }
  }

  async function onFrameSaved(frame) {
    await reloadCustomFrames();
    const fresh = state.customFrames.find((f) => f.id === frame.id) || frame;
    state.preferredFrameId = fresh.id;
    if (state.view !== 'room') return;
    // frame yang baru disimpan/diubah: caption dari frame dipakai kalau user belum ngetik caption sendiri
    if (fresh.caption && fresh.caption.text) {
      state.captionText = fresh.caption.text.slice(0, 48);
      const input = $('input-caption');
      if (input) input.value = state.captionText;
    }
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
    const t = $('toggle-date');
    if (t) t.checked = state.dateOn;
    renderFramePicker();
    renderStripPreview();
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

  function sfxBeep(freq, dur) { if (state.sfxOn) U.Sfx.beep(freq, dur); }
  function sfxShutter() { if (state.sfxOn) U.Sfx.shutter(); }

  async function runCountdown(sid, secOverride) {
    const el = $('countdown');
    if (!el) return;
    const sec = Math.max(1, Math.min(9, secOverride || state.countdownSec || 3));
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

  // Burst: ambil N foto berurutan, lalu pemain pilih yang paling bagus di layar kamera.
  function showBurstPicker(frames) {
    return new Promise((resolve) => {
      const wrap = $('burst-picker');
      if (!wrap) { resolve(0); return; }
      state.burstResolve = resolve;
      wrap.innerHTML = '';
      const title = document.createElement('p');
      title.className = 'bp-title';
      title.textContent = 'Pilih foto terbaik buat pose ini 😊';
      const sub = document.createElement('p');
      sub.className = 'bp-sub';
      sub.textContent = 'Klik salah satu foto — yang lain dibuang.';
      const row = document.createElement('div');
      row.className = 'bp-row';
      frames.forEach((f, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'bp-thumb';
        b.dataset.burst = String(i);
        const img = document.createElement('img');
        img.src = f;
        img.alt = 'Foto ' + (i + 1);
        const lab = document.createElement('span');
        lab.textContent = 'Pilih #' + (i + 1);
        b.append(img, lab);
        row.appendChild(b);
      });
      wrap.append(title, sub, row);
      wrap.classList.remove('hidden');
      const finish = (idx) => {
        if (state.burstResolve !== resolve) return;
        state.burstResolve = null;
        clearTimeout(state.burstTimer);
        wrap.classList.add('hidden');
        wrap.innerHTML = '';
        resolve(idx);
      };
      state.burstPick = finish;
      row.addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-burst]');
        if (b) finish(parseInt(b.dataset.burst, 10) || 0);
      });
      // kalau nggak milih dalam 12 detik, otomatis pakai foto terakhir
      state.burstTimer = setTimeout(() => finish(frames.length - 1), 12000);
    });
  }

  function cancelBurst() {
    if (state.burstPick) {
      const fn = state.burstPick;
      state.burstPick = null;
      fn(-1);
    }
  }

  async function runBurstCapture(sid) {
    const n = Math.max(1, Math.min(5, state.burstCount || 1));
    if (n <= 1) {
      doFlash();
      sfxShutter();
      return await captureOne(state.mirror);
    }
    const frames = [];
    for (let i = 0; i < n; i++) {
      if (state.cancelFlag || state.sessionId !== sid) return null;
      doFlash();
      sfxShutter();
      frames.push(await captureOne(i % 2 ? !state.mirror : state.mirror));
      if (i < n - 1) await sleep(380);
    }
    if (state.cancelFlag || state.sessionId !== sid) return null;
    const idx = await showBurstPicker(frames);
    if (idx < 0 || state.cancelFlag || state.sessionId !== sid) return null;
    return frames[idx] || frames[0];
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
    if (!retake) {
      const idea = state.ideasOn ? PB.Frames.poseIdea(state.sessionId, pose) : '';
      showIdea(idea, retake ? pose : pose);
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

      const poseWait = state.burstCount > 1 ? 20000 : 9000;
      const retryWait = state.burstCount > 1 ? 9000 : 4500;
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
    state.gallerySessionId = state.sessionId;
    state.stripSavedFor = null;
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
    cancelBurst();
    hideIdea();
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
    cancelBurst();
    hideIdea();
    state.phase = 'done';
    state.retakeMode = false;
    state.retakeId = null;
    state.stripSavedFor = null;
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
        saveStripToGallery().catch(() => {});
        return;
      }
    }
    if (state.mode === 'solo') {
      if (soloBothActive()) {
        const anyMissing = activeSlots().some((s) => !state.shots[s.who] || !state.shots[s.who][s.pose]);
        if (anyMissing) {
          U.toast('Sesi selesai! Ada kotak yang belum kebagian foto — coba ulangi ya.', 'info', 4200);
          saveStripToGallery().catch(() => {});
          return;
        }
      } else {
        const solo = soloSide();
        const anyMissing = activeSlots().some((s) => s.who === solo && !state.shots[solo][s.pose]);
        if (anyMissing) {
          U.toast('Sesi selesai! Ada kotak yang belum kebagian foto — coba ulangi ya.', 'info', 4200);
          saveStripToGallery().catch(() => {});
          return;
        }
      }
    }
    saveStripToGallery().catch(() => {});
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

  // Simpan hasil strip ke galeri perangkat (sekali per sesi; retake memperbarui tampilan sesi itu).
  async function saveStripToGallery() {
    if (state.view !== 'room' || !hasAnyPhoto() || !state.activeFrame) return null;
    const baseSid = state.gallerySessionId || state.sessionId || ('strip-' + Date.now().toString(36));
    state.gallerySessionId = baseSid;
    const sid = baseSid;
    const key = sid + ':' + currentPoseCount();
    if (state.stripSavedFor === key) return null;
    try {
      const canvas = await renderStripToCanvas();
      const blob = await U.canvasToBlob(canvas, 'image/png');
      const thumb = await stripThumbBlob(canvas);
      const name = state.activeFrame.name || 'Strip';
      const record = {
        id: 'g-' + sid,
        name: stripFilename(),
        frameName: name,
        blob,
        thumbBlob: thumb,
        createdAt: Date.now(),
        sessionId: sid
      };
      await PB.FrameStore.stripPut(record);
      state.stripSavedFor = key;
      const note = $('gallery-note');
      if (note) note.classList.remove('hidden');
      if (state.galleryOpen) renderGallery();
      return record;
    } catch (e) {
      console.warn('[kita-booth] galeri strip gagal simpan:', e);
      return null;
    }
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
    // retake memperbarui hasil galeri sesi ini
    if (ok) saveStripToGallery().catch(() => {});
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
    cancelBurst();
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
    const ok = await waitRetakeDone(rid, side, pose, revBefore, state.burstCount > 1 ? 16000 : 10000);
    if (state.cancelFlag || state.sessionId !== rid) {
      if (state.retakeMode) await finishRetake(false);
      return;
    }
    if (partnerOnline) await state.room.send({ type: 'retake-done', sessionId: rid, ok }).catch(() => {});
    await finishRetake(ok);
  }

  // Dipanggil di kedua sisi (pembuat room / pasangan) saat ada permintaan retake.
  function onRetakeStart(msg) {
    if (state.view !== 'room' || state.mode !== 'room') return;
    const pose = Number(msg.pose);
    if (!Number.isInteger(pose) || pose < 0 || pose >= MAX_POSES) return;
    const total = Number(msg.total);
    const side = msg.side === 'b' ? 'b' : (msg.side === 'a' ? 'a' : null);
    cancelBurst();
    hideIdea();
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
    if (state.view !== 'room') return;
    if (state.retakeMode && msg.sessionId === state.sessionId) {
      const ok = msg.ok !== false;
      // simpan hasil retake ke galeri (sesi asli tetap galeri yang sama;
      // untuk tamu yang motret ulang, ini membuat strip galeri terbaru baginya)
      if (ok) saveStripToGallery().catch(() => {});
      await finishRetake(ok);
    }
  }

  /* ============================================================
   *  Pesan masuk dari pasangan (broadcast)
   * ============================================================ */
  async function onSessionStart(msg) {
    if (state.role !== 'guest') return;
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
    cancelBurst();
    hideIdea();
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
    const pose = Number(msg.pose);
    if (!Number.isInteger(pose) || pose < 0 || pose >= MAX_POSES) return;
    const total = Number(msg.total);
    if (msg.sessionId !== state.sessionId) {
      // session-start mungkin kelewat -> mulai dari sini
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
      cancelBurst();
      hideIdea();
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
      cancelBurst();
      hideIdea();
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
    if (f.kind === 'builtin') {
      const b = builtinById(f.id);
      if (b) applyRemoteFrame(b);
    } else {
      const found = findLocalFrame(f.id);
      if (found) {
        applyRemoteFrame(found);
        if (!found.runtime) setFrameStatus('');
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
   *  Galeri strip tersimpan (IndexedDB, perangkat ini saja)
   * ============================================================ */
  const galleryObjUrls = new Map();
  function urlForBlob(blob) {
    if (!blob) return '';
    const key = blob.type + ':' + blob.size + ':' + (blob._objUrlKey || '');
    if (galleryObjUrls.has(key)) return galleryObjUrls.get(key);
    const url = URL.createObjectURL(blob);
    galleryObjUrls.set(key, url);
    return url;
  }
  function revokeGalleryUrls() {
    for (const url of galleryObjUrls.values()) { try { URL.revokeObjectURL(url); } catch (e) { /* diam */ } }
    galleryObjUrls.clear();
  }

  function galleryItem(rec, { big = false } = {}) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'gallery-item';
    btn.dataset.galleryId = rec.id;
    const img = document.createElement('img');
    img.src = urlForBlob(rec.thumbBlob || rec.blob);
    img.alt = 'Strip ' + (rec.frameName || '');
    const cap = document.createElement('span');
    cap.className = 'gallery-cap';
    cap.textContent = (rec.frameName || 'Strip') + ' · ' + formatGalleryDate(rec.createdAt);
    btn.append(img, cap);
    return btn;
  }

  function formatGalleryDate(ts) {
    try { return new Date(ts).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; }
  }

  async function renderGallery() {
    const inline = $('gallery-grid');
    const modalGrid = $('gallery-grid-modal');
    const detail = $('gallery-detail');
    const view = $('gallery-view');
    if (!inline && !modalGrid) return;
    const list = await PB.FrameStore.stripGetAll();
    const has = list.length > 0;
    const emptyHtml = '<p class="hint">Belum ada strip tersimpan. Foto dulu ya — hasilnya muncul di sini otomatis.</p>';
    if (inline) {
      inline.innerHTML = '';
      if (!has) inline.innerHTML = emptyHtml;
      for (const rec of list) inline.appendChild(galleryItem(rec));
    }
    if (modalGrid) {
      modalGrid.innerHTML = '';
      if (!has) modalGrid.innerHTML = emptyHtml;
      for (const rec of list) modalGrid.appendChild(galleryItem(rec));
    }
    const note = $('gallery-note');
    if (note) note.classList.toggle('hidden', !has);
    if (!has && state.galleryDetailId) backToGalleryGrid();
  }

  function setGalleryOpen(open) {
    state.galleryOpen = !!open;
    const card = $('gallery-card');
    if (card) card.classList.toggle('hidden', !open);
    if (open) {
      renderGallery().catch(() => {});
      setTimeout(() => { const c = $('gallery-card'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 60);
    }
  }

  function openGalleryModal() {
    const m = $('modal-gallery');
    if (!m) return;
    m.classList.remove('hidden');
    document.body.classList.add('modal-open');
    backToGalleryGrid();
    renderGallery().catch(() => {});
  }

  function closeGalleryModal() {
    const m = $('modal-gallery');
    if (m) m.classList.add('hidden');
    if (document.getElementById('modal-editor') && !document.getElementById('modal-editor').classList.contains('hidden')) {
      document.body.classList.add('modal-open');
    } else {
      document.body.classList.remove('modal-open');
    }
  }

  function backToGalleryGrid() {
    state.galleryDetailId = null;
    const view = $('gallery-view'), detail = $('gallery-detail');
    if (view) view.classList.remove('hidden');
    if (detail) detail.classList.add('hidden');
  }

  async function showGalleryDetail(id) {
    const rec = await PB.FrameStore.stripGet(id);
    if (!rec) { renderGallery().catch(() => {}); return; }
    state.galleryDetailId = id;
    const view = $('gallery-view'), detail = $('gallery-detail'), img = $('gallery-detail-img'), meta = $('gallery-detail-meta');
    if (img) img.src = urlForBlob(rec.blob);
    if (meta) meta.textContent = (rec.frameName || 'Strip') + ' · ' + formatGalleryDate(rec.createdAt) + (rec.name ? ' · ' + rec.name : '');
    if (view) view.classList.add('hidden');
    if (detail) detail.classList.remove('hidden');
  }

  async function galleryDownloadCurrent() {
    const rec = state.galleryDetailId ? await PB.FrameStore.stripGet(state.galleryDetailId) : null;
    if (!rec || !rec.blob) return;
    U.downloadBlob(rec.blob, rec.name || 'kita-booth-strip.png');
    U.toast('Strip terunduh 🎉', 'success', 2200);
  }

  async function galleryShareCurrent() {
    const rec = state.galleryDetailId ? await PB.FrameStore.stripGet(state.galleryDetailId) : null;
    if (!rec || !rec.blob) return;
    const file = new File([rec.blob], rec.name || 'kita-booth-strip.png', { type: 'image/png' });
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: 'kita·booth', text: 'Strip foto kita 💕' });
        U.toast('Strip dibagikan 🎉', 'success', 2200);
        return;
      } catch (e) {
        if (e && e.name === 'AbortError') return;
        console.warn('[kita-booth] share galeri gagal, fallback unduh:', e);
      }
    }
    U.downloadBlob(rec.blob, rec.name || 'kita-booth-strip.png');
    U.toast('Browser ini belum support share langsung — PNG diunduh.', 'info', 3600);
  }

  async function galleryDeleteCurrent() {
    const id = state.galleryDetailId;
    if (!id) return;
    if (!confirm('Hapus strip ini dari galeri?')) return;
    await PB.FrameStore.stripRemove(id);
    backToGalleryGrid();
    renderGallery().catch(() => {});
    U.toast('Strip dihapus dari galeri.', 'info', 2200);
  }

  /* ============================================================
   *  Template langsung dari room/lobby
   * ============================================================ */
  let roomTplGallery = null;
  let roomTplMounted = false;

  function openTemplatesModal() {
    const m = $('modal-templates');
    if (!m) return;
    mountRoomTemplateGallery();
    m.classList.remove('hidden');
    document.body.classList.add('modal-open');
    if (roomTplGallery && roomTplGallery.refresh) roomTplGallery.refresh();
  }

  function closeTemplatesModal() {
    const m = $('modal-templates');
    if (m) m.classList.add('hidden');
    if (document.getElementById('modal-editor') && !document.getElementById('modal-editor').classList.contains('hidden')) {
      document.body.classList.add('modal-open');
    } else {
      document.body.classList.remove('modal-open');
    }
  }

  function mountRoomTemplateGallery() {
    if (roomTplMounted) return roomTplGallery;
    const wrap = $('room-tpl-gallery');
    if (!wrap) return null;
    roomTplMounted = true;
    roomTplGallery = PB.TemplateGallery.mount(wrap, {
      ids: { search: 'room-tpl-search', cats: 'room-tpl-cats', grid: 'room-tpl-grid', empty: 'room-tpl-empty', count: 'room-template-count' },
      onPick: (tpl) => { applyTemplateFromRoom(tpl); }
    });
    return roomTplGallery;
  }

  // Klik template di room: bangun frame, simpan sebagai frame custom (sekali per template),
  // lalu aktifkan + kirim ke pasangan. Belum di room (lobby) -> simpan & jadikan pilihan berikutnya.
  async function applyTemplateFromRoom(tpl) {
    if (!tpl) return;
    if (state.phase === 'running') {
      U.toast('Sesi lagi jalan — tunggu selesai atau batalkan dulu ya.', 'info', 2400);
      return;
    }
    let frame;
    try { frame = PB.Frames.buildTemplateFrame(tpl); } catch (err) { U.toast('Template gagal dimuat: ' + err.message, 'error'); return; }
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
    closeTemplatesModal();
    await reloadCustomFrames();
    const fresh = state.customFrames.find((f) => f.id === record.id) || record;
    state.preferredFrameId = fresh.id;
    if (state.view !== 'room') {
      U.toast(`Template "${tpl.name}" tersimpan — bakal dipakai otomatis pas kamu masuk room ✨`, 'success', 3200);
      return;
    }
    await chooseFrame(fresh, { broadcast: true });
    U.toast(`Template "${tpl.name}" dipasang ✨`, 'success', 2400);
  }

  function randomRoomTemplate() {
    const g = mountRoomTemplateGallery();
    const pick = g ? g.random() : PB.Frames.TEMPLATES[Math.floor(Math.random() * PB.Frames.TEMPLATES.length)];
    if (pick) applyTemplateFromRoom(pick);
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
    $('btn-lobby-editor').addEventListener('click', () => PB.FrameEditor.open());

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

    $('btn-start').addEventListener('click', startSession);
    $('btn-cancel').addEventListener('click', cancelSession);
    $('btn-download').addEventListener('click', downloadStrip);
    $('btn-share').addEventListener('click', shareStrip);
    $('btn-retake').addEventListener('click', startRetake);
    $('btn-open-editor').addEventListener('click', () => PB.FrameEditor.open());
    $('btn-open-templates').addEventListener('click', openTemplatesModal);
    $('btn-close-templates').addEventListener('click', closeTemplatesModal);
    $('btn-room-template-random').addEventListener('click', randomRoomTemplate);
    $('btn-gallery').addEventListener('click', () => setGalleryOpen(!state.galleryOpen));
    $('btn-close-gallery').addEventListener('click', () => setGalleryOpen(false));
    $('btn-close-gallery-modal').addEventListener('click', closeGalleryModal);
    $('btn-gallery-back').addEventListener('click', backToGalleryGrid);
    $('btn-gallery-download').addEventListener('click', galleryDownloadCurrent);
    $('btn-gallery-share').addEventListener('click', galleryShareCurrent);
    $('btn-gallery-delete').addEventListener('click', galleryDeleteCurrent);
    $('gallery-grid').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-gallery-id]');
      if (!b) return;
      openGalleryModal();
      showGalleryDetail(b.dataset.galleryId);
    });
    $('gallery-grid-modal').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-gallery-id]');
      if (!b) return;
      showGalleryDetail(b.dataset.galleryId);
    });
    $('modal-templates').addEventListener('click', (ev) => { if (ev.target === $('modal-templates')) closeTemplatesModal(); });
    $('modal-gallery').addEventListener('click', (ev) => { if (ev.target === $('modal-gallery')) closeGalleryModal(); });

    $('btn-mirror').addEventListener('click', () => { state.mirror = !state.mirror; updateMirrorUI(); });
    $('btn-switch-cam').addEventListener('click', switchCamera);
    $('btn-overlay').addEventListener('click', () => { state.overlayOn = !state.overlayOn; updateOverlay(); updateControls(); });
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

    $('toggle-date').addEventListener('change', (ev) => {
      applyDateOn(!!ev.target.checked, { broadcast: true });
    });

    // caption custom (disimpan di localStorage biar nggak hilang)
    const capInput = $('input-caption');
    if (capInput) {
      const savedCap = storageGet('pb-caption');
      if (savedCap) { capInput.value = savedCap.slice(0, 48); state.captionText = capInput.value; }
      capInput.addEventListener('input', () => {
        state.captionText = capInput.value.slice(0, 48);
        storageSet('pb-caption', state.captionText);
        renderStripPreview();
      });
    }

    // opsi sesi
    const selCountdown = $('sel-countdown');
    if (selCountdown) {
      const saved = parseInt(storageGet('pb-countdown') || '3', 10);
      if ([3, 5, 7].includes(saved)) { state.countdownSec = saved; selCountdown.value = String(saved); }
      selCountdown.addEventListener('change', () => { state.countdownSec = parseInt(selCountdown.value, 10) || 3; storageSet('pb-countdown', String(state.countdownSec)); });
    }
    const selBurst = $('sel-burst');
    if (selBurst) {
      const saved = parseInt(storageGet('pb-burst') || '1', 10);
      if ([1, 3].includes(saved)) { state.burstCount = saved; selBurst.value = String(saved); }
      selBurst.addEventListener('change', () => { state.burstCount = parseInt(selBurst.value, 10) || 1; storageSet('pb-burst', String(state.burstCount)); });
    }
    const tgIdeas = $('toggle-ideas');
    if (tgIdeas) {
      state.ideasOn = storageGet('pb-ideas') !== '0';
      tgIdeas.checked = state.ideasOn;
      tgIdeas.addEventListener('change', () => { state.ideasOn = !!tgIdeas.checked; storageSet('pb-ideas', state.ideasOn ? '1' : '0'); updateStageHint(); if (!state.ideasOn) hideIdea(); });
    }
    const tgSfx = $('toggle-sfx');
    if (tgSfx) {
      state.sfxOn = storageGet('pb-sfx') !== '0';
      tgSfx.checked = state.sfxOn;
      tgSfx.addEventListener('change', () => { state.sfxOn = !!tgSfx.checked; storageSet('pb-sfx', state.sfxOn ? '1' : '0'); });
    }
    const tgSoloBoth = $('toggle-solo-both');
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

    // tombol burst picker juga bisa pakai keyboard angka 1..5
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        if (!$('modal-templates').classList.contains('hidden')) { closeTemplatesModal(); return; }
        if (!$('modal-gallery').classList.contains('hidden')) { closeGalleryModal(); return; }
      }
      if (!state.burstPick) return;
      if (/^[1-5]$/.test(ev.key)) { state.burstPick(parseInt(ev.key, 10) - 1); }
      else if (ev.key === 'Escape') { cancelBurst(); }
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
    await renderLobbyPreview();
    // galeri strip (jangan blokir lobby kalau IndexedDB lambat)
    renderGallery().catch(() => {});

    PB.Room.pingSupabase();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
