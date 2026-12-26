/*
 * Cloudflare Worker: bagi kredensial TURN sementara buat kita·booth.
 *
 * TURN key Cloudflare (ID + secret) disimpan sebagai Worker Secrets, TIDAK di repo:
 *   wrangler secret put TURN_KEY_ID
 *   wrangler secret put TURN_KEY_API_TOKEN
 *
 * Client memanggil GET /turn-credentials -> { iceServers: [...] }.
 * Origin dibatasi lewat ALLOWED_ORIGINS (lihat wrangler.toml) supaya orang lain
 * nggak bisa seenaknya minta kredensial TURN dari domain lain.
 */
const DEFAULT_ALLOWED_ORIGINS = [
  'https://rdenmkyla.github.io',
  'https://kita-booth.netlify.app',
  'http://localhost:8123',
  'http://127.0.0.1:8123'
];
const TTL_SECONDS = 86400; // 24 jam (Cloudflare izinkan 60..172800 detik)

function corsFor(origin, url, env) {
  const extra = String(env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const allowed = new Set([...DEFAULT_ALLOWED_ORIGINS, ...extra, url.origin]);
  if (!origin) return { ok: true, headers: {} };
  if (!allowed.has(origin)) return { ok: false, headers: {} };
  return {
    ok: true,
    headers: {
      'Access-Control-Allow-Origin': origin,
      'Vary': 'Origin'
    }
  };
}

function jsonResponse(data, status, headers) {
  return new Response(JSON.stringify(data), {
    status,
    headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, headers || {})
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';
    const cors = corsFor(origin, url, env || {});
    if (!cors.ok) return jsonResponse({ error: 'origin_not_allowed' }, 403, {});
    const baseHeaders = cors.headers;

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: Object.assign({}, baseHeaders, {
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Max-Age': '86400'
        })
      });
    }

    if (url.pathname === '/' || url.pathname === '') {
      return jsonResponse({ ok: true, name: 'kita-booth-turn', hint: 'GET /turn-credentials' }, 200, baseHeaders);
    }
    if (url.pathname !== '/turn-credentials') {
      return jsonResponse({ error: 'not_found' }, 404, baseHeaders);
    }
    if (request.method !== 'GET' && request.method !== 'POST') {
      return jsonResponse({ error: 'method_not_allowed' }, 405, baseHeaders);
    }

    const keyId = env && env.TURN_KEY_ID;
    const keyToken = env && env.TURN_KEY_API_TOKEN;
    if (!keyId || !keyToken) {
      return jsonResponse({
        error: 'turn_key_not_configured',
        hint: 'Set Worker secrets TURN_KEY_ID dan TURN_KEY_API_TOKEN dulu.'
      }, 500, baseHeaders);
    }

    const upstreamHeaders = {
      Authorization: `Bearer ${keyToken}`,
      'Content-Type': 'application/json'
    };

    let upstream;
    try {
      upstream = await fetch(
        `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`,
        {
          method: 'POST',
          headers: upstreamHeaders,
          body: JSON.stringify({ ttl: TTL_SECONDS })
        }
      );
    } catch (e) {
      return jsonResponse({ error: 'turn_upstream_unreachable' }, 502, baseHeaders);
    }

    if (!upstream.ok) {
      let detail = '';
      try { detail = (await upstream.text()).slice(0, 300); } catch (e) { /* diam */ }
      console.warn('[turn-worker] upstream gagal', upstream.status, detail);
      return jsonResponse({ error: 'turn_upstream_error', status: upstream.status }, 502, baseHeaders);
    }

    let data;
    try {
      data = await upstream.json();
    } catch (e) {
      return jsonResponse({ error: 'turn_bad_response' }, 502, baseHeaders);
    }
    if (!data || !Array.isArray(data.iceServers)) {
      return jsonResponse({ error: 'turn_bad_payload' }, 502, baseHeaders);
    }

    return jsonResponse({ iceServers: data.iceServers }, 200, baseHeaders);
  }
};
