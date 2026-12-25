/*
 * kita·booth — perakit aplikasi (orchestrator):
 * modul lain (state, ui, preview, session, transfer) sudah memuat alurnya;
 * di sini cuma: inisialisasi, binding tombol, dan API `PB.App` buat tes/embed.
 * Alur tetap: lobby -> pilih frame -> sesi foto (3 pose, countdown 5 detik,
 * retake 1 pose) -> unduh/bagikan PNG.
 */
(function () {
  'use strict';

  const PB = window.PB;
  const U = PB.Util;
  const S = PB.State;
  const UI = PB.UI;
  const state = S.state;
  const $ = S.$;
  const FIXED_POSES = S.FIXED_POSES;

  /* ============================================================
   *  Binding UI
   * ============================================================ */
  function bindEvents() {
    $('btn-create-room').addEventListener('click', PB.Session.createRoom);
    $('btn-join-room').addEventListener('click', PB.Session.joinRoom);
    $('btn-solo').addEventListener('click', PB.Session.startSolo);

    const codeInput = $('input-code');
    codeInput.addEventListener('input', () => {
      const pos = codeInput.selectionStart;
      const formatted = U.formatCode(codeInput.value);
      codeInput.value = formatted;
      if (typeof pos === 'number' && document.activeElement === codeInput) {
        try { codeInput.setSelectionRange(Math.min(formatted.length, pos + 1), Math.min(formatted.length, pos + 1)); } catch (e) { /* diam */ }
      }
    });
    codeInput.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') PB.Session.joinRoom(); });
    // Enter di kolom nama: kalau ada kode room (ketik sendiri ATAU dari link undangan ?room=)
    // berarti niatnya GABUNG — jangan pernah diam-diam membuat room baru.
    $('input-name').addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter') return;
      const typed = U.normalizeCode(codeInput.value || '');
      const invited = UI.readInviteParam();
      if (typed.length === 8 || invited) { PB.Session.joinRoom(); return; }
      if (typed.length > 0) {
        U.toast('Lengkapi kode room dulu ya — harus 8 karakter, contoh: ABCD-2345', 'info', 3000);
        codeInput.focus();
        return;
      }
      PB.Session.createRoom();
    });

    $('btn-leave').addEventListener('click', PB.Session.leaveRoom);
    $('btn-leave-frame').addEventListener('click', PB.Session.leaveRoom);
    $('btn-copy-code').addEventListener('click', async () => {
      if (state.mode !== 'room' || !state.room) return;
      const code = U.formatCode(state.room.code);
      const ok = await U.copyText(code);
      if (ok) U.toast(`Kode room disalin: ${code}`, 'success', 2200);
      else U.toast('Gagal menyalin. Kode room: ' + code, 'info', 3200);
    });
    const copyInvite = async () => {
      if (state.mode !== 'room' || !state.room) return;
      const link = UI.roomInviteLink(state.room.code);
      const ok = await U.copyText(link);
      if (ok) U.toast('Link undangan disalin 🔗 — kirim ke pasangan, tinggal klik!', 'success', 2800);
      else U.toast('Link: ' + link, 'info', 3800);
    };
    $('btn-copy-link').addEventListener('click', copyInvite);
    const copyLinkFrame = $('btn-copy-link-frame');
    if (copyLinkFrame) copyLinkFrame.addEventListener('click', copyInvite);

    $('btn-start').addEventListener('click', PB.Session.startSession);
    $('btn-cancel').addEventListener('click', PB.Session.cancelSession);
    $('btn-download').addEventListener('click', PB.Session.downloadStrip);
    $('btn-share').addEventListener('click', PB.Session.shareStrip);
    $('btn-retake').addEventListener('click', PB.Session.startRetake);
    $('btn-change-frame').addEventListener('click', () => {
      if (state.phase === 'running') { U.toast('Tunggu sesi selesai dulu ya.', 'info', 2200); return; }
      state.retakeSel = null;
      UI.showFramePage();
    });
    const goToPhoto = () => {
      if (state.mode === 'room' && !state.partner) { U.toast('Tunggu pasangan masuk dulu ya.', 'info', 2600); return; }
      UI.showPhotoPage();
      PB.Session.renderStripPreview();
      UI.updateControls();
    };
    $('btn-to-photo').addEventListener('click', goToPhoto);
    const stickyBtn = $('btn-to-photo-sticky');
    if (stickyBtn) stickyBtn.addEventListener('click', goToPhoto);
    $('btn-frame-random').addEventListener('click', () => {
      const g = PB.Preview.mountGallery();
      const pick = g ? g.random() : null;
      if (pick) PB.Preview.pickGalleryItem(pick);
    });

    $('btn-mirror').addEventListener('click', () => {
      state.mirror = !state.mirror;
      UI.updateMirrorUI();
      if (PB.RTC) PB.RTC.sendMirror(state.mirror);
    });
    const liveBtn = $('btn-live-preview');
    if (liveBtn) {
      liveBtn.addEventListener('click', () => {
        state.livePreviewOn = !state.livePreviewOn;
        UI.updateLivePreviewUI();
        PB.Session.syncLiveLoop();
        PB.Session.renderStripPreview();
      });
    }
    if (PB.RTC) PB.RTC.onStatus(() => UI.updateLivePreviewUI());
    $('btn-switch-cam').addEventListener('click', PB.Session.switchCamera);
    $('cam-placeholder').addEventListener('click', () => { if (!state.cameraReady) PB.Session.startCamera(); });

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
      const hit = S.activeSlots().find((s) => nx >= s.x && nx <= s.x + s.w && ny >= s.y && ny <= s.y + s.h) || null;
      if (!hit) { state.retakeSel = null; UI.updateControls(); PB.Session.renderStripPreview(); return; }
      const mine = S.retakeShooter(hit.who) === S.mySide();
      state.retakeSel = { who: hit.who, pose: hit.pose, mine };
      UI.updateControls();
      PB.Session.renderStripPreview();
    });

    $('toggle-date-frame').addEventListener('change', (ev) => {
      PB.Session.applyDateOn(!!ev.target.checked, { broadcast: true });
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
      chooseFrame: PB.Preview.chooseFrame,
      onFrameSaved: PB.Preview.onFrameSaved,
      reloadCustomFrames: PB.Preview.reloadCustomFrames,
      isSessionActive: () => state.view === 'room',
      getState: () => state
    };

    const savedName = S.storageGet('pb-name');
    if (savedName) $('input-name').value = savedName.slice(0, 16);

    bindEvents();
    UI.initHearts();
    UI.prefillInviteFromUrl();
    UI.updateConfigUI();

    await PB.Preview.reloadCustomFrames();
    state.activeFrame = S.modeFrame(S.defaultFrame());
    state.poseOption = FIXED_POSES;

    PB.Room.pingSupabase();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
