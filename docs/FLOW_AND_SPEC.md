# Flow Aplikasi & Spesifikasi — kita·booth

Dokumen ini menjadi sumber kebenaran tunggal (*single source of truth*) untuk alur aplikasi, requirement fitur, dan status pengembangan `kita-booth`.

---

## 1. Alur Utama Aplikasi (`state.view`)

1. **Lobby (`view-lobby`)**
   - Input nama panggilan (`localStorage: pb-name`).
   - Aksi:
     - **Buat Room:** Membuat kode room 8 karakter → `PB.Room.open({ isHost: true })` → masuk sebagai `role: 'host'` (`side: 'a'`).
     - **Gabung Room:** Input kode 8 karakter (atau prefill dari `?room=KODE`) → `PB.Room.open({ isHost: false })` → handshake ECDH di lobby → masuk channel aman sebagai `role: 'guest'` (`side: 'b'`). Tamu ke-3 dst ditolak (`room-full`).
     - **Mode Solo:** Langsung masuk tanpa koneksi room (`mode: 'solo'`, `side: 'a'`).

2. **Pilih Frame (`view-frame`)**
   - Kamera langsung menyala saat masuk room/solo (bukan dari lobby) dan tetap hidup sampai keluar room.
   - Menampilkan galeri 38 frame (4 bawaan + 34 template) + frame custom tersimpan, filter 8 kategori, pencarian, dan tombol Acak.
   - Preview strip menampilkan dummy berwarna sesuai palet + badge `A1–A3` / `B1–B3`; kalau toggle `Live: ON` dan kamera/video pasangan sudah siap, kotak frame menampilkan video live (mode Solo cukup kolom A).
   - **Live preview di dalam frame** (`#preview-strip-canvas`): kamera kamu & pasangan (mode Room) digambar langsung ke kotak-kotak frame yang belum terisi foto; tidak ada dock kamera terpisah di bawah halaman. Preview frame dibuat besar di HP maupun PC.
   - Di mode Room, pilihan frame dan toggle stempel tanggal otomatis disinkronkan ke pasangan.
   - Tombol **Lanjut Foto →** aktif jika Mode Solo, atau jika pasangan sudah bergabung di Mode Room.

3. **Sesi Foto (`view-room`)**
   - Kamera menyala dengan overlay panduan 3:4 di tengah (`#cam-overlay`), tombol Mirror ON/OFF, dan Ganti Kamera.
   - **PiP pasangan (`#partner-pip`)** selalu tampil di pojok kanan atas bingkai kamera selama mode Room dan pasangan ada (termasuk saat countdown, hasil foto, dan setelah `phase: 'done'`). Isinya video live pasangan dari WebRTC; kalau belum/tidak tersambung, tampil status ramah (*Menyambungkan…* / *Video nggak tersedia*) tanpa memblokir alur foto.
   - **Live Video Preview di dalam Frame (`#strip-canvas`):**
     - Kotak foto pada frame yang belum terisi menampilkan *live video* secara real-time (kolom A = host/solo, kolom B = pasangan/tamu via WebRTC P2P video-only).
     - Kotak yang sudah terisi foto menampilkan hasil jepretan diam.
     - Setelah sesi selesai (`phase: 'done'`), strip menampilkan hasil foto; kamera & PiP pasangan tetap menyala.
   - **Sesi 3 Pose (`phase: 'running'`):**
     - Host (atau Solo) menekan **Mulai 3 Pose**.
     - Countdown **5 detik** (`1000ms` per angka) berjalan serentak di kedua perangkat → flash + shutter → capture JPEG (3:4, < 195 KB) → kirim ke pasangan dengan ack + retry.
   - **Hasil & Retake (`phase: 'done'`):**
     - Strip penuh `1080 × 2700 px` siap diunduh PNG atau dibagikan lewat Web Share API.
     - Klik kotak di `#strip-canvas` untuk memilih pose yang ingin di-retake (bisa ulangi pose sendiri maupun minta pasangan mengulang posenya).
     - Kamera lokal dan koneksi WebRTC tetap hidup; PiP pasangan tetap terlihat; pindah ke **Ganti Frame** pun tidak memutus kamera/RTC.

---

## 2. Spesifikasi Fitur: Kamera Live Selalu Nyala + Live Video Preview

### Tujuan
Pengguna bisa melihat tampilan diri sendiri dan pasangan **terus-menerus selama berada di room** (Pilih Frame, countdown, sesi foto, sampai hasil/retake), sekaligus melihat bayangan hasil akhir di kotak-kotak frame yang dipilih.

