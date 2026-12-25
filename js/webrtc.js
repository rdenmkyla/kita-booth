/*
 * WebRTC P2P video-only (audio: false) buat live preview pasangan di dalam frame.
 * Signaling (rtc-ready, rtc-offer, rtc-answer, rtc-ice, rtc-mirror) numpang lewat
 * PB.Room yang sudah terenkripsi & terautentikasi.
 * Jika WebRTC gagal/diblokir NAT, photobooth tetap jalan normal tanpa live video pasangan.
 */
(function () {
  'use strict';

  const PB = window.PB;
  const S = PB.State;
  const state = S.state;

  const ICE_SERVERS = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' }
  ];

  let pc = null;
  let localStream = null;
  let remoteStream = null;
  let remoteVideoEl = null;
  let videoSender = null;
  let pendingIce = [];
  let makingOffer = false;
  let statusCbs = [];

  function setStatus(next) {
    if (state.rtcStatus === next) return;
    state.rtcStatus = next;
    statusCbs.forEach((cb) => { try { cb(next); } catch (e) { /* diam */ } });
  }

  function ensureVideoEl() {
    if (!remoteVideoEl) {
      remoteVideoEl = document.getElementById('partner-video');
    }
    return remoteVideoEl;
  }

  function isSupported() {
    return typeof window.RTCPeerConnection === 'function';
  }

  function attachRemoteStream(stream) {
    remoteStream = stream || null;
    const v = ensureVideoEl();
    if (!v) return;
    if (v.srcObject !== remoteStream) {
      v.srcObject = remoteStream;
    }
    if (remoteStream) {
      v.muted = true;
      v.playsInline = true;
      v.play().catch(() => {});
    }
  }

  function closePeer() {
    makingOffer = false;
    pendingIce = [];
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
    setStatus('idle');
  }

  function sendSignal(payload) {
    if (state.mode !== 'room' || !state.room || !state.partner) return;
    state.room.send(payload).catch(() => {});
  }

  function createPeer() {
    closePeer();
    if (!isSupported()) {
      setStatus('unavailable');
      return null;
    }
    const conn = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    pc = conn;
    setStatus('connecting');

    const track = localStream && localStream.getVideoTracks ? localStream.getVideoTracks()[0] : null;
    if (track && track.readyState === 'live') {
      videoSender = conn.addTrack(track, localStream);
    }

    conn.ontrack = (ev) => {
      if (pc !== conn) return;
      const stream = (ev.streams && ev.streams[0]) || (ev.track ? new MediaStream([ev.track]) : null);
      if (stream) {
        attachRemoteStream(stream);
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
        setStatus('connected');
      } else if (st === 'connecting') {
        setStatus('connecting');
      } else if (st === 'failed' || st === 'disconnected') {
        setStatus('failed');
      } else if (st === 'closed') {
        setStatus('idle');
      }
    };

    return conn;
  }

  async function startOffer() {
    if (state.mode !== 'room' || state.role !== 'host' || !state.partner) return;
    if (!isSupported()) { setStatus('unavailable'); return; }
    const track = localStream && localStream.getVideoTracks ? localStream.getVideoTracks()[0] : null;
    if (!track || track.readyState !== 'live') return;
    if (makingOffer) return;

    const conn = pc || createPeer();
    if (!conn) return;
    try {
      makingOffer = true;
      setStatus('connecting');
      const offer = await conn.createOffer({ offerToReceiveAudio: false, offerToReceiveVideo: true });
      if (pc !== conn) return;
      await conn.setLocalDescription(offer);
      sendSignal({ type: 'rtc-offer', sdp: conn.localDescription, mirror: !!state.mirror });
    } catch (e) {
      console.warn('[kita-booth] rtc offer gagal:', e && e.message || e);
      setStatus('failed');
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
      state.partnerMirror = !!msg.mirror;
      return;
    }

    if (msg.type === 'rtc-ready') {
      if (typeof msg.mirror === 'boolean') state.partnerMirror = msg.mirror;
      if (state.role === 'host') {
        await startOffer();
      }
      return;
    }

    if (msg.type === 'rtc-offer') {
      if (typeof msg.mirror === 'boolean') state.partnerMirror = msg.mirror;
      if (!isSupported()) { setStatus('unavailable'); return; }
      const conn = createPeer();
      if (!conn) return;
      try {
        await conn.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        await flushIce(conn);
        const answer = await conn.createAnswer();
        if (pc !== conn) return;
        await conn.setLocalDescription(answer);
        sendSignal({ type: 'rtc-answer', sdp: conn.localDescription, mirror: !!state.mirror });
      } catch (e) {
        console.warn('[kita-booth] rtc answer gagal:', e && e.message || e);
        setStatus('failed');
      }
      return;
    }

    if (msg.type === 'rtc-answer') {
      if (typeof msg.mirror === 'boolean') state.partnerMirror = msg.mirror;
      if (!pc) return;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        await flushIce(pc);
      } catch (e) {
        console.warn('[kita-booth] rtc setRemoteDescription answer:', e && e.message || e);
      }
      return;
    }

    if (msg.type === 'rtc-ice' && msg.candidate) {
      const cand = new RTCIceCandidate(msg.candidate);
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
    if (pc && track && track.readyState === 'live') {
      if (videoSender && typeof videoSender.replaceTrack === 'function') {
        videoSender.replaceTrack(track).catch(() => {});
      } else {
        try { videoSender = pc.addTrack(track, localStream); } catch (e) { /* diam */ }
      }
    }
    if (state.mode === 'room' && state.partner && track && track.readyState === 'live') {
      if (state.role === 'host') {
        if (!pc) startOffer();
      } else {
        sendSignal({ type: 'rtc-ready', mirror: !!state.mirror });
      }
    }
  }

  function onPartnerChange(partner) {
    if (!partner) {
      closePeer();
      return;
    }
    if (state.mode !== 'room') return;
    const track = localStream && localStream.getVideoTracks ? localStream.getVideoTracks()[0] : null;
    if (state.role === 'host') {
      if (track && track.readyState === 'live') startOffer();
    } else {
      sendSignal({ type: 'rtc-ready', mirror: !!state.mirror });
    }
  }

  function sendMirror(mirror) {
    sendSignal({ type: 'rtc-mirror', mirror: !!mirror });
  }

  function getRemoteVideo() {
    const v = ensureVideoEl();
    if (!v || !remoteStream || v.readyState < 2) return null;
    return v;
  }

  function onStatus(cb) {
    statusCbs.push(cb);
  }

  PB.RTC = {
    setLocalStream,
    onPartnerChange,
    handleSignal,
    sendMirror,
    getRemoteVideo,
    close: closePeer,
    onStatus,
    isSupported
  };
})();
