/*
 * Transport room kita·booth.
 * - Default: Supabase Realtime Broadcast + Presence (gratis, tanpa tabel/storage).
 * - Local: BroadcastChannel, buat tes 2 tab di browser yang sama (tanpa Supabase).
 *
 * Semua foto & frame cuma lewat broadcast (ephemeral) — nggak disimpan di server.
 */
(function () {
  'use strict';

  const PB = window.PB;
  const U = PB.Util;

  const EVENT = 'pb';
  let supabaseClient = null;
  let clientKey = '';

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

  /* ============================================================
   *  SupabaseTransport
   * ============================================================ */
  class SupabaseTransport {
    constructor({ code, sid, info }) {
      this.kind = 'supabase';
      this.sid = sid;
      this.info = info;
      this.topic = 'room:' + code;
      this.msgCbs = [];
      this.presenceCbs = [];
      this.statusCbs = [];
      this.left = false;

      const client = getClient();
      this.client = client;
      this.channel = client.channel(this.topic, {
        config: {
          broadcast: { self: false, ack: true },
          presence: { key: sid }
        }
      });

      this.channel.on('broadcast', { event: EVENT }, (msg) => {
        const payload = msg && msg.payload;
        if (!payload) return;
        this.msgCbs.forEach((cb) => { try { cb(payload); } catch (e) { console.error(e); } });
      });
      this.channel.on('presence', { event: 'sync' }, () => this._emitPresence());
      this.channel.on('presence', { event: 'join' }, () => this._emitPresence());
      this.channel.on('presence', { event: 'leave' }, () => this._emitPresence());
    }

    connect() {
      return new Promise((resolve, reject) => {
        let settled = false;
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          reject(roomError('connect-timeout', 'Koneksi ke layanan room timeout'));
        }, 12000);

        this.channel.subscribe(async (status) => {
          this.statusCbs.forEach((cb) => { try { cb(status); } catch (e) { console.error(e); } });
          if (status === 'SUBSCRIBED') {
            try { await this.channel.track(Object.assign({}, this.info, { sid: this.sid })); } catch (e) { /* presence opsional */ }
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              resolve();
            }
            // beri sedikit waktu presence tersinkron
            setTimeout(() => { if (!this.left) this._emitPresence(); }, 80);
          } else if ((status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') && !settled) {
            settled = true;
            clearTimeout(timer);
            reject(roomError('connect-failed', 'Gagal menyambung ke room (status: ' + status + ')'));
          }
        });
      });
    }

    _presences() {
      try {
        const state = this.channel.presenceState() || {};
        const out = [];
        for (const key of Object.keys(state)) {
          const arr = state[key] || [];
          for (const p of arr) {
            if (!p) continue;
            const sid = p.sid || key;
            if (sid) out.push({ sid, name: p.name || 'Pasangan', isHost: !!p.isHost });
          }
        }
        return out;
      } catch (e) {
        return [];
      }
    }

    _emitPresence() {
      const peers = this._presences().filter((p) => p.sid !== this.sid);
      this.presenceCbs.forEach((cb) => { try { cb(peers); } catch (e) { console.error(e); } });
    }

    onMessage(cb) { this.msgCbs.push(cb); }
    onPresence(cb) { this.presenceCbs.push(cb); }
    onStatus(cb) { this.statusCbs.push(cb); }

    async send(payload) {
      if (this.left) return false;
      try {
        const res = await Promise.race([
          this.channel.send({ type: 'broadcast', event: EVENT, payload }),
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
      try { this.channel.untrack(); } catch (e) { /* diam */ }
      try { this.client.removeChannel(this.channel); } catch (e) { /* diam */ }
    }
  }

  /* ============================================================
   *  LocalTransport (BroadcastChannel; 2 tab di browser yang sama)
   * ============================================================ */
  class LocalTransport {
    constructor({ code, sid, info }) {
      this.kind = 'local';
      this.sid = sid;
      this.info = info;
      this.topic = 'kitabooth-local:' + code;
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
        this.peers.set(m.sid, { sid: m.sid, name: m.name || 'Pasangan', isHost: !!m.isHost, ts: Date.now() });
        this._emitPresence();
      } else if (m.kind === 'leave') {
        if (m.sid === this.sid) return;
        if (this.peers.delete(m.sid)) this._emitPresence();
      } else if (m.kind === 'msg') {
        if (m.sid === this.sid) return;
        this._postPresence(); // biar pengirim cepat kenal balik
        this.msgCbs.forEach((cb) => { try { cb(m.payload); } catch (e) { console.error(e); } });
      }
    }

    _postPresence() {
      try {
        this.bc.postMessage({ kind: 'presence', sid: this.sid, name: this.info.name, isHost: !!this.info.isHost });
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
      const list = Array.from(this.peers.values()).map((p) => ({ sid: p.sid, name: p.name, isHost: p.isHost }));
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

  /* ============================================================
   *  Room: pembungkus transport + presence pasangan
   * ============================================================ */
  class Room {
    constructor(transport, { code, sid, role }) {
      this.transport = transport;
      this.code = code;
      this.sid = sid;
      this.role = role; // 'host' | 'guest'
      this.kind = transport.kind;
      this.partner = null;
      this.left = false;
      this.listeners = { message: [], partner: [], status: [] };

      transport.onMessage((payload) => this._emit('message', payload));
      transport.onPresence((peers) => this._handlePresence(peers));
      transport.onStatus((status) => this._emit('status', status));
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

    _handlePresence(peers) {
      const list = Array.isArray(peers) ? peers.filter((p) => p && p.sid !== this.sid) : [];
      let partner = null;
      if (this.role === 'host') {
        partner = list.find((p) => !p.isHost) || null; // tamu pertama yang dianggap pasangan
      } else {
        partner = list.find((p) => p.isHost) || null;
      }
      const prev = this.partner;
      const same = (!prev && !partner) || (prev && partner && prev.sid === partner.sid && prev.name === partner.name);
      if (same) return;
      this.partner = partner;
      this._emit('partner', partner);
    }

    waitForPartner(timeoutMs = 4500) {
      if (this.partner) return Promise.resolve(this.partner);
      return new Promise((resolve) => {
        let done = false;
        const finish = (p) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          this.listeners.partner = this.listeners.partner.filter((f) => f !== onPartner);
          resolve(p);
        };
        const onPartner = (p) => { if (p) finish(p); };
        const timer = setTimeout(() => finish(null), timeoutMs);
        this.listeners.partner.push(onPartner);
        if (this.partner) finish(this.partner);
      });
    }

    async send(payload) {
      if (this.left) return false;
      return this.transport.send(payload);
    }

    leave() {
      if (this.left) return;
      this.left = true;
      try { this.transport.leave(); } catch (e) { /* diam */ }
    }
  }

  /**
   * Buka room.
   * @param {{code:string, name:string, isHost:boolean, local?:boolean}} opts
   */
  async function openRoom({ code, name, isHost, local = false }) {
    const sid = U.uid(12);
    const info = { name: name || 'Pasangan', isHost };
    let transport;
    if (local) {
      transport = new LocalTransport({ code, sid, info });
    } else {
      if (!isConfigReady()) throw roomError('no-config', 'Supabase belum diatur di js/config.js');
      transport = new SupabaseTransport({ code, sid, info });
    }
    try {
      await transport.connect();
    } catch (err) {
      try { transport.leave(); } catch (e) { /* diam */ }
      throw err;
    }
    const room = new Room(transport, { code, sid, role: isHost ? 'host' : 'guest' });
    if (!isHost) {
      const host = await room.waitForPartner(4500);
      if (!host) {
        room.leave();
        throw roomError('not-found', 'Room nggak ketemu / pembuat room belum masuk');
      }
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