### Requirement Teknis
1. **WebRTC Video-Only (`js/webrtc.js`):**
   - Menggunakan `RTCPeerConnection` dengan STUN publik + opsional kredensial TURN sementara dari Worker (`PB_CONFIG.TURN_ENDPOINT`, lihat `cloudflare/turn-worker/`). Default v16: `TURN_ENDPOINT` kosong (STUN saja — gratis, tanpa billing). Kalau endpoint kosong/gagal/timeout, otomatis fallback ke STUN (`stun:stun.cloudflare.com:3478`, `stun:stun.l.google.com:19302`, `stun:stun1.l.google.com:19302`).
   - **Audio dimatikan (`audio: false`)** — tidak meminta izin mikrofon, tidak ada suara/echo.
   - **Signaling lewat `PB.Room`:** Menggunakan pesan `rtc-ready`, `rtc-offer`, `rtc-answer`, `rtc-ice`, dan `rtc-mirror` di dalam channel aman yang sudah ada.
   - **Handshake tahan urutan acak:** Guest mengirim `rtc-ready` **setelah** track video lokalnya live (bukan sekadar saat partner muncul). Host menunggu `guestReady` + track lokal live sebelum membuat offer; ICE yang datang sebelum offer/answer disimpan di `pendingIce` lalu di-flush. SDP dikirim sebagai objek polos `{ type, sdp }` supaya aman di semua transport (termasuk BroadcastChannel).
   - **Auto-retry:** Kalau koneksi `failed`/`disconnected` atau watchdog offer 8 detik habis, host melakukan offer ulang dan guest mengirim `rtc-ready` dengan `restart: true` (backoff bertahap, dibatasi agar tidak loop).
   - **Ganti Kamera:** Saat `PB.Camera.start()` / `switchCamera()` mengganti stream lokal, `PB.RTC.setLocalStream(stream)` memanggil `sender.replaceTrack(track)` tanpa memutus koneksi; kalau peer sudah ada tapi belum punya pengirim video, peer dibangun ulang dan negosiasi diulang.
   - **Multi-elemen video:** Stream remote dipasang ke semua `video[data-partner-video]` (PiP Sesi Foto) lewat `PB.RTC.getRemoteVideo()` / `hasRemoteVideo()`; `getRemoteVideo()` mengembalikan elemen video yang sudah siap (stream tetap diputar walau halamannya tersembunyi, jadi live preview di Pilih Frame tetap jalan).
   - **Siklus hidup:** `PB.RTC.close()` dan `stopLiveLoop()` hanya dipanggil saat keluar room; berpindah view `frame` ↔ `room`, `phase: 'done'`, atau retake tidak memutus kamera maupun RTC. Kalau pasangan keluar, partner di-reset dan video remote dilepas; tamu yang keluar mengirim sinyal `room-leave` (hanya diterima host kalau `from === guestSid`) sehingga slotnya langsung dilepas dan tamu yang gabung ulang bisa segera masuk — kalau sinyal itu hilang, timer tenggang tetap melepas slot setelah beberapa detik. Pasangan yang gabung ulang dinegosiasikan WebRTC dari awal.
2. **Tampilan Live di UI (`index.html`, `js/ui.js`, `css/style.css`):**
   - Dock kamera bawah sudah dihapus dari halaman Pilih Frame. Elemen video sumber (`#self-dock-video`, `#partner-dock-video`) hanya offscreen di `.live-sources` agar tetap terdekode; live video self & pasangan cuma digambar ke `#preview-strip-canvas` lewat `PB.Strip.render(..., { liveVideos, liveFirst: true })`. Ukuran preview frame diperbesar di HP (`clamp(132px, 48vw, 240px)`) dan PC (tinggi maks `min(68vh, calc(100vh - 220px))`).
   - `#partner-pip` di dalam `.cam-frame` halaman Sesi Foto: video pasangan + label nama, tampil saat `state.view === 'room'`, `state.mode === 'room'`, dan `state.partner` ada; posisi pojok kanan atas bingkai kamera (ukuran menyesuaikan layar).
   - `PB.UI.updateLiveCamUI()` menyinkronkan PiP pasangan (`#partner-pip`): kelas `.is-live`, teks status kosong, nama pasangan, dan mirror; dipanggil dari `showView`, `updateMirrorUI`, `updatePartnerUI`, `startCamera`, dan `onStatus` RTC.
