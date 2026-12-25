/*
 * kita·booth — state bersama + helper turunan kecil.
 * Semua modul (ui, transfer, preview, session) baca/tulis state lewat PB.State.
 */
(function () {
  'use strict';

  const PB = (window.PB = window.PB || {});
  const U = PB.Util;
  const MAX_POSES = PB.Frames.MAX_POSES || 8;
  const FIXED_POSES = PB.Frames.FIXED_POSES || 3; // semua frame 3 pose (picker jumlah foto dicabut)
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
    livePreviewOn: true,
    rtcStatus: 'idle',    // 'idle' | 'connecting' | 'connected' | 'failed' | 'unavailable'
    partnerMirror: true,
    phase: 'idle',       // 'idle' | 'running' | 'done'
    sessionId: null,
    cancelFlag: false,
    poseIndex: -1,
    poseRunning: null,
    sessionPoses: 0,
    shots: emptyShots(),
    poseOption: FIXED_POSES, // selalu 3 (kompatibilitas state lama)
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
    forceLocal: new URLSearchParams(location.search).has('local')
  };

  const $ = (id) => document.getElementById(id);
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
  const mySide = () => (state.mode === 'solo' ? soloSide() : state.side);
  // di mode online, host selalu motret kotak A dan tamu selalu motret kotak B;
  // di mode solo, kamu motret kolom A (satu-satunya kolom).
  const retakeShooter = (who) => (state.mode === 'solo' ? soloSide() : who);

  function poseDone(i) {
    const slots = activeSlots();
    if (!slots.some((s) => s.pose === i)) return false;
    if (state.mode === 'solo') {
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

  // Frame sesi selalu 3 pose: normalisasi varian lama (mis. bawaan 4 kotak / template 2 pose)
  // ke layout simetris 3 pose (2 kolom), mempertahankan gaya latar & dekor aslinya.
  function frameForPoses(frame) {
    if (!frame) return null;
    if (PB.Frames.poseCount(frame) === FIXED_POSES) return frame;
    return PB.Frames.buildFrameWithPoses(frame, FIXED_POSES);
  }

  // Frame yang dipakai di sesi, sesuai mode:
  //  - berdua (room): 3 pose × 2 kolom — A kiri (kamu), B kanan (pasangan)
  //  - solo: 3 pose × 1 kolom — hanya A, karena memang cuma sendiri (tanpa kolom B)
  function modeFrame(frame) {
    if (!frame) return null;
    if (state.mode === 'solo') return PB.Frames.soloVariant(frameForPoses(frame));
    return frameForPoses(frame);
  }

  function stripFilename() {
    const code = state.mode === 'room' && state.room ? '-' + state.room.code.toLowerCase() : '';
    return `kita-booth-${U.todayStamp().replace(/\./g, '-')}${slugName()}${code}.png`;
  }

  function slugName() {
    const n = (state.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 16);
    return n ? '-' + n : '';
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

  function localModeActive() {
    return !PB.isConfigReady() || state.forceLocal;
  }

  // Browser dalam aplikasi (Instagram/TikTok/Line dll) sering blokir kamera & unduhan
  function inAppBrowser() {
    const ua = navigator.userAgent || '';
    return /Instagram|FBAN|FBAV|FB_IAB|Line\/|MicroMessenger|TikTok|BytedanceWebview|Musical_ly|Snapchat|Twitter|WhatsApp|KAKAOTALK|NAVER/i.test(ua);
  }

  function storageGet(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }
  function storageSet(key, val) {
    try { localStorage.setItem(key, val); } catch (e) { /* diam */ }
  }

  PB.State = {
    state, MAX_POSES, FIXED_POSES, COUNTDOWN_SEC, emptyShots, $,
    builtinById, defaultFrame, frameKey, hasAnyPhoto, activeSlots, sideHasPose,
    soloSide, mySide, retakeShooter, poseDone, currentPoseCount, runningPoseTotal,
    currentCaption, frameForPoses, modeFrame, stripFilename, slugName,
    syncCaptionFromFrame, overlaySlot, localModeActive, inAppBrowser, storageGet, storageSet
  };
})();
