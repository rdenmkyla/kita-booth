/*
 * Transport room kita·booth — aman berdua.
 *
 * Alur:
 *  1. "Lobby" (topik dari kode room) cuma buat handshake:
 *     - tamu kirim join-request (kunci publik ECDH sekali pakai)
 *     - pembuat room mengangkat SATU tamu pertama; tamu ke-3 dst ditolak (room-full)
 *     - pembuat room membuat token channel acak (256-bit), dienkripsi ke kunci tamu
 *       (ECDH P-256 + AES-GCM) lalu dikirim di room-admit
 *  2. "Channel aman" (topik = kode + token acak) dipakai buat presence, frame & foto.
 *     Yang cuma tahu kode room nggak bisa ikut karena nggak tahu tokennya.
 *     Di Supabase channel-nya private:true (butuh RLS realtime.messages, lihat README);
 *     kalau RLS belum dipasang, otomatis jatuh ke channel publik bertoken acak.
 *  3. Semua pesan cuma diterima dari sid pasangan yang sah (host <-> tamu yang diangkat);
 *     pesan dari sid asing dibuang.
 *  4. Mode lokal (?local=1): BroadcastChannel, protokol & pengangkatan sama.
 *
 * Semua foto & frame cuma lewat broadcast (ephemeral) — nggak disimpan di server.
 */
