/*
 * kita·booth — transfer lewat room:
 *  - frame custom dikirim per-potongan (frame-start / frame-chunk / frame-end / frame-ack)
 *  - foto dikirim dengan ack + retry (photo / photo-replace / photo-ack)
 * Semua pesan lewat PB.Room (terenkripsi & cuma diterima dari pasangan yang sah).
 */
(function () {
  'use strict';

  const PB = window.PB;
  const U = PB.Util;
  const S = PB.State;
  const state = S.state;
  const $ = S.$;
  const sleep = U.sleep;
  const setFrameStatus = (text) => PB.UI.setFrameStatus(text);

  /* ============================================================
   *  Frame custom (chunking)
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
    // tetap aktif kalau objeknya sama atau masih frame yang sama (id + jenis sama);
    // frame yang dinormalisasi ulang ke 3 pose tetap boleh lanjut terkirim
    const stillActive = () => state.activeFrame === frame || (!!state.activeFrame && state.activeFrame.kind === frame.kind && state.activeFrame.id === frame.id);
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
        if (!stillActive() || state.outgoingTransfer !== transferId) return;
        if (statusEl()) statusEl().textContent = chunks > 1
          ? `Mengirim frame ke pasangan… 0/${chunks}${attempt > 1 ? ' (ulang)' : ''}`
          : `Mengirim frame ke pasangan…${attempt > 1 ? ' (ulang)' : ''}`;
        let ok = await state.room.send({ type: 'frame-start', transferId, meta });
        for (let i = 0; i < chunks && ok; i++) {
          if (!stillActive() || state.outgoingTransfer !== transferId) return;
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
        statusEl().textContent = 'Frame belum terkirim ke pasangan — pilih frame yang sama di sana ya.';
      }
      U.toast('Frame belum terkirim otomatis ke pasangan. Minta pasangan membuka Pilihan Frame yang sama ya.', 'info', 5200);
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
        PB.Preview.applyRemoteFrame(frame);
        setFrameStatus(`✓ Frame "${frame.name}" dari pasangan siap dipakai`);
        U.toast(`Frame "${frame.name}" dari pasangan sudah masuk ✨`, 'success', 3200);
      } catch (err) {
        console.error('[kita-booth] frame decode:', err);
        setFrameStatus('Gagal memproses frame dari pasangan.');
      }
    }
  }

  /* ============================================================
   *  Foto (ack + retry)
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

  PB.Transfer = {
    waitFrameAck, sendCustomFrame, handleFrameMessage,
    waitPhotoAck, sendPhotoReliable
  };
})();
