/*
 * Konfigurasi kita·booth
 * ----------------------
 * Isi dua nilai di bawah dari dashboard Supabase kamu:
 *   Supabase Dashboard -> Project Settings -> API
 *   - Project URL        -> SUPABASE_URL
 *   - anon / publishable -> SUPABASE_ANON_KEY
 *
 * Aman kalau file ini publik (anon key memang untuk browser).
 * JANGAN PERNAH menaruh "service_role" key di sini!
 *
 * Kalau dibiarkan kosong, website tetap jalan dalam Mode Solo dan
 * Mode Lokal (2 tab di browser yang sama untuk tes).
 */
window.PB_CONFIG = {
  SUPABASE_URL: "https://wdskcqkvsvamoqlwcine.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_uIX2j4iuQ3y-MwMhRfzwGA_36DbpnMS",
  // Cloudflare Worker yang memberi kredensial TURN sementara
  // (lihat cloudflare/turn-worker/). Kosong = cuma pakai STUN publik.
  TURN_ENDPOINT: "https://kita-booth-turn.rdenmkyla.workers.dev/turn-credentials"
};
