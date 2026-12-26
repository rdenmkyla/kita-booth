/*
 * WebRTC P2P video-only (audio: false) buat live preview kamu & pasangan.
 * Koneksi tetap nyala selama berdua di room (halaman Pilih Frame maupun Sesi Foto)
 * dan otomatis nyambung ulang kalau jaringan sempat putus.
 *
 * Signaling (rtc-ready, rtc-offer, rtc-answer, rtc-ice, rtc-mirror) numpang lewat
 * PB.Room yang sudah terenkripsi & terautentikasi.
 * ICE server: STUN publik + kredensial TURN sementara dari Cloudflare Worker
 * (PB_CONFIG.TURN_ENDPOINT, lihat cloudflare/turn-worker/).
 * Kalau WebRTC/TURN gagal, photobooth tetap jalan normal tanpa live video pasangan.
 */
(function () {
  'use strict';

  const PB = window.PB;
  const S = PB.State;
  const state = S.state;

  const STUN_FALLBACK = [
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' }
  ];
  const TURN_FETCH_TIMEOUT_MS = 3500;
  const ICE_REFRESH_MS = 6 * 60 * 60 * 1000; // kredensial Worker (TTL 24 jam) cukup di-cache 6 jam per halaman
  const ICE_FAIL_BACKOFF_MS = 60 * 1000;
  const RETRY_DELAY_MS = 1800;
  const MAX_RETRY = 8;

  let pc = null;
  let localStream = null;
  let remoteStream = null;
  let videoSender = null;
  let pendingIce = [];
  let makingOffer = false;
  let guestReady = false;
  let peerSid = null;
  let retryTimer = null;
  let retryCount = 0;
  let statusCbs = [];

  let iceServers = STUN_FALLBACK.slice();
  let iceFetchedAt = 0;
  let iceFailAt = 0;
  let iceFetchPromise = null;

  function notify() {
    statusCbs.forEach((cb) => { try { cb(state.rtcStatus); } catch (e) { /* diam */ } });
  }

  function setStatus(next) {
    const changed = state.rtcStatus !== next;
    state.rtcStatus = next;
    if (changed) notify();
  }

  function isSupported() {
    return typeof window.RTCPeerConnection === 'function';
  }

  function hasLiveLocalTrack() {
    if (!localStream || !localStream.getVideoTracks) return false;
    return localStream.getVideoTracks().some((t) => t && t.readyState === 'live');
  }

  function partnerVideoEls() {
    return Array.from(document.querySelectorAll('video[data-partner-video]'));
  }

  function attachRemoteStream(stream) {
    remoteStream = stream || null;
    partnerVideoEls().forEach((v) => {
      if (v.srcObject !== remoteStream) {
        try { v.srcObject = remoteStream; } catch (e) { /* diam */ }
      }
      if (remoteStream) {
        v.muted = true;
        v.playsInline = true;
        try {
          const p = v.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch (e) { /* diam */ }
      }
    });
    notify();
  }

  function hasRemoteVideo() {
    if (!remoteStream || !remoteStream.getVideoTracks) return false;
    return remoteStream.getVideoTracks().some((t) => t && t.readyState === 'live');
  }

  function getRemoteVideo() {
    if (!hasRemoteVideo()) return null;
    const els = partnerVideoEls();
    // pilih elemen yang lagi kelihatan (sumber offscreen di Pilih Frame / PiP di Sesi Foto)
    const preferredId = state.view === 'frame' ? 'partner-dock-video' : 'partner-video';
    els.sort((a, b) => (b.id === preferredId ? 1 : 0) - (a.id === preferredId ? 1 : 0));
    for (const v of els) {
      if (v && v.readyState >= 2 && (v.videoWidth || 0) > 0) return v;
    }
    return null;
  }

  async function ensureIceServers() {
    const cfg = window.PB_CONFIG || {};
    const endpoint = String(cfg.TURN_ENDPOINT || '').trim();
    if (!endpoint) return iceServers;
    if (iceFetchedAt && Date.now() - iceFetchedAt < ICE_REFRESH_MS) return iceServers;
    if (iceFailAt && Date.now() - iceFailAt < ICE_FAIL_BACKOFF_MS) return iceServers;
    if (iceFetchPromise) return iceFetchPromise;

    iceFetchPromise = (async () => {
      let timer = null;
      try {
        const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
        if (ctrl) timer = setTimeout(() => ctrl.abort(), TURN_FETCH_TIMEOUT_MS);
        const res = await fetch(endpoint, {
          method: 'GET',
          cache: 'no-store',
          signal: ctrl ? ctrl.signal : undefined
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data = await res.json();
        const list = Array.isArray(data && data.iceServers) ? data.iceServers.filter((s) => s && s.urls) : [];
        if (!list.length) throw new Error('daftar iceServers kosong');
        // jaga-jaga kalau Worker cuma mengembalikan TURN: tetap sediakan STUN cadangan
        const merged = list.map((s) => Object.assign({}, s));
        for (const fb of STUN_FALLBACK) {
          const url = String(fb.urls);
          const exists = merged.some((x) => {
            const urls = Array.isArray(x.urls) ? x.urls : [x.urls];
            return urls.some((u) => String(u).split('?')[0] === url);
          });
          if (!exists) merged.push({ urls: url });
        }
        iceServers = merged;
        iceFetchedAt = Date.now();
        iceFailAt = 0;
        console.info('[kita-booth] kredensial TURN Cloudflare siap dipakai');
      } catch (e) {
        iceFailAt = Date.now();
        console.warn('[kita-booth] gagal ambil kredensial TURN, pakai STUN saja:', (e && e.message) || e);
      } finally {
        if (timer) clearTimeout(timer);
        iceFetchPromise = null;
      }
      return iceServers;
    })();
    return iceFetchPromise;
  }

  function clearRetry() {
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  }

  function resetRetryCount() {
    retryCount = 0;
  }

  function scheduleRetry(delay = RETRY_DELAY_MS) {
    if (retryTimer) return;
    if (state.mode !== 'room' || !state.partner) return;
    if (retryCount >= MAX_RETRY) return;
    const sid = state.partner.sid;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (state.mode !== 'room' || !state.partner || state.partner.sid !== sid) return;
      if (!hasLiveLocalTrack()) return;
      retryCount++;
      if (state.role === 'host') {
        if (!guestReady) return;
        startOffer(true);
      } else {
        sendSignal({ type: 'rtc-ready', mirror: !!state.mirror, restart: true });
        // kalau host belum juga mengirim offer baru, coba lagi sebentar lagi (dibatasi MAX_RETRY)
        if (!pc || pc.connectionState !== 'connected') scheduleRetry(3000);
      }
    }, delay);
  }

  function plainSdp(desc) {
    return { type: String(desc.type), sdp: String(desc.sdp) };
  }

  function sendSignal(payload) {
    if (state.mode !== 'room' || !state.room || !state.partner) return;
    state.room.send(payload).catch(() => {});
  }

  function teardownPeer(keepPending) {
    makingOffer = false;
    if (!keepPending) pendingIce = [];
    videoSender = null;
    if (pc) {
      try {
        pc.onicecandidate = null;
        pc.ontrack = null;
        pc.onconnectionstatechange = null;
        pc.oniceconnectionstatechange = null;
        pc.close();
      } catch (e) { /* diam */ }
      pc = null;
    }
    attachRemoteStream(null);
  }

  function closePeer() {
    clearRetry();
    resetRetryCount();
    teardownPeer(false);
    setStatus('idle');
  }

  function createPeer(keepPending = false) {
    teardownPeer(keepPending);
    if (!isSupported()) {
      setStatus('unavailable');
      return null;
    }
    let conn;
    try {
      conn = new RTCPeerConnection({ iceServers: iceServers.slice() });
    } catch (e) {
      console.warn('[kita-booth] RTCPeerConnection gagal dibuat:', (e && e.message) || e);
      setStatus('failed');
      return null;
    }
    pc = conn;
    setStatus('connecting');

    if (hasLiveLocalTrack()) {
      try {
        videoSender = conn.addTrack(localStream.getVideoTracks()[0], localStream);
      } catch (e) {
        videoSender = null;
      }
    }

    conn.ontrack = (ev) => {
      if (pc !== conn) return;
      const stream = (ev.streams && ev.streams[0]) || (ev.track ? new MediaStream([ev.track]) : null);
      if (stream) {
        attachRemoteStream(stream);
        resetRetryCount();
        setStatus('connected');
      }
    };

    conn.onicecandidate = (ev) => {
      if (pc !== conn || !ev.candidate) return;
      sendSignal({ type: 'rtc-ice', candidate: ev.candidate.toJSON ? ev.candidate.toJSON() : ev.candidate });
    };

    conn.onconnectionstatechange = () => {
      if (pc !== conn) return;
      const st = conn.connectionState;
      if (st === 'connected') {
        clearRetry();
        resetRetryCount();
        setStatus('connected');
      } else if (st === 'connecting' || st === 'new') {
        setStatus('connecting');
      } else if (st === 'failed' || st === 'disconnected') {
        setStatus('failed');
        scheduleRetry();
      } else if (st === 'closed') {
        setStatus('idle');
      }
    };

    return conn;
  }

  async function startOffer(force = false) {
    if (state.mode !== 'room' || state.role !== 'host' || !state.partner) return;
    if (!isSupported()) { setStatus('unavailable'); return; }
    if (!hasLiveLocalTrack() || !guestReady) return;
    if (makingOffer) return;
    if (!force) {
      if (pc && pc.connectionState !== 'failed' && pc.connectionState !== 'disconnected' && pc.connectionState !== 'closed') return;
    } else if (pc && (pc.connectionState === 'new' || pc.connectionState === 'connecting')) {
      return; // masih ada percobaan yang jalan; biar watchdog/retry yang lanjut
    }

    makingOffer = true;
    try {
      await ensureIceServers();
      if (state.mode !== 'room' || state.role !== 'host' || !state.partner || !hasLiveLocalTrack() || !guestReady) return;
      const conn = createPeer(false);
      if (!conn) return;
      const offer = await conn.createOffer({ offerToReceiveAudio: false, offerToReceiveVideo: true });
      if (pc !== conn) return;
      await conn.setLocalDescription(offer);
      sendSignal({ type: 'rtc-offer', sdp: plainSdp(conn.localDescription), mirror: !!state.mirror });
      // watchdog: kalau ICE belum juga nyambung, paksa ulang
      setTimeout(() => {
        if (pc === conn && (conn.connectionState === 'new' || conn.connectionState === 'connecting')) {
          setStatus('failed');
          scheduleRetry(600);
        }
      }, 8000);
    } catch (e) {
      console.warn('[kita-booth] rtc offer gagal:', (e && e.message) || e);
      setStatus('failed');
      scheduleRetry();
    } finally {
      makingOffer = false;
    }
  }

  async function flushIce(conn) {
    while (pendingIce.length && pc === conn && conn.remoteDescription) {
      const c = pendingIce.shift();
      try { await conn.addIceCandidate(c); } catch (e) { /* diam */ }
    }
  }

  async function handleSignal(msg) {
    if (!msg || typeof msg.type !== 'string') return;
    if (state.mode !== 'room' || !state.room) return;

    if (msg.type === 'rtc-mirror') {
      const next = !!msg.mirror;
      if (state.partnerMirror !== next) {
        state.partnerMirror = next;
        notify();
      }
      return;
    }

    if (msg.type === 'rtc-ready') {
      if (typeof msg.mirror === 'boolean') {
        const changed = state.partnerMirror !== !!msg.mirror;
        state.partnerMirror = !!msg.mirror;
        if (changed) notify();
      }
      if (state.role === 'host') {
        guestReady = true;
        const needsOffer = !pc
          || pc.connectionState === 'failed'
          || pc.connectionState === 'disconnected'
          || pc.connectionState === 'closed'
          || !!msg.restart;
        if (needsOffer) await startOffer(true);
        else await startOffer(false);
      }
      return;
    }

    if (msg.type === 'rtc-offer') {
      if (typeof msg.mirror === 'boolean') {
        const changed = state.partnerMirror !== !!msg.mirror;
        state.partnerMirror = !!msg.mirror;
        if (changed) notify();
      }
      if (state.role !== 'guest') return;
      if (!isSupported()) { setStatus('unavailable'); return; }
      await ensureIceServers();
      if (state.mode !== 'room' || !state.room) return;
      const conn = createPeer(true);
      if (!conn) return;
      try {
        await conn.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        await flushIce(conn);
        const answer = await conn.createAnswer();
        if (pc !== conn) return;
        await conn.setLocalDescription(answer);
        sendSignal({ type: 'rtc-answer', sdp: plainSdp(conn.localDescription), mirror: !!state.mirror });
      } catch (e) {
        console.warn('[kita-booth] rtc answer gagal:', (e && e.message) || e);
        setStatus('failed');
        scheduleRetry();
      }
      return;
    }

    if (msg.type === 'rtc-answer') {
      if (typeof msg.mirror === 'boolean') {
        const changed = state.partnerMirror !== !!msg.mirror;
        state.partnerMirror = !!msg.mirror;
        if (changed) notify();
      }
      if (!pc) return;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        await flushIce(pc);
      } catch (e) {
        console.warn('[kita-booth] rtc setRemoteDescription answer:', (e && e.message) || e);
      }
      return;
    }

    if (msg.type === 'rtc-ice' && msg.candidate) {
      let cand;
      try { cand = new RTCIceCandidate(msg.candidate); } catch (e) { return; }
      if (pc && pc.remoteDescription) {
        try { await pc.addIceCandidate(cand); } catch (e) { /* diam */ }
      } else {
        pendingIce.push(cand);
      }
    }
  }

  function setLocalStream(stream) {
    localStream = stream || null;
    const track = localStream && localStream.getVideoTracks ? localStream.getVideoTracks()[0] : null;
    const live = !!(track && track.readyState === 'live');

    if (pc && live) {
      if (videoSender && typeof videoSender.replaceTrack === 'function') {
        // ganti kamera: cukup ganti track, koneksi tetap jalan tanpa putus
        videoSender.replaceTrack(track).catch(() => {});
        return;
      }
      // pc sudah ada tapi belum punya pengirim video -> perlu negosiasi ulang
      teardownPeer(false);
      if (state.mode === 'room' && state.partner) {
        if (state.role === 'host') startOffer(true);
        else sendSignal({ type: 'rtc-ready', mirror: !!state.mirror, restart: true });
      }
      return;
    }

    if (state.mode === 'room' && state.partner && live) {
      if (state.role === 'host') {
        startOffer(false);
      } else {
        sendSignal({ type: 'rtc-ready', mirror: !!state.mirror });
      }
    }
  }

  function onPartnerChange(partner) {
    const sid = partner && partner.sid ? partner.sid : null;
    if (!partner) {
      guestReady = false;
      peerSid = null;
      clearRetry();
      resetRetryCount();
      teardownPeer(false);
      setStatus('idle');
      return;
    }
    if (state.mode !== 'room') return;

    if (sid !== peerSid) {
      // partner baru (atau sebelumnya sempat offline): mulai koneksi dari bersih
      if (peerSid) guestReady = false;
      clearRetry();
      resetRetryCount();
      teardownPeer(false);
      peerSid = sid;
    }

    if (state.role === 'host') {
      // rtc-ready dari tamu bisa datang sebelum presence host ter-update -> hormati guestReady
      if (guestReady && hasLiveLocalTrack()) startOffer(false);
    } else if (hasLiveLocalTrack()) {
      sendSignal({ type: 'rtc-ready', mirror: !!state.mirror });
    }
  }

  function sendMirror(mirror) {
    sendSignal({ type: 'rtc-mirror', mirror: !!mirror });
  }

  function close() {
    clearRetry();
    resetRetryCount();
    guestReady = false;
    peerSid = null;
    localStream = null;
    teardownPeer(false);
    setStatus('idle');
  }

  function onStatus(cb) {
    if (typeof cb === 'function') statusCbs.push(cb);
  }

  function getDebugState() {
    return {
      rtcStatus: state.rtcStatus,
      pcState: pc ? pc.connectionState : null,
      iceState: pc ? pc.iceConnectionState : null,
      guestReady,
      peerSid,
      hasLocalTrack: hasLiveLocalTrack(),
      hasRemoteVideo: hasRemoteVideo(),
      iceUrls: iceServers.map((s) => {
        const u = Array.isArray(s.urls) ? s.urls : [s.urls];
        return u.map(String).join(' | ');
      }),
      turnFromWorker: iceFetchedAt > 0
    };
  }

  PB.RTC = {
    setLocalStream,
    onPartnerChange,
    handleSignal,
    sendMirror,
    getRemoteVideo,
    hasRemoteVideo,
    ensureIceServers,
    close,
    onStatus,
    isSupported,
    getDebugState
  };
})();
