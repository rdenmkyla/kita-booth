# AGENTS.md — kita·booth

Panduan ringkas untuk agen AI (Antigravity, OpenCode, dll.) agar langsung memahami struktur, aturan, dan konvensi proyek **kita·booth**.

## Ringkasan Proyek
- **kita·booth** adalah photobooth online gratis (100% static web app + PWA) untuk dua orang jarak jauh (mode Room) atau sendiri (mode Solo).
- **Zero build step:** Murni HTML + CSS + Vanilla JavaScript. Jangan menambahkan bundler (Webpack/Vite), framework (React/Vue), atau `package.json` kecuali diminta eksplisit.
- **Privasi:** Foto dan frame hanya lewat broadcast ephemeral (Supabase Realtime / BroadcastChannel) dan WebRTC P2P — **tidak pernah disimpan di server mana pun**.

## Peta Modul (`js/`)
Semua modul memakai IIFE dan mendaftarkan API ke namespace global `window.PB` (urutan `<script>` di `index.html` penting):

1. `js/config.js` — Konfigurasi `PB_CONFIG` (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `TURN_ENDPOINT`). Default `TURN_ENDPOINT: ""` = STUN publik saja (gratis, tanpa billing). Jangan pernah taruh `service_role` key atau secret TURN di sini.
2. `js/util.js` — Helper DOM (`$`, `$$`), ID/kode room, canvas shapes, blob/dataURL, font loader, toast, clipboard, WebAudio SFX (`PB.Util`).
3. `js/frames.js` — Definisi frame bawaan (`builtins`), 34 template (`TEMPLATES`), palet/pola, normalisasi slot & 3 pose tetap (`PB.Frames`).
4. `js/frame-store.js` — Penyimpanan IndexedDB lokal untuk frame custom (`PB.FrameStore`).
5. `js/strip.js` — Mesin render Canvas (`PB.Strip`): background, foto/video slot, filter CSS, dekorasi, caption, tanggal, overlay kamera.
6. `js/camera.js` — Akses `getUserMedia`, switch kamera, capture JPEG terkompresi < 195 KB (`PB.Camera`).
7. `js/state.js` — State terpusat aplikasi & helper turunan (`PB.State`).
8. `js/room.js` — Transport room (`SupabaseTransport`, `LocalTransport`) dengan Lobby handshake **ECDH P-256 + AES-GCM** → Channel Aman bertoken acak + gating maksimal 2 orang (`PB.Room`).
9. `js/webrtc.js` — Koneksi WebRTC P2P video-only (`audio: false`) untuk live video pasangan: signaling lewat `PB.Room` (`rtc-ready/offer/answer/ice/mirror`), ICE server STUN publik + opsional TURN sementara dari Worker (`PB_CONFIG.TURN_ENDPOINT`; default kosong = STUN saja), auto-retry saat gagal, dan stream nempel ke semua `video[data-partner-video]` (PiP Sesi Foto; live preview di dalam frame Pilih Frame) (`PB.RTC`).
10. `js/template-gallery.js` — Galeri pencarian, filter kategori, dan thumbnail template (`PB.TemplateGallery`).
11. `js/ui.js` — Manipulasi DOM murni, pindah view (`lobby` / `frame` / `room`), overlay kamera, status & tombol (`PB.UI`).
12. `js/transfer.js` — Pengiriman frame custom (chunking) dan foto (ack + retry) lewat `PB.Room` (`PB.Transfer`).
13. `js/preview.js` — Halaman Pilih Frame, preview strip dummy, sinkronisasi pilihan frame (`PB.Preview`).
14. `js/session.js` — Alur masuk/keluar room, sesi 3 pose (countdown 5 detik), retake 1 pose, live frame preview loop, unduh/bagikan PNG (`PB.Session`).
15. `js/main.js` — Event binding & inisialisasi aplikasi (`PB.App`).
16. `cloudflare/turn-worker/` — Worker Cloudflare opsional (`worker.js` + `wrangler.toml`) yang membagikan kredensial TURN sementara ke origin yang diizinkan. Secret `TURN_KEY_ID` & `TURN_KEY_API_TOKEN` cuma disimpan sebagai Worker Secrets, bukan di file client/repo. Worker ini bukan bagian PWA/`SHELL` dan tidak perlu di-deploy ulang tiap update situs. Karena akun tidak punya metode pembayaran, `TURN_ENDPOINT` saat ini dikosongkan (STUN saja); Worker bisa diaktifkan nanti kalau TURN sudah tersedia/terbiayai.

## Aturan Kerja
- **Keamanan Room:** Jangan merusak alur ECDH, validasi `sid` pengirim, atau batas 2 orang di `js/room.js`.
- **Service Worker (`sw.js`):** Setiap menambah atau menghapus file aset/JS/CSS, **wajib** perbarui daftar `SHELL` dan naikkan `VERSION` di `sw.js`.
- **Verifikasi:** Setelah edit file JS, jalankan `node --check js/*.js sw.js` untuk memastikan bebas error sintaks.
- **UI/UX:** Mobile-first, tombol utama mudah dijangkau jempol, tetap berfungsi penuh meski WebRTC gagal (graceful fallback).
- **Kamera live terus nyala:** Selama di room, kamera lokal & koneksi WebRTC tidak dimatikan saat pindah view (`frame` ↔ `room`), saat countdown, setelah `phase: 'done'`, maupun saat retake. Tampilan live di halaman Pilih Frame ada di dalam frame preview (live preview kanvas, tanpa dock terpisah), sedangkan di halaman Sesi Foto ada kamera utama + `#partner-pip`; semuanya hanya disembunyikan di lobby atau saat keluar room.
- **Rahasia TURN:** `TURN_KEY_ID` / `TURN_KEY_API_TOKEN` hanya boleh ada di Worker Secrets (`wrangler secret put ...`). Jangan pernah menaruhnya di `js/config.js`, file client, atau commit ke git. Default v16: `TURN_ENDPOINT` kosong dan WebRTC cukup pakai STUN publik (gratis, tanpa billing); TURN opsional untuk jaringan ketat.