(function () {
  'use strict';

  const PB = window.PB;
  const U = PB.Util;

  const EVENT = 'pb';
  const ADMIT_TIMEOUT_MS = 12000;
  const PRIVATE_CACHE_KEY = 'pb-private-chan';
  const PRIVATE_CACHE_TTL = 5 * 60 * 1000;
  let supabaseClient = null;
  let clientKey = '';

  // status channel privat di-cache sebentar di localStorage biar tab/device nggak
  // buang waktu nyoba channel privat yang memang belum diizinkan RLS
  function readPrivateSupport() {
    try {
      const raw = localStorage.getItem(PRIVATE_CACHE_KEY);
      if (!raw) return null;
      const [val, ts] = raw.split('@');
      if (!ts || Date.now() - Number(ts) > PRIVATE_CACHE_TTL) return null;
      if (val === '1') return true;
      if (val === '0') return false;
    } catch (e) { /* diam */ }
    return null;
  }
  function rememberPrivateSupport(v) {
    try { localStorage.setItem(PRIVATE_CACHE_KEY, (v ? '1' : '0') + '@' + Date.now()); } catch (e) { /* diam */ }
  }
  let privateSupported = readPrivateSupport(); // null = belum dicoba, true = jalan, false = belum ada RLS

  function getSupabaseConfig() {
    const cfg = window.PB_CONFIG || {};
    return {
      url: String(cfg.SUPABASE_URL || '').trim().replace(/\/+$/, ''),
      anonKey: String(cfg.SUPABASE_ANON_KEY || '').trim()
    };
  }

  function isConfigReady() {
    const { url, anonKey } = getSupabaseConfig();
    return !!(url && anonKey && /^https?:\/\//i.test(url));
  }

  function getClient() {
    if (!window.supabase || typeof window.supabase.createClient !== 'function') {
      throw new Error('Library Supabase belum termuat (cek vendor/supabase.js)');
    }
    const { url, anonKey } = getSupabaseConfig();
    if (!url || !anonKey) throw new Error('Supabase belum diatur di js/config.js');
    const key = url + '|' + anonKey;
    if (!supabaseClient || clientKey !== key) {
      supabaseClient = window.supabase.createClient(url, anonKey, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
      });
      clientKey = key;
    }
    return supabaseClient;
  }

  function roomError(code, message) {
    const err = new Error(message || code);
    err.code = code;
    return err;
  }

  function isAuthError(text) {
    return /unauthor|permission|row-level|rls|forbidden|not allowed|denied/i.test(String(text || ''));
  }

  /* ============================================================
   *  Crypto kecil: ECDH P-256 + AES-GCM buat bungkus token channel
   * ============================================================ */
  const HAS_SUBTLE = !!(window.crypto && window.crypto.subtle && typeof window.crypto.subtle.generateKey === 'function');

  function b64url(bytes) {
    const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let s = '';
    for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }

  function unb64url(str) {
    const clean = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
    const pad = '='.repeat((4 - (clean.length % 4)) % 4);
    const raw = atob(clean + pad);
    const u = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) u[i] = raw.charCodeAt(i);
    return u;
  }

  function newToken() {
    const b = new Uint8Array(24);
    window.crypto.getRandomValues(b);
    return b64url(b);
  }

  async function makeKeyPair() {
    return window.crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveKey']);
  }

  async function exportPub(pair) {
    const raw = await window.crypto.subtle.exportKey('raw', pair.publicKey);
    return b64url(raw);
  }

  async function deriveAes(privateKey, peerPubB64) {
    const pub = await window.crypto.subtle.importKey(
      'raw', unb64url(peerPubB64), { name: 'ECDH', namedCurve: 'P-256' }, false, []
    );
    return window.crypto.subtle.deriveKey(
      { name: 'ECDH', public: pub }, privateKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']
    );
  }

  async function sealToken(aesKey, token) {
    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await window.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, new TextEncoder().encode(token)));
    const out = new Uint8Array(12 + ct.length);
    out.set(iv, 0);
    out.set(ct, 12);
    return b64url(out);
  }

  async function openToken(aesKey, sealed) {
    const buf = unb64url(sealed);
    if (buf.length < 12 + 16) throw new Error('sealed tidak valid');
    const iv = buf.slice(0, 12);
    const ct = buf.slice(12);
    const pt = await window.crypto.subtle.decrypt({ name: 'AES-GCM', iv }, aesKey, ct);
    return new TextDecoder().decode(pt);
  }

  const TOKEN_RE = /^[A-Za-z0-9_-]{16,64}$/;

  /* ============================================================
   *  Topik channel
   * ============================================================ */
  function lobbyTopic(kind, code) {
    return kind === 'local' ? 'kitabooth-local:lobby:' + code : 'room:lobby:' + code;
  }
  function secureTopic(kind, code, token) {
    return kind === 'local' ? 'kitabooth-local:sec:' + code + ':' + token : 'room:sec:' + code + ':' + token;
  }

  /* ============================================================
   *  SupabaseTransport — satu channel (lobby atau channel aman)
   *  Semua pesan dibungkus { from: sid, data: payload }.
   * ============================================================ */
  class SupabaseTransport {
    constructor({ topic, sid, info }) {
      this.kind = 'supabase';
      this.sid = sid;
      this.info = info;
      this.topic = topic;
      this.msgCbs = [];
      this.presenceCbs = [];
      this.statusCbs = [];
      this.left = false;
      this.channel = null;
      this.privateMode = false;
      this._attemptId = 0;
    }

    _build(priv) {
      const client = getClient();
      this.client = client;
      const channel = client.channel(this.topic, {
        config: {
          private: !!priv,
          broadcast: { self: false, ack: true },
          presence: { key: this.sid }
        }
      });
      channel.on('broadcast', { event: EVENT }, (msg) => {
        const env = msg && msg.payload;
        if (!env || typeof env.from !== 'string' || !env.data || typeof env.data !== 'object') return;
        this.msgCbs.forEach((cb) => { try { cb({ from: env.from, data: env.data }); } catch (e) { console.error(e); } });
      });
      channel.on('presence', { event: 'sync' }, () => this._emitPresence());
      channel.on('presence', { event: 'join' }, () => this._emitPresence());
      channel.on('presence', { event: 'leave' }, () => this._emitPresence());
      this.channel = channel;
      this.privateMode = !!priv;
    }

    _dropChannel() {
      const ch = this.channel;
      this.channel = null;
      if (!ch) return;
      try { const p = ch.untrack(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* diam */ }
      try { const p = this.client.removeChannel(ch); if (p && p.catch) p.catch(() => {}); } catch (e) { /* diam */ }
    }

    connect() {
      const tryPrivate = privateSupported !== false;
      return this._attempt(tryPrivate, true);
    }

    _attempt(priv, allowFallback) {
      this._dropChannel();
      this._build(priv);
      const attemptId = ++this._attemptId;
      const channel = this.channel;
      return new Promise((resolve, reject) => {
        let settled = false;
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          reject(roomError('connect-timeout', 'Koneksi ke layanan room timeout'));
        }, 12000);

        channel.subscribe(async (status, subErr) => {
          if (this.left || attemptId !== this._attemptId) return;
          // status error saat masih nyoba privat→publik jangan diteruskan ke UI
          if (status === 'SUBSCRIBED' || settled) {
            this.statusCbs.forEach((cb) => { try { cb(status); } catch (e) { console.error(e); } });
          }
          if (status === 'SUBSCRIBED') {
            if (priv) { privateSupported = true; rememberPrivateSupport(true); }
            try { await channel.track(Object.assign({}, this.info, { sid: this.sid })); } catch (e) { /* presence opsional */ }
            if (settled || this.left || attemptId !== this._attemptId) return;
            settled = true;
            clearTimeout(timer);
            resolve();
            // beri sedikit waktu presence tersinkron
            setTimeout(() => { if (!this.left && attemptId === this._attemptId) this._emitPresence(); }, 80);
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            if (settled) return;
            const detail = (subErr && (subErr.message || String(subErr))) || '';
            const authFail = !!priv && isAuthError(detail);
            if (authFail && allowFallback) {
              // RLS realtime.messages belum dipasang → channel publik bertoken acak
              settled = true;
              clearTimeout(timer);
              privateSupported = false;
              rememberPrivateSupport(false);
              console.info('[kita-booth] channel privat belum diizinkan — pakai channel publik bertoken acak (pasang SQL di README bagian Keamanan buat mengaktifkan channel privat).');
              this._attempt(false, false).then(resolve, reject);
              return;
            }
            settled = true;
            clearTimeout(timer);
            if (authFail) reject(roomError('room-locked', 'Channel privat ditolak: ' + detail));
            else reject(roomError('connect-failed', 'Gagal menyambung ke room (status: ' + status + (detail ? ': ' + detail : '') + ')'));
          }
        });
      });
    }

    _presences() {
      try {
        const state = this.channel && this.channel.presenceState ? (this.channel.presenceState() || {}) : {};
        const out = [];
        for (const key of Object.keys(state)) {
          const arr = state[key] || [];
          for (const p of arr) {
            if (!p) continue;
            const sid = p.sid || key;
            if (sid) out.push({ sid, name: p.name || 'Pasangan', isHost: !!p.isHost, joinedAt: Number(p.joinedAt) || 0 });
          }
        }
        return out;
      } catch (e) {
        return [];
      }
    }

    _emitPresence() {
      if (this.left) return;
      const peers = this._presences().filter((p) => p.sid !== this.sid);
      this.presenceCbs.forEach((cb) => { try { cb(peers); } catch (e) { console.error(e); } });
    }

    onMessage(cb) { this.msgCbs.push(cb); }
    onPresence(cb) { this.presenceCbs.push(cb); }
    onStatus(cb) { this.statusCbs.push(cb); }

    async send(payload) {
      if (this.left || !this.channel) return false;
      try {
        const res = await Promise.race([
          this.channel.send({ type: 'broadcast', event: EVENT, payload: { from: this.sid, data: payload } }),
          U.sleep(3000).then(() => 'timeout')
        ]);
        return res === 'ok';
      } catch (e) {
        console.warn('[kita-booth] gagal kirim pesan:', e);
        return false;
      }
    }

    leave() {
      if (this.left) return;
      this.left = true;
      this._attemptId++;
      this._dropChannel();
    }
  }

  /* ============================================================
   *  LocalTransport (BroadcastChannel; 2 tab di browser yang sama)
   * ============================================================ */
  class LocalTransport {
    constructor({ topic, sid, info }) {
      this.kind = 'local';
      this.sid = sid;
      this.info = info;
      this.topic = topic;
      this.msgCbs = [];
      this.presenceCbs = [];
      this.statusCbs = [];
      this.peers = new Map();
      this.left = false;

      this.bc = new BroadcastChannel(this.topic);
      this.bc.onmessage = (ev) => this._onMessage(ev.data);
      this.heartbeat = setInterval(() => {
        if (this.left) return;
        this._postPresence();
        this._prune();
      }, 900);
    }

    _onMessage(m) {
      if (!m || !m.kind || this.left) return;
      if (m.kind === 'presence') {
        if (m.sid === this.sid) return;
        this.peers.set(m.sid, {
          sid: m.sid, name: m.name || 'Pasangan', isHost: !!m.isHost,
          joinedAt: Number(m.joinedAt) || 0, ts: Date.now()
        });
        this._emitPresence();
      } else if (m.kind === 'leave') {
        if (m.sid === this.sid) return;
        if (this.peers.delete(m.sid)) this._emitPresence();
      } else if (m.kind === 'msg') {
        if (m.sid === this.sid) return;
        this._postPresence(); // biar pengirim cepat kenal balik
        this.msgCbs.forEach((cb) => { try { cb({ from: m.sid, data: m.payload }); } catch (e) { console.error(e); } });
      }
    }

    _postPresence() {
      try {
        this.bc.postMessage({
          kind: 'presence', sid: this.sid, name: this.info.name,
          isHost: !!this.info.isHost, joinedAt: this.info.joinedAt || 0
        });
      } catch (e) { /* diam */ }
    }

    _prune() {
      let changed = false;
      const now = Date.now();
      for (const [sid, p] of this.peers) {
        if (now - p.ts > 3600) { this.peers.delete(sid); changed = true; }
      }
      if (changed) this._emitPresence();
    }

    _emitPresence() {
      if (this.left) return;
      const list = Array.from(this.peers.values()).map((p) => ({ sid: p.sid, name: p.name, isHost: p.isHost, joinedAt: p.joinedAt }));
      this.presenceCbs.forEach((cb) => { try { cb(list); } catch (e) { console.error(e); } });
    }

    async connect() {
      this.statusCbs.forEach((cb) => { try { cb('SUBSCRIBED'); } catch (e) { /* diam */ } });
      this._postPresence();
    }

    onMessage(cb) { this.msgCbs.push(cb); }
    onPresence(cb) { this.presenceCbs.push(cb); }
    onStatus(cb) { this.statusCbs.push(cb); }

    async send(payload) {
      if (this.left) return false;
      try {
        this.bc.postMessage({ kind: 'msg', sid: this.sid, payload });
        return true;
      } catch (e) {
        return false;
      }
    }

    leave() {
      if (this.left) return;
      this.left = true;
      clearInterval(this.heartbeat);
      try { this.bc.postMessage({ kind: 'leave', sid: this.sid }); } catch (e) { /* diam */ }
      try { this.bc.close(); } catch (e) { /* diam */ }
    }
  }

  function createTransport(kind, topic, sid, info) {
    return kind === 'local'
      ? new LocalTransport({ topic, sid, info })
      : new SupabaseTransport({ topic, sid, info });
  }

  /* ============================================================
   *  Room: lobby handshake + channel aman + gating pasangan
   * ============================================================ */
  class Room {
    constructor({ code, sid, role, kind, info }) {
      this.code = code;
      this.sid = sid;
      this.role = role; // 'host' | 'guest'
      this.kind = kind; // 'supabase' | 'local'
      this.info = info;
      this.partner = null;
      this.left = false;
      this.listeners = { message: [], partner: [], status: [] };

      this.lobby = null;
      this.secure = null;
      this.lobbyPeers = [];
      this.securePeers = [];

      this.guestSid = null;   // host: tamu yang diangkat (maks 1)
      this.hostSid = null;    // guest: host yang mengangkat
      this.admitted = false;  // guest: sudah dapat token & masuk channel aman
      this.connecting = false;
      this.joinTimer = null;
      this.goneTimer = null;
      this.deniedAt = new Map();
      this.admitMsg = null;
      this.guestPair = null;
      this._admitResolve = null;
      this._admitReject = null;
      this._deniedErr = null;
      this._connecting = null;
    }

    on(evt, cb) {
      if (!this.listeners[evt]) this.listeners[evt] = [];
      this.listeners[evt].push(cb);
      return this;
    }

    _emit(evt, data) {
      const arr = this.listeners[evt] || [];
      for (const cb of arr) {
        try { cb(data); } catch (e) { console.error(e); }
      }
    }

    _setPartner(partner) {
      const prev = this.partner;
      const next = partner || null;
      const same = (!prev && !next) || (prev && next && prev.sid === next.sid && prev.name === next.name);
      if (same) return;
      this.partner = next;
      this._emit('partner', next);
    }

    /* ---------- lobby ---------- */
    async connectLobby() {
      const t = createTransport(this.kind, lobbyTopic(this.kind, this.code), this.sid, this.info);
      this.lobby = t;
      t.onMessage((env) => this._onLobbyMessage(env));
      t.onPresence((peers) => this._onLobbyPresence(peers));
      await t.connect();
    }

    _onLobbyPresence(peers) {
      const list = Array.isArray(peers) ? peers.filter((p) => p && p.sid && p.sid !== this.sid) : [];
      this.lobbyPeers = list;
    }

    _onLobbyMessage(env) {
      if (this.left || !env || typeof env.from !== 'string' || !env.data || typeof env.data !== 'object') return;
      const from = env.from;
      const msg = env.data;
      if (from === this.sid) return;
      if (this.role === 'host') {
        if (msg.type === 'join-request') this._onJoinRequest(from, msg);
        return;
      }
      // guest: cuma terima room-admit / room-deny dari host.
      // Presence Supabase bisa telat beberapa detik; kalau pengirim belum tercatat
      // di presence, pesan tetap diterima biar nggak nunggu (pesan cuma datang dari
      // pengirim di topik lobby yang tahu kode room). Kalau presence sudah kelihatan
      // dan pengirim itu jelas bukan host, buang.
      if (msg.type === 'room-admit' && msg.to === this.sid) {
        if (this.admitted || this._connecting) return;
        const peer = this.lobbyPeers.find((p) => p.sid === from);
        if (peer && !peer.isHost) return;
        if (!this._connecting) {
          this._connecting = this._acceptAdmit(from, msg).catch((e) => {
            console.warn('[kita-booth] gagal memproses pengangkatan:', e && e.message || e);
          }).finally(() => { this._connecting = null; });
        }
      } else if (msg.type === 'room-deny' && msg.to === this.sid) {
        const peer = this.lobbyPeers.find((p) => p.sid === from);
        if (peer && !peer.isHost) return;
        this._rejectAdmission(roomError('room-full', 'Room sudah penuh (maksimal 2 orang)'));
      }
    }

    /* ---------- host: angkat tamu pertama, tolak sisanya ---------- */
    _onJoinRequest(from, msg) {
      // presence Supabase bisa telat beberapa detik; join-request udah bawa nama + pub
      // jadi pengangkatan/penolakan nggak perlu nunggu presence.
      const known = this.lobbyPeers.find((p) => p.sid === from);
      if (known && known.isHost) return; // sesama host nggak perlu diangkat
      const peer = known || {
        sid: from,
        name: String(msg.name || 'Pasangan').slice(0, 16),
        isHost: false,
        joinedAt: Date.now()
      };
      if (!this.guestSid) {
        this._admitGuest(peer, typeof msg.pub === 'string' ? msg.pub : '')
          .catch((e) => console.warn('[kita-booth] gagal mengangkat tamu:', e && e.message || e));
        return;
      }
      if (this.guestSid === from) {
        if (this.admitMsg) this.lobby && this.lobby.send(this.admitMsg).catch(() => {});
        return;
      }
      this._denyPeer(from);
    }

    async _admitGuest(peer, guestPub) {
      this.guestSid = peer.sid;
      this.admitMsg = null;
      this.securePeers = [];
      this._clearGoneTimer();

      let token;
      let admit;
      if (HAS_SUBTLE && guestPub) {
        // ECDH: token cuma bisa dibuka tamu yang punya private key pasangan pub-nya
        let pair, aes, sealed;
        try {
          pair = await makeKeyPair();
          aes = await deriveAes(pair.privateKey, guestPub);
          token = newToken();
          sealed = await sealToken(aes, token);
        } catch (e) {
          // pub dari tamu nggak valid → lepas slot, tunggu permintaan berikutnya
          if (this.guestSid === peer.sid) this.guestSid = null;
          return;
        }
        admit = { type: 'room-admit', to: peer.sid, pub: await exportPub(pair), sealed };
      } else {
        token = newToken();
        admit = { type: 'room-admit', to: peer.sid, token };
      }
      if (this.left || this.guestSid !== peer.sid) return;
      this.admitMsg = admit;
      const lobby = this.lobby;
      if (!lobby) return;
      await lobby.send(admit).catch(() => {});
      if (this.left || this.guestSid !== peer.sid) return;
      this._openSecure(token, peer.sid);
    }

    _denyPeer(sid) {
      const last = this.deniedAt.get(sid) || 0;
      if (Date.now() - last < 1200) return;
      if (this.deniedAt.size > 60) this.deniedAt.clear();
      this.deniedAt.set(sid, Date.now());
      if (this.lobby) this.lobby.send({ type: 'room-deny', to: sid, reason: 'room-full' }).catch(() => {});
    }

    _openSecure(token, guestSid) {
      this._closeSecure();
      const t = createTransport(this.kind, secureTopic(this.kind, this.code, token), this.sid, this.info);
      this.secure = t;
      t.onMessage((env) => this._onSecureMessage(env));
      t.onPresence((peers) => this._onSecurePresence(peers));
      t.onStatus((status) => { if (this.secure === t) this._emit('status', status); });
      t.connect().then(() => {
        if (this.left || this.secure !== t) { try { t.leave(); } catch (e) { /* diam */ } return; }
        // timer baru mulai setelah channel aman host sendiri tersambung,
        // biar koneksi lambat nggak bikin slot tamu keburu dilepas
        if (!this.securePeers.some((p) => p.sid === guestSid)) this._setGoneTimer(8000);
      }).catch((err) => {
        console.warn('[kita-booth] channel aman gagal dibuka:', err);
        if (this.left || this.secure !== t) return;
        if (this.guestSid === guestSid) {
          this.guestSid = null;
          this.admitMsg = null;
          this._closeSecure();
          this.securePeers = [];
          this._setPartner(null);
        }
      });
    }

    _closeSecure() {
      const t = this.secure;
      this.secure = null;
      this.securePeers = [];
      if (!t) return;
      try { t.leave(); } catch (e) { /* diam */ }
    }

    _clearGoneTimer() {
      clearTimeout(this.goneTimer);
      this.goneTimer = null;
    }

    _setGoneTimer(ms) {
      if (this.goneTimer) return;
      this.goneTimer = setTimeout(() => {
        this.goneTimer = null;
        if (this.left || this.role !== 'host' || !this.guestSid) return;
        if (this.securePeers.some((p) => p.sid === this.guestSid)) return;
        // tamu belum/tidak ada di channel aman → buka slot lagi
        this.guestSid = null;
        this.admitMsg = null;
        this._closeSecure();
        this._setPartner(null);
      }, ms);
    }

    /* ---------- guest: proses pengangkatan ---------- */
    async _acceptAdmit(from, msg) {
      let token = '';
      if (HAS_SUBTLE && typeof msg.pub === 'string' && typeof msg.sealed === 'string') {
        if (!this.guestPair) this.guestPair = await makeKeyPair();
        const aes = await deriveAes(this.guestPair.privateKey, msg.pub);
        token = await openToken(aes, msg.sealed);
      } else if (!HAS_SUBTLE && typeof msg.token === 'string') {
        token = msg.token;
      } else {
        throw new Error('room-admit tidak dikenali');
      }
      if (!TOKEN_RE.test(token)) throw new Error('token channel tidak valid');
      if (this.admitted || this.left) return;
      this.hostSid = from;
      const t = createTransport(this.kind, secureTopic(this.kind, this.code, token), this.sid, this.info);
      this.secure = t;
      t.onMessage((env) => this._onSecureMessage(env));
      t.onPresence((peers) => this._onSecurePresence(peers));
      t.onStatus((status) => { if (this.secure === t) this._emit('status', status); });
      await t.connect();
      if (this.left || this.secure !== t) { try { t.leave(); } catch (e) { /* diam */ } return; }
      this.admitted = true;
      this._stopJoin();
      // lobby nggak dipakai lagi oleh tamu
      const lobby = this.lobby;
      this.lobby = null;
      if (lobby) { try { lobby.leave(); } catch (e) { /* diam */ } }
      this._resolveAdmission();
    }

    waitForAdmission(timeoutMs = ADMIT_TIMEOUT_MS) {
      if (this.admitted) return Promise.resolve();
      if (this._deniedErr) return Promise.reject(this._deniedErr);
      return new Promise((resolve, reject) => {
        let done = false;
        const finish = (err) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          this._stopJoin();
          this._admitResolve = null;
          this._admitReject = null;
          if (err) reject(err); else resolve();
        };
        this._admitResolve = () => finish(null);
        this._admitReject = (err) => finish(err);
        const timer = setTimeout(() => finish(roomError('not-found', 'Room nggak ketemu / pembuat room belum masuk')), timeoutMs);
        const tick = async () => {
          if (done || this.left || this.admitted || this._connecting) return;
          let pub = '';
          try {
            if (HAS_SUBTLE) {
              if (!this.guestPair) this.guestPair = await makeKeyPair();
              pub = await exportPub(this.guestPair);
            }
          } catch (e) { pub = ''; }
          if (done || this.left || this.admitted || this._connecting) return;
          const payload = { type: 'join-request', name: this.info.name };
          if (pub) payload.pub = pub;
          if (this.lobby) this.lobby.send(payload).catch(() => {});
        };
        tick();
        this.joinTimer = setInterval(tick, 450);
      });
    }

    _stopJoin() {
      clearInterval(this.joinTimer);
      this.joinTimer = null;
    }

    _resolveAdmission() {
      if (this._admitResolve) this._admitResolve();
    }

    _rejectAdmission(err) {
      if (this._admitReject) this._admitReject(err);
      else this._deniedErr = err;
    }

    /* ---------- channel aman ---------- */
    _onSecurePresence(peers) {
      const list = Array.isArray(peers) ? peers.filter((p) => p && p.sid && p.sid !== this.sid) : [];
      this.securePeers = list;
      if (this.role === 'host') {
        if (!this.guestSid) { this._setPartner(null); return; }
        const g = list.find((p) => p.sid === this.guestSid) || null;
        if (g) {
          this._clearGoneTimer();
          this._setPartner(g);
        } else {
          this._setPartner(null);
          this._setGoneTimer(3000);
        }
      } else {
        if (!this.hostSid) return;
        const h = list.find((p) => p.isHost && p.sid === this.hostSid) || null;
        this._setPartner(h);
      }
    }

    _onSecureMessage(env) {
      if (this.left || !env || typeof env.from !== 'string') return;
      const msg = env.data;
      const from = env.from;
      if (!msg || typeof msg !== 'object' || from === this.sid) return;
      if (this.role === 'host') {
        if (!this.guestSid || from !== this.guestSid) return; // cuma dari tamu yang diangkat
        if (msg.type === 'room-leave') {
          // tamu keluar dengan sengaja -> lepas slotnya segera (bukan nunggu timer)
          this._clearGoneTimer();
          this.guestSid = null;
          this.admitMsg = null;
          this._closeSecure();
          this._setPartner(null);
          return;
        }
      } else {
        if (!this.admitted || !this.hostSid || from !== this.hostSid) return; // cuma dari host
      }
      this._emit('message', msg);
    }

    async send(payload) {
      if (this.left || !this.secure) return false;
      return this.secure.send(payload);
    }

    leave() {
      if (this.left) return;
      this.left = true;
      this._stopJoin();
      this._clearGoneTimer();
      const sec = this.secure;
      const lob = this.lobby;
      this.secure = null;
      this.lobby = null;
      // kabari pasangan dulu (room-leave) supaya slot tamu langsung dilepas;
      // transport ditutup sedikit belakangan biar pesan sempat terkirim.
      if (sec) {
        try { sec.send({ type: 'room-leave' }).catch(() => {}); } catch (e) { /* diam */ }
        setTimeout(() => { try { sec.leave(); } catch (e) { /* diam */ } }, 180);
      }
      if (lob) { try { lob.leave(); } catch (e) { /* diam */ } }
      const rej = this._admitReject;
      if (rej) rej(roomError('closed', 'Room ditutup'));
    }
  }

  /**
   * Buka room.
   * @param {{code:string, name:string, isHost:boolean, local?:boolean}} opts
   */
  async function openRoom({ code, name, isHost, local = false }) {
    const sid = U.uid(12);
    const kind = local ? 'local' : 'supabase';
    if (!local && !isConfigReady()) throw roomError('no-config', 'Supabase belum diatur di js/config.js');
    const info = { name: name || 'Pasangan', isHost: !!isHost, joinedAt: Date.now() };
    const room = new Room({ code, sid, role: isHost ? 'host' : 'guest', kind, info });
    try {
      if (!isHost && HAS_SUBTLE) room.guestPair = await makeKeyPair();
      await room.connectLobby();
      if (!isHost) await room.waitForAdmission(ADMIT_TIMEOUT_MS);
    } catch (err) {
      try { room.leave(); } catch (e) { /* diam */ }
      throw err;
    }
    return room;
  }

  async function pingSupabase() {
    if (!isConfigReady()) return;
    try {
      const client = getClient();
      // hitung sebagai aktivitas database kalau tabel `ping` sudah dibuat (lihat README)
      await client.from('ping').select('id').limit(1);
    } catch (e) { /* diam: tabel ping opsional */ }
  }

  PB.Room = { open: openRoom, pingSupabase };
  PB.getSupabaseConfig = getSupabaseConfig;
  PB.isConfigReady = isConfigReady;
  PB.getSupabaseClient = getClient;
})();
