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
   - Menampilkan galeri 38 frame (4 bawaan + 34 template) + frame custom tersimpan, filter 8 kategori, pencarian, dan tombol Acak.
   - Preview strip menampilkan dummy berwarna sesuai palet + badge `A1–A3` / `B1–B3`.
   - Di mode Room, pilihan frame dan toggle stempel tanggal otomatis disinkronkan ke pasangan.
   - Tombol **Lanjut Foto →** aktif jika Mode Solo, atau jika pasangan sudah bergabung di Mode Room.

3. **Sesi Foto (`view-room`)**
   - Kamera menyala dengan overlay panduan 3:4 di tengah (`#cam-overlay`), tombol Mirror ON/OFF, dan Ganti Kamera.
   - **Live Video Preview di dalam Frame (`#strip-canvas`):**
     - Kotak foto pada frame yang belum terisi menampilkan *live video* secara real-time (kolom A = host/solo, kolom B = pasangan/tamu via WebRTC P2P video-only).
     - Kotak yang sudah terisi foto menampilkan hasil jepretan diam.
   - **Sesi 3 Pose (`phase: 'running'`):**
     - Host (atau Solo) menekan **Mulai 3 Pose**.
     - Countdown **5 detik** (`1000ms` per angka) berjalan serentak di kedua perangkat → flash + shutter → capture JPEG (3:4, < 195 KB) → kirim ke pasangan dengan ack + retry.
   - **Hasil & Retake (`phase: 'done'`):**
     - Strip penuh `1080 × 2700 px` siap diunduh PNG atau dibagikan lewat Web Share API.
     - Klik kotak di `#strip-canvas` untuk memilih pose yang ingin di-retake (bisa ulangi pose sendiri maupun minta pasangan mengulang posenya).

---

## 2. Spesifikasi Fitur: Live Video Preview di dalam Frame

### Tujuan
Pengguna bisa melihat tampilan diri sendiri dan pasangan **langsung di dalam kotak-kotak frame yang dipilih** sebelum dan saat countdown berjalan, sehingga langsung terbayang hasil akhir strip-nya.

### Requirement Teknis
1. **WebRTC Video-Only (`js/webrtc.js`):**
   - Menggunakan `RTCPeerConnection` dengan STUN publik (`stun:stun.l.google.com:19302`, `stun:stun1.l.google.com:19302`).
   - **Audio dimatikan (`audio: false`)** — tidak meminta izin mikrofon, tidak ada suara/echo.
   - **Signaling lewat `PB.Room`:** Menggunakan pesan `rtc-ready`, `rtc-offer`, `rtc-answer`, `rtc-ice`, dan `rtc-mirror` di dalam channel aman yang sudah ada.
   - **Inisiator:** `host` bertindak sebagai pembuat *offer* setelah `partner` online dan stream lokal siap (`rtc-ready` dari guest atau saat track lokal tersedia).
   - **Ganti Kamera:** Saat `PB.Camera.start()` / `switchCamera()` mengganti stream lokal, `PB.RTC.setLocalStream(stream)` memanggil `sender.replaceTrack(track)` tanpa memutus koneksi.
2. **Render Live di Frame (`js/strip.js` & `js/session.js`):**
   - `PB.Strip.render` mendukung opsi `liveVideos: { a?: { video, mirror }, b?: { video, mirror } }`.
   - Untuk slot yang belum memiliki foto di `shots[who][pose]` dan memiliki `liveVideos[who]` yang siap (`video.readyState >= 2`), gambar frame video ke dalam `clipShape` slot tersebut (dengan crop `coverRect` dan transformasi mirror jika `mirror === true`).
   - **Performa:** Loop live preview berjalan pada ~15–20 FPS saat `state.view === 'room'` dan `livePreviewOn === true` dan `state.phase !== 'done'` (atau saat retake). Background frame di-cache per `(frame, W, H)` agar tidak digambar ulang di setiap frame video.
   - **Export PNG:** Saat download/share (`renderStripToCanvas`), `liveVideos` TIDAK dipakai (tetap render penuh `1080 × 2700` dari `state.shots`).
3. **UI & Fallback:**
   - Ada tombol toggle **`Live: ON/OFF`** dan indikator status koneksi video di panel Hasil Strip.
   - **Graceful fallback:** Jika WebRTC gagal/terblokir jaringan ketat, photobooth tetap berjalan normal menggunakan foto hasil jepretan tanpa memblokir tombol Mulai.

---

## 3. Status Implementasi
- [x] Lobby, Room ECDH + Channel Aman, Mode Solo, Mode Lokal (`?local`)
- [x] 38 Frame + Pencarian + Kategori + Preview HP ringkas
- [x] Sesi 3 Pose (5 detik), Retake 1 Pose, Export/Share PNG `1080 × 2700`
- [x] `AGENTS.md` & `docs/FLOW_AND_SPEC.md`
- [x] Live Video Preview di dalam Frame (`js/webrtc.js` + integrasi `strip.js`, `session.js`, `ui.js`)