3. **Render Live di Frame (`js/strip.js` & `js/session.js`):**
   - `PB.Strip.render` mendukung opsi `liveVideos: { a?: { video, mirror }, b?: { video, mirror } }` dan `liveFirst`.
   - Untuk slot yang belum memiliki foto di `shots[who][pose]` dan memiliki `liveVideos[who]` yang siap (`video.readyState >= 2`), gambar frame video ke dalam `clipShape` slot tersebut (dengan crop `coverRect` dan transformasi mirror jika `mirror === true`).
   - **Halaman Pilih Frame:** `PB.Preview.renderFramePreview` merender strip dengan `liveVideos` + `liveFirst: true`, lalu loop `syncLiveLoop()` (~12 FPS) menggambar ulang `#preview-strip-canvas` (360×900) memakai video self (`#self-dock-video`, elemen sumber offscreen) & pasangan (`getRemoteVideo()`), dengan dummy sebagai cadangan.
   - **Halaman Sesi Foto:** loop ~16 FPS menggambar `#strip-canvas` (540×1350) hanya saat `phase !== 'done'` atau retake; setelah selesai strip menampilkan foto hasil, tapi kamera & PiP tetap live.
   - **Export PNG:** Saat download/share (`renderStripToCanvas`), `liveVideos` TIDAK dipakai (tetap render penuh `1080 × 2700` dari `state.shots`).
4. **UI & Fallback:**
   - Ada tombol toggle **`Live: ON/OFF`** dan indikator status koneksi video di panel Hasil Strip.
   - Status kamera hidup dari lobby: kamera tidak diminta di lobby; baru dinyalakan saat masuk room/solo, dan dimatikan saat keluar room (`leaveRoom`).
   - **Graceful fallback:** Jika WebRTC/TURN gagal/terblokir jaringan ketat, photobooth tetap berjalan normal menggunakan foto hasil jepretan; self view tetap live, PiP pasangan menampilkan pesan status tanpa memblokir tombol Mulai.
5. **TURN Worker (`cloudflare/turn-worker/`, opsional):**
   - Default v16 `TURN_ENDPOINT` kosong karena akun tidak punya metode pembayaran; STUN publik sudah cukup untuk jaringan rumah/HP. Worker tetap tersimpan (gratis) untuk diaktifkan nanti.
   - `GET /turn-credentials` (CORS dibatasi untuk origin GitHub Pages, Netlify, dan localhost) memanggil API Cloudflare TURN (`POST https://rtc.live.cloudflare.com/v1/turn/keys/{TURN_KEY_ID}/credentials/generate-ice-servers`, TTL 24 jam) memakai secret Worker `TURN_KEY_ID` & `TURN_KEY_API_TOKEN`, lalu mengembalikan `{ iceServers }` sementara ke browser.
   - Client (`js/webrtc.js`) hanya memanggil endpoint kalau `TURN_ENDPOINT` diisi; timeout 3,5 detik, cache 6 jam, backoff gagal 60 detik; kalau gagal, pakai STUN saja.
   - Cloudflare Realtime TURN: kuota gratis 1.000 GB/bulan lalu $0,05/GB, tapi pembuatan key self-serve bisa meminta billing. Alternatif tanpa kartu: penyedia TURN free plan tanpa kartu (mis. Metered.ca) lewat Worker/proxy yang sama. Secret tidak pernah masuk client/repo; kalau secret belum di-set, Worker membalas 500 `turn_key_not_configured` dan aplikasi tetap jalan dengan STUN.

---

## 3. Status Implementasi
- [x] Lobby, Room ECDH + Channel Aman, Mode Solo, Mode Lokal (`?local`)
- [x] 38 Frame + Pencarian + Kategori + Preview HP ringkas
- [x] Sesi 3 Pose (5 detik), Retake 1 Pose, Export/Share PNG `1080 × 2700`
- [x] `AGENTS.md` & `docs/FLOW_AND_SPEC.md`
- [x] Live Video Preview di dalam Frame (`js/webrtc.js` + integrasi `strip.js`, `session.js`, `ui.js`)
- [x] v15: Kamera live selalu nyala (dock `#live-dock` di Pilih Frame + PiP `#partner-pip` di Sesi Foto, termasuk setelah `done` & retake), WebRTC handshake tahan urutan acak + auto-retry + multi-elemen video, Cloudflare TURN Worker (`cloudflare/turn-worker/`) dengan fallback STUN, dan pasangan bisa langsung gabung ulang tanpa tertolak "room penuh"
- [x] Deploy via GitHub Pages (`https://rdenmkyla.github.io/kita-booth/`), Cloudflare Worker TURN opsional (`https://kita-booth-turn.rdenmkyla.workers.dev`)
- [x] v16: Default STUN-only (`TURN_ENDPOINT: ""`, gratis tanpa billing); Worker TURN tetap tersedia untuk diaktifkan nanti
- [x] v17: Dock kamera bawah dihapus (live preview hanya di dalam frame), preview frame diperbesar di HP & PC, notif hijau "Frame dipasang" konsisten untuk semua frame yang dipilih
