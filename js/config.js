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
  SUPABASE_URL: "",
  SUPABASE_ANON_KEY: ""
};
