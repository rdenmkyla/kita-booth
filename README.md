# kita·booth 💕

Photobooth online **100% gratis** buat kalian berdua yang lagi LDR. Berdua beda kota, beda pulau, atau beda negara? Tetap bisa "foto bareng" dalam satu strip: kalian masuk ke room yang sama, hitung mundur jalan serentak di dua perangkat, lalu masing-masing mengunduh strip PNG yang sama persis.

- **Tanpa install, tanpa build tool, tanpa server bayar.** Murni HTML + CSS + JavaScript.
- **Hosting gratis** di GitHub Pages atau Netlify (HTTPS otomatis, syarat kamera di browser).
- **Mode online gratis** pakai Supabase Realtime (Broadcast + Presence) — cukup daftar akun Supabase, tanpa kartu kredit.
- **Foto nggak disimpan di server mana pun.** Foto dan frame cuma "lewat" sebentar, langsung hilang setelah sesi/room ditutup.
- **Tanpa desain berhak cipta.** Semua 4 frame bawaan digambar sendiri pakai Canvas.

> **Status (v16):** sudah dites end-to-end di Chrome untuk **Mode Solo**, **Mode lokal (2 tab)**, dan **Mode online lewat proyek Supabase sungguhan** (bikin room, gabung lewat handshake berpasangan, sinkron frame & tanggal dua arah, sesi pose, retake 1 pose dari dua sisi, unduh PNG 1080×2700, kirim frame custom 7 potongan, pasangan keluar lalu gabung lagi, **orang ketiga yang tahu kode room ditolak "Room sudah penuh"**, pesan dari pengirim asing diabaikan). Halaman **Pilih Frame**: 38 frame (4 bawaan + 34 template, 8 kategori, pencarian, acak yang tidak reset saat klik template & cuma satu kartu terpilih), thumbnail lebih besar dengan palet warna yang lebih tegas & beragam, dummy preview polos tanpa ikon musik (cuma badge A1–B3 di dalam tiap kotak), di HP preview ringkas (strip di kiri, info di kanan) sehingga galeri frame langsung kelihatan di layar pertama, kategori satu baris geser, tombol Lanjut Foto nempel bawah layar, teks kecil lebih gelap biar kebaca. Sesi foto: kotak panduan kamera 3:4 persis area foto, di tengah, countdown fix 5 detik, retake, konfirmasi sebelum keluar kalau strip belum diunduh. **Mode Solo** 3 pose satu kolom tanpa kolom B, bagikan/simpan, animasi halus & ramah reduced-motion, PWA/offline shell, link undangan room, latar hati melayang. Kode dipecah jadi modul kecil (`state`, `ui`, `transfer`, `preview`, `session`, `main`) tanpa build tool. Editor frame custom & galeri strip lokal sudah dicabut dari UI — frame lama tetap bisa dipilih.

**Update v14–v16 (live video pasangan):** Selain live preview di dalam kotak frame, kamera sekarang **nyala terus selama di room** (pilih frame → countdown → foto → hasil/retake → ganti frame): di halaman Pilih Frame live video tampil cuma di dalam frame preview (dock kamera terpisah sudah dihapus, elemen videonya cuma sumber offscreen), di halaman Sesi Foto ada PiP pasangan di pojok bingkai kamera (`#partner-pip`). WebRTC video-only (`audio: false`) memakai STUN publik gratis (`stun.cloudflare.com` + Google STUN), dengan handshake `rtc-ready` setelah track lokal siap, auto-retry saat gagal. **v16:** `TURN_ENDPOINT` dikosongkan secara default — cukup STUN saja, tanpa billing/metode pembayaran; Worker TURN di `cloudflare/turn-worker/` tetap tersedia kalau nanti mau diaktifkan (isi `TURN_ENDPOINT` lagi). Deploy aktif lewat GitHub Pages.

**Link:**
- 🌐 Situs online: <https://rdenmkyla.github.io/kita-booth/>
- 💻 Repo GitHub: <https://github.com/rdenmkyla/kita-booth>

---

## Daftar isi

1. [Fitur](#fitur)
2. [Jalanin di komputer sendiri](#jalanin-di-komputer-sendiri)
3. [Aktifkan mode online gratis (Supabase)](#2-aktifkan-mode-online-gratis-supabase)
4. [Deploy gratis (Netlify atau GitHub Pages)](#3-deploy-gratis-netlify-atau-github-pages)
5. [Biar proyek Supabase nggak di-pause (opsional)](#4-biar-proyek-supabase-nggak-di-pause-opsional)
6. [Cara pakai](#cara-pakai)
7. [Frame custom](#frame-custom)
8. [Struktur folder](#struktur-folder)
9. [Batasan & hal yang perlu diketahui](#batasan--hal-yang-perlu-diketahui)
10. [Troubleshooting](#troubleshooting)
11. [Keamanan](#keamanan)

---

## Fitur

| Fitur | Keterangan |
| --- | --- |
| Mode online (2 perangkat) | Pembuat room dapat kode 8 karakter (contoh `ABCD-2345`), pasangan tinggal gabung pakai kode itu. Di header ada tombol **🔗 Link** buat menyalin link undangan (`?room=KODE`) — pasangan tinggal klik, kode langsung terisi. Room dikunci buat **2 orang**: tamu pertama diangkat lewat handshake ECDH + token acak, tamu berikutnya ditolak dengan pesan "Room sudah penuh". |
| Keamanan room | Channel aman pakai topik `room:sec:KODE:TOKEN` (token acak 192-bit, dibungkus ECDH P-256 + AES-GCM), jadi orang yang cuma tahu kode room nggak bisa ikut membaca frame/foto. Pesan cuma diterima dari sid pasangan yang sah; pengirim asing dibuang. Di Supabase dicoba channel **privat** (`private: true`, butuh RLS `realtime.messages` — SQL-nya ada di bagian [Keamanan](#keamanan)); kalau RLS belum dipasang, otomatis pakai channel publik bertoken acak. |
| Alur photobooth | **Masuk → Pilih Frame → Foto → Download.** Setelah masuk room (atau Solo), kamu mendarat di halaman **Pilih Frame**: grid semua frame di kiri, preview besar di kanan. Klik frame langsung berubah preview-nya, lalu **Lanjut Foto →**. Di halaman foto ada tombol kecil **← Ganti Frame** buat balik (nggak bisa pas sesi jalan). |
| Halaman awal | Judul + satu kartu form di tengah (tanpa gambar frame di sampingnya), dengan latar hati pink lembut yang melayang pelan di belakang kartu (otomatis mati kalau perangkat minta gerakan dikurangi). |
| Preview Pilih Frame | Strip utuh dengan foto dummy polos berwarna sesuai palet frame (tanpa ikon musik/emoji; persis kayak hasil akhirnya, termasuk caption & tanggal frame) + badge **A1–A3 / B1–B3** yang ukurannya ikut besar kotak di layar, jadi nggak kebesaran di HP. Di mode berdua ada label **A = kamu** (kiri) dan **B = pasangan** (kanan); di mode solo cuma **A = kamu**. Thumbnail galeri sengaja polos tanpa badge, ukurannya diperbesar (sampai 108px di desktop, ±96px di HP) dan tiap template punya kombinasi palet + pola yang beda biar 38 frame gampang dibedain. Di HP kartu preview ringkas: strip di kiri, nama + info di kanan, jadi galeri frame langsung kelihatan di layar pertama. Daftar frame ikut scroll halaman (bukan scroll internal), kategori satu baris geser. |
| Semua frame 3 pose | Nggak ada lagi pilihan jumlah foto — semua frame (bawaan, template, custom lama) dinormalisasi ke **3 pose × 2 kolom** yang simetris & rapi di tengah strip untuk mode berdua, dan **3 pose × 1 kolom (A saja)** untuk mode solo. Tombol Mulai selalu **Mulai 3 Pose**. |
| Pose serentak | Countdown **selalu 5 detik** buat semua pose & kedua perangkat; semua frame 3 pose. |
| Retake 1 pose | Setelah sesi selesai, klik kotak di preview strip lalu **Ulangi pose**. Di mode online, pasangan otomatis ikut motret ulang (kamu bisa minta pasangan mengulang kotaknya, atau minta dia menemani hitung mundur saat kamu mengulang). |
| Strip 1080×2700 | Kolom kiri = pembuat room, kolom kanan = pasangan. Hasil akhir diunduh PNG resolusi penuh, **atau dibagikan / disimpan ke Galeri** lewat tombol **📤 Bagikan / Simpan** (Web Share API di HP). |
| Caption & tanggal | Stempel tanggal otomatis (bisa dimatikan di halaman Pilih Frame) + caption bawaan tiap frame tampil di strip. Pilihan tanggal & frame ikut tersinkron ke pasangan. |
| Overlay kamera | Panduan bentuk & bingkai kotak yang lagi difoto **selalu nyala** di atas video kamera, mengikuti bingkai frame yang aktif — biar posisimu pas di tengah. |
| 4 frame bawaan | Strawberry Milk, Coquette Bow, Y2K Chrome, Korean Clean 4-Cut. Semua digambar orisinal dengan Canvas. |
| 34 template pilihan | **8 kategori**: 💗 Manis Pink (5), 🧸 Cute & Lucu (4), 💿 Y2K & Retro (4), 🌿 Alam & Segar (4), 🌙 Elegan Gelap (3), 🤍 Minimal & Polos (4), 🎉 Momen Spesial (4), 💑 Pasangan (6) — mulai dari Love Letter, Cherry Love, Cute Bear, Bunny Hop, Cat Cafe, Chrome Heart, Sunset Peach, Midnight Rose, Clean White, Valentine, sampai Couple Heart & Coffee Date. Kurasi ulang khusus buat berdua: yang dobel atau bertema anak-anak dibuang. 17 palet warna yang lebih tegas (pink manis, mawar, sakura, peach, lavender, mint, biru langit, laut, kuning mentega, krem, cokelat, anggur, hutan, permen, malam elegan, neon, biru malam) dipadu pola yang lebih kentara, jadi tiap kategori punya warna khas. Ada **pencarian** (mis. `bear`, `y2k`, `valentine`, `pasangan`) dan tombol **🎲 Acak**. Sekali klik langsung jadi frame aktif (tersimpan sebagai frame custom `tpl-…` dan terkirim ke pasangan di mode room). |
| Mode Solo | Buat tes cepat atau kalau mau foto sendiri. Semua frame (bawaan maupun template) tetap bisa dipilih, tapi tampil sebagai **3 pose dalam satu kolom** (hanya A, tanpa kolom B) — jadi bisa foto sendiri lengkap 3 pose lalu unduh strip 1080×2700. |
| Mode lokal | Tanpa Supabase: `Buat Room` / `Gabung` jalan lewat `BroadcastChannel` — cuma buat 2 tab di browser yang sama, dengan handshake & batas 2 orang yang sama seperti mode online. |
| Kamera | Mirror on/off, ganti kamera depan/belakang (kalau perangkat mendukung), overlay panduan selalu nyala, fallback pesan ramah kalau kamera diblokir (termasuk browser dalam aplikasi seperti Instagram/TikTok). |
| Kamera live terus nyala | Begitu masuk room/solo, kamera langsung menyala dan tetap hidup sampai keluar room. Di halaman Pilih Frame live video tampil di dalam frame preview, di halaman Sesi Foto ada PiP pasangan di pojok bingkai kamera — termasuk saat countdown, setelah sesi selesai, dan saat retake. WebRTC video-only (tanpa mikrofon), auto-reconnect kalau jaringan putus sebentar, memakai STUN publik gratis (tanpa billing) dengan opsi TURN kalau nanti dibutuhkan. |
| PWA / offline | Bisa di-install ke home screen (Android/desktop) lewat menu browser; shell aplikasi (HTML/CSS/JS/font/ikon) di-cache service worker jadi tetap kebuka walau internet putus (room online & Supabase tetap butuh internet). |
| Tahan gangguan | Foto pakai ack + retry otomatis, frame custom dikirim per-chunk dengan konfirmasi, kalau koneksi putus strip yang sudah jadi tetap bisa diunduh. |

---

## Jalanin di komputer sendiri

Kamera di browser cuma jalan di **`localhost`/`127.0.0.1` atau HTTPS**, jadi jangan buka `index.html` langsung dengan klik dua kali (`file://`). Paling gampang pakai server statis bawaan Python:

```bash
cd photobooth
python -m http.server 8123
```

Lalu buka **<http://127.0.0.1:8123/>** di Chrome/Edge/Firefox/Safari.

- Tanpa konfigurasi apa pun, kamu sudah bisa pakai **Mode Solo** dan **Mode lokal** (buka tab kedua di browser yang sama, klik `Buat Room` di tab 1, lalu `Gabung` pakai kodenya di tab 2).
- Mau tes dari HP di jaringan Wi-Fi yang sama? Kamera butuh HTTPS, jadi paling praktis tes lewat GitHub Pages (atau tunnel HTTPS seperti `cloudflared` / `ngrok`).

---

## 2. Aktifkan mode online gratis (Supabase)

Cukup sekali, sekitar 5 menit. Tidak perlu bikin tabel apa pun untuk fitur inti.

1. Daftar/masuk di <https://supabase.com> → **New project**. Pilih nama bebas, region terdekat (mis. Singapore), dan simpan database password (nggak dipakai di sini).
2. Tunggu proyek selesai disiapkan (± 1–2 menit).
3. Buka **Project Settings → API** (di dashboard baru: menu **Data API** / **API Keys**):
   - Salin **Project URL**, contoh `https://abcdefghijklm.supabase.co`
   - Salin **anon / publishable key** (kunci publik yang memang aman ditaruh di browser)
4. Buka `js/config.js` di repo ini, tempel ke dua baris yang tersedia:

   ```js
   window.PB_CONFIG = {
     SUPABASE_URL: "https://abcdefghijklm.supabase.co",
     SUPABASE_ANON_KEY: "isi-anon-atau-publishable-key-di-sini"
   };
   ```

5. Simpan. Muat ulang halaman: tulisan di lobby berubah jadi *"Room online siap ✨"*.
6. **Kunci channel room (sekali, ± 1 menit):** buka **SQL Editor → New query**, tempel blok SQL di bagian [Keamanan → Channel privat Supabase](#channel-privat-supabase-wajib-buat-keamanan-penuh) di bawah, lalu **Run**. Tanpa langkah ini room tetap jalan pakai channel publik bertoken acak; setelah SQL dijalankan, aplikasi otomatis pindah ke channel **privat** (`private: true`) dalam ± 5 menit (atau langsung setelah muat ulang/hapus cache situs).

> Di salinan repo ini `js/config.js` **sudah terisi** proyek Supabase-nya, jadi kalau kamu pakai proyek yang sama, langkah 1–5 di atas tidak perlu diulang — tinggal langkah 6 kalau belum pernah dijalankan.

Catatan:

- **Jangan pernah** menaruh *secret key* / `service_role` di `js/config.js`. Itu kunci rahasia yang bisa melewati semua aturan keamanan database.
- Proyek Supabase gratis otomatis **di-pause setelah 7 hari tanpa aktivitas**. Kalau kena pause, website menampilkan pesan untuk membuka dashboard → pilih proyek → **Resume project**. Lihat [bagian keep-alive](#4-biar-proyek-supabase-nggak-di-pause-opsional) kalau mau otomatis.
- Mau paksa Mode lokal walaupun Supabase sudah diisi? Tambahkan `?local=1` di URL, contoh `https://namakamu.github.io/photobooth/?local=1`.
- Kalau `js/config.js` masih kosong, tombol `Buat Room` dan `Gabung` otomatis jalan di Mode lokal (dengan keterangan di lobby).

---

## 3. Deploy gratis (Netlify atau GitHub Pages)

Pilih **salah satu** hosting di bawah — keduanya otomatis memberi HTTPS (syarat kamera jalan di HP). Kalau bingung, **Netlify Drop** paling gampang karena nggak wajib punya GitHub.

### Opsi A — Netlify Drop (paling gampang, tanpa GitHub)

1. Pastikan `js/config.js` sudah diisi URL + anon/publishable key Supabase, lalu tes dulu di lokal sampai lobby menulis *"Room online siap ✨"*.
2. Bikin zip berisi hanya file situs ini: `index.html`, `favicon.svg`, `css/`, `js/`, `vendor/`. Jangan sertakan `.git/`, `.github/`, `README.md`, atau zip-nya sendiri.
3. Daftar/masuk di <https://netlify.com>, lalu buka <https://app.netlify.com/drop>.
4. Drag zip (atau foldernya) ke kotak drop → tunggu beberapa detik → Netlify memberi alamat acak seperti `https://calm-cupcake-12345.netlify.app`.
5. Mau rapi? Buka **Site configuration → General → Change site name** → isi mis. `kita-booth-kalian` → alamatnya jadi `https://kita-booth-kalian.netlify.app`.
6. Buka alamat itu dari HP kamu dan HP pasangan → selesai.

Catatan Netlify:

- Drag & drop **tidak auto-update**. Setiap kali ada perubahan file (termasuk ganti isi `js/config.js`), zip ulang lalu deploy ulang lewat menu **Deploys → Drag and drop** di halaman situs yang sama.
- Kalau mau auto-update tiap `git push`, setelah repo ada di GitHub: Netlify → **Add new site → Import an existing project** → pilih repo → **Build command** kosongkan, **Publish directory** isi `.` → **Deploy**.
- Workflow keep-alive GitHub Actions (bagian 4) **tidak jalan** di Netlify kalau repo-nya tidak ada di GitHub — lihat catatan di bagian 4 untuk alternatifnya.
- Kuota gratis Netlify (paket Starter) ± 100 GB bandwidth/bulan, lebih dari cukup buat berdua.

### Opsi B — GitHub Pages

Repo harus **public** (Pages gratis untuk repo publik) dan akun GitHub gratis sudah cukup. Kalau repo lokal sudah ada (folder ini sudah di-`git init` dan di-commit di branch `main`):

```bash
cd photobooth
# buat dulu repo kosong bernama photobooth (public, tanpa README) di https://github.com/new
git remote add origin https://github.com/USERNAME/photobooth.git
git push -u origin main
```

Kalau mulai dari folder baru tanpa git:

```bash
cd photobooth
git init
git branch -M main
git add .
git commit -m "kita booth: photobooth berdua"
git remote add origin https://github.com/USERNAME/photobooth.git
git push -u origin main
```

Lalu di GitHub: buka repo → **Settings → Pages** → *Build and deployment* → Source: **Deploy from a branch** → Branch: **`main`** + folder **`/ (root)`** → **Save**.

Tunggu 1–2 menit, situs kamu ada di:

```
https://USERNAME.github.io/photobooth/
```

Bagikan alamat itu ke pasangan (boleh pakai nama repo lain, alamatnya ikut menyesuaikan). Setiap kali `git push` ke `main`, Pages otomatis memperbarui (tunggu 1–2 menit lalu hard refresh).

> Kalau mau pakai domain sendiri: tambahkan file `CNAME` di root dan atur DNS-nya (di luar cakupan README ini).

### Setelah online

- Buka halaman → isi nama panggilan → **Buat Room** → bagikan kode (tombol **Salin**).
- Pasangan buka alamat yang sama → isi nama → tempel kode → **Gabung**.
- Kamu (pembuat room) yang menekan **Mulai 3 Pose**. Hitung mundur dan pengambilan foto jalan di dua perangkat.

### TURN (opsional — default v16 cukup STUN gratis, tanpa billing)

**Default sekarang:** `TURN_ENDPOINT: ""` di `js/config.js`. Aplikasi cuma pakai STUN publik gratis (`stun:stun.cloudflare.com:3478`, `stun:stun.l.google.com:19302`, `stun:stun1.l.google.com:19302`) — nggak perlu kartu kredit/metode pembayaran apa pun, dan biasanya sudah cukup untuk video pasangan di Wi-Fi rumah/HP. TURN baru diperlukan kalau salah satu pihak di belakang Wi-Fi kantor/kampus/NAT ketat.

Kalau nanti mau mengaktifkan TURN (butuh akun yang bisa membuat TURN key; **Cloudflare Realtime TURN** punya kuota gratis 1.000 GB/bulan tapi pembuatan key self-serve bisa meminta billing — kalau diminta kartu, jangan lanjut):

Repo ini sudah menyertakan Worker siap pakai di `cloudflare/turn-worker/`:

1. Buka Cloudflare Dashboard → **Realtime** → **TURN Server** → buat TURN key. Salin **Key ID** dan **API Token** (secret).
2. Simpan keduanya sebagai secret Worker (jangan pernah ditulis di file client/repo):
   ```bash
   cd cloudflare/turn-worker
   wrangler secret put TURN_KEY_ID
   wrangler secret put TURN_KEY_API_TOKEN
   ```
3. Deploy Worker: `wrangler deploy` dari folder yang sama. URL default: `https://kita-booth-turn.<subdomain>.workers.dev` (Worker yang sudah ada: `https://kita-booth-turn.rdenmkyla.workers.dev`).
4. Isi `TURN_ENDPOINT` di `js/config.js` dengan `https://kita-booth-turn.rdenmkyla.workers.dev/turn-credentials` (origin `https://rdenmkyla.github.io` sudah ada di `ALLOWED_ORIGINS` pada `wrangler.toml`).
5. Tes: `curl -H "Origin: https://rdenmkyla.github.io" https://kita-booth-turn.rdenmkyla.workers.dev/turn-credentials` harus mengembalikan `{"iceServers":[...]}` berisi `turn:...`.

Alternatif tanpa kartu kredit: pakai penyedia TURN gratis yang nggak minta kartu (mis. free plan Metered.ca / Open Relay publik dengan batasan kuota & keamanan) lalu arahkan `TURN_ENDPOINT` ke Worker/proxy yang menyuplai kredensialnya. Kredensial TURN dari Worker Cloudflare berlaku 24 jam dan di-cache 6 jam di browser; Worker cuma melayani origin yang diizinkan di `wrangler.toml`.

---

## 4. Biar proyek Supabase nggak di-pause (opsional)

Repo ini sudah menyertakan workflow GitHub Actions `.github/workflows/keepalive.yml` yang mem-ping Supabase tiap 3 hari, plus `PB.Room.pingSupabase()` yang jalan tiap halaman lobby dibuka.

**Langkah sekali pasang:**

1. Di Supabase → **SQL Editor** → **New query** → jalankan:

   ```sql
   create table if not exists public.ping (
     id int primary key
   );

   insert into public.ping (id) values (1)
   on conflict (id) do nothing;

   alter table public.ping enable row level security;

   create policy "ping boleh dibaca publik"
     on public.ping for select
     to anon, authenticated
     using (true);

   -- wajib kalau saat bikin proyek opsi "Grant API access to new tables automatically" tidak dicentang
   grant usage on schema public to anon, authenticated;
   grant select on public.ping to anon, authenticated;
   ```

   Tabel ini cuma berisi satu baris angka `1`; nggak ada data kalian di situ.

   Cara cek cepat: buka `https://PROYEK.supabase.co/rest/v1/ping?id=eq.1&select=id` pakai header `apikey: <anon/publishable key>` dan `Authorization: Bearer <anon/publishable key>` — kalau berhasil, hasilnya `[{"id":1}]`. (Halaman lobby juga memanggil endpoint ini otomatis tiap kali dibuka, jadi kunjungan ke situs ikut dihitung sebagai aktivitas.)

2. Kalau repo ada di GitHub → **Settings → Secrets and variables → Actions → New repository secret**, tambahkan dua secret:
   - `SUPABASE_URL` → Project URL Supabase kamu
   - `SUPABASE_ANON_KEY` → anon/publishable key yang sama dengan di `js/config.js`

   Lalu buka tab **Actions** → workflow **Supabase keep-alive** → **Run workflow** buat ngetes. Kalau hijau, beres.

3. Kalau hosting-nya di Netlify Drop dan **tidak** ada repo GitHub, workflow Actions tidak bisa dipakai. Alternatifnya:
   - pakai cron eksternal gratis (mis. cron-job.org) buat memanggil URL REST `.../rest/v1/ping?id=eq.1&select=id` dengan header `apikey` + `Authorization` di atas tiap 3 hari, atau
   - taruh repo di GitHub (boleh repo terpisah) supaya workflow-nya jalan, atau
   - paling santai: buka dashboard Supabase dan klik **Resume project** kalau proyeknya ter-pause.

Catatan:

- Kalau secret belum diisi, workflow selesai dengan pesan "lewati ping" tanpa error.
- GitHub Actions juga menonaktifkan jadwal setelah repo **60 hari tanpa aktivitas**. Kalau kamu nggak pernah push dalam 2 bulan, buka tab Actions dan aktifkan lagi workflow-nya (atau klik *Run workflow*).
- Ini cuma memperpanjang umur proyek gratis; kalau proyek sudah terlanjur di-pause, tetap harus di-Resume manual dari dashboard Supabase.

---

## Cara pakai

### Mode online (2 perangkat)

1. Berdua buka alamat website.
2. **Pembuat room** (boleh siapa saja): isi nama → **Buat Room** → salin kode 8 karakter → kirim ke pasangan.
3. **Pasangan**: isi nama → tempel kode di kolom `KODE ROOM` → **Gabung**. Kalau muncul "Room nggak ketemu", cek kodenya atau pastikan pembuat room masih membuka room-nya. Room cuma buat 2 orang: kalau ada orang ketiga yang tahu kodenya, dia ditolak dengan pesan "Room sudah penuh — maksimal 2 orang".
4. Begitu badge hijau (*Terhubung · Nama*) muncul, kalian mendarat di halaman **Pilih Frame**: klik frame buat lihat preview-nya (strip jadi + label kolom A/B), matikan stempel tanggal kalau mau, lalu tekan **Lanjut Foto →**. Pilihan frame & tanggal langsung diikuti sisi lain.
5. Di halaman foto, **pembuat room** menekan **Mulai 3 Pose**. Hitungan mundur **5 detik** jalan serentak di dua layar (overlay panduan selalu nyala dan selalu di tengah), lalu jepret pose 1, jeda sebentar, lanjut sampai semua kotak terisi. Tamu yang masih di halaman Pilih Frame otomatis dibawa ke halaman foto begitu sesi dimulai.
6. Setelah selesai: cek strip di panel **Hasil Strip**, lalu tekan **⬇ Unduh PNG** atau **📤 Bagikan / Simpan** (di HP: menu share → Simpan ke Galeri / aplikasi lain; kalau browser belum mendukung, file otomatis diunduh). Nama file: kita-booth-TANGGAL-nama-kode.png. Kurang pas? **← Ganti Frame** buat balik ke Pilih Frame kapan saja (nggak bisa pas sesi jalan).
7. Kurang pas di satu pose? **Klik kotak di preview strip** lalu tekan **↻ Ulangi pose terpilih**. Di mode online, kalau yang diklik kotak pasangan, dia yang akan motret ulang (kamu ikut hitungan mundur); kalau kotakmu sendiri, kamu yang motret ulang dan pasangan ikut menemani hitungan mundur. Pasangan juga bisa memulai retake dari sisinya sendiri.

### Mode Solo

Klik **Langsung Mode Solo →** di lobby (nama boleh diisi atau dikosongkan). Cocok buat tes kamera/frame atau foto sendiri. Kamu mendarat di halaman **Pilih Frame** seperti room biasa, dengan semua 4 frame bawaan + 34 template tersedia — tapi tampilannya menyesuaikan: **3 kotak foto dalam satu kolom** (A1–A3, tanpa kolom B) di tengah strip. Countdown tetap 5 detik, overlay panduan selalu nyala, retake 1 pose jalan, dan tombol unduh/bagikan menghasilkan PNG 1080×2700.

### Galeri strip lokal

Galeri strip lokal sudah **dihapus dari UI**. Strip yang sudah jadi tidak lagi disimpan/tampil di perangkat ini — langsung unduh PNG atau bagikan saja setelah sesi selesai.

### Mode lokal (2 tab di browser yang sama)

Kalau `js/config.js` belum diisi (atau ada `?local=1`), tombol **Buat Room** dan **Gabung** otomatis pakai `BroadcastChannel`:

- Tab 1: isi nama → **Buat Room** → salin kodenya.
- Tab 2 (browser yang sama): isi nama → tempel kode → **Gabung**.
- Sisanya sama persis dengan mode online. Ini juga cara paling gampang buat ngetes semua fitur sebelum push ke GitHub.

### Kalau ada yang keluar / koneksi putus

- Pembuat room bisa menekan **Batalkan** saat sesi berjalan (pasangan ikut dibatalkan).
- Kalau pasangan keluar di tengah sesi, strip yang sudah terkumpul tetap bisa diunduh; slot yang belum terisi ditandai placeholder.
- Setelah selesai, tombol berubah jadi **Ulangi N Pose** (sesuai jumlah pose frame aktif) buat sesi baru. Kalau cuma mau mengulang satu pose, pakai **↻ Ulangi pose terpilih** lewat klik kotak di preview strip.

### Install sebagai aplikasi (PWA / offline)

- Di Chrome/Edge (Android/desktop): menu browser → **Install app / Tambahkan ke layar utama**. Di iPhone (Safari): **Share → Add to Home Screen**.
- Setelah pertama kali dibuka, shell aplikasi (HTML, CSS, JS, ikon, font) disimpan service worker (`sw.js`), jadi kalau internet putus aplikasi tetap kebuka dan halaman Pilih Frame tetap bisa dipakai. Room online, Supabase, dan pengiriman foto tetap butuh internet.
- Waktu online, service worker selalu ambil versi terbaru dari server dulu (network-first), jadi update dari GitHub/Netlify langsung kepakai di buka berikutnya.

---

## Frame custom

Editor frame custom sudah **dicabut dari UI** — sekarang alurnya cuma: **Masuk → Pilih Frame → Foto → Download**.

- **38 frame siap pilih** di halaman Pilih Frame: 4 frame bawaan + 34 template pilihan (8 kategori, termasuk 💑 Pasangan dengan 6 template), lengkap dengan pencarian dan tombol 🎲 Acak. Klik frame langsung berubah preview-nya; preview menampilkan strip jadi (foto dummy bersih) dengan badge **A1–A3** (kamu, kiri, pink) dan **B1–B3** (pasangan, kanan, ungu) di dalam tiap kotak — di mode solo cuma **A1–A3** dalam satu kolom. Kartu yang lagi dipakai ditandai tepat satu (nggak ada lagi dua kartu terpilih bareng), dan nggak ada lagi caption "3 pose" di bawah tiap kartu.
- **Semua frame 3 pose:** tidak ada lagi pilihan jumlah foto. Frame bawaan/template/custom lama semuanya dinormalisasi ke 3 pose simetris di tengah strip: 3 baris × 2 kolom untuk berdua, atau 3 baris × 1 kolom (A saja) untuk solo.
- Klik template akan menyimpannya sebagai frame custom `tpl-…` di IndexedDB perangkat ini (sekali per template), lalu di mode room terkirim ke pasangan buat dipakai bareng. Frame custom lama (dari versi sebelumnya) tetap muncul di picker dan bisa dipilih, tapi tidak bisa dibuat/diedit lagi dari UI.
- Stempel tanggal bisa dimatikan dari halaman Pilih Frame; caption bawaan tiap frame tampil di strip.

---

## Struktur folder

```
photobooth/
├── index.html                  # semua tampilan: lobby → Pilih Frame → sesi foto
├── manifest.webmanifest        # manifest PWA (install ke home screen)
├── sw.js                       # service worker: shell offline + network-first
├── favicon.svg
├── icons/                      # ikon PWA 192 & 512 (any + maskable)
├── css/
│   └── style.css               # tema, komponen, responsif, modal, animasi
├── js/
│   ├── config.js               # ← isi SUPABASE_URL & SUPABASE_ANON_KEY di sini
│   ├── util.js                 # helper: kode room, canvas, blob, toast, suara
│   ├── frames.js               # 4 frame bawaan, 34 template (8 kategori), layout 3 pose berdua & solo
│   ├── frame-store.js          # simpan/muat frame custom (tpl-…) di IndexedDB; store strip lama tidak dipakai UI lagi
│   ├── strip.js                # penyusun strip 1080×2700 (frame + foto + caption + tanggal + overlay kamera)
│   ├── camera.js               # akses kamera, mirror, kompresi JPEG
│   ├── state.js                # state bersama + helper kecil (storage, frame aktif, slot, mode solo/pasangan)
│   ├── room.js                 # transport room aman: lobby handshake ECDH + channel bertoken (Supabase privat/fallback publik, BroadcastChannel lokal)
│   ├── template-gallery.js     # galeri halaman Pilih Frame: cari, kategori, acak, thumbnail cache
│   ├── ui.js                   # tampilan: pindah view, overlay kamera, panel status, tombol, toast error room, hati lobby
│   ├── transfer.js             # kirim frame custom per-potongan + kirim foto andal (ack/retry)
│   ├── preview.js              # halaman Pilih Frame: galeri, dummy preview, badge A/B, pilih & sinkron frame
│   ├── session.js              # sesi foto: bikin/gabung/keluar room, kamera, countdown 5 detik, retake, unduh/bagikan
│   └── main.js                 # perakit: inisialisasi, binding tombol, API PB.App (tanpa logika alur)
├── vendor/
│   └── supabase.js             # supabase-js (disimpan lokal biar nggak tergantung CDN)
├── .github/workflows/keepalive.yml  # ping Supabase tiap 3 hari (opsional)
└── README.md
```

Font diambil dari Google Fonts (`Bungee`, `Pacifico`, `Playfair Display`, `Quicksand`, `Space Mono`); kalau internet lambat/keblok, tampilan tetap jalan dengan font cadangan sistem.

---

## Batasan & hal yang perlu diketahui

- **Foto sesi nggak pernah di-upload ke server.** Supabase cuma meneruskan pesan (broadcast) dan status hadir (presence) di channel room; nggak ada tabel/storage yang menyimpan foto, nama, atau frame. Frame custom (`tpl-…` + frame lama) cuma hidup di IndexedDB perangkatmu; galeri strip lokal sudah dihapus dari UI. Kalau satu sisi keluar sebelum sempat mengunduh strip sesi, foto di sisi itu hilang dari sesi.
- **Room maksimal 2 orang.** Pembuat room cuma mengangkat satu tamu pertama; tamu berikutnya ditolak (`room-full`). Kalau tamu yang diangkat keluar/menutup tab, slotnya dilepas otomatis dalam ± 3–8 detik, jadi pasangan tetap bisa gabung ulang. Kalau mau "reset" room, pembuat room tinggal keluar lalu **Buat Room** lagi (kode baru).
- **Channel privat butuh RLS `realtime.messages`.** Tanpa SQL di bagian [Keamanan](#keamanan), aplikasi memakai channel publik bertopik token acak (lihat penjelasan di sana). Setelah SQL dijalankan, channel privat aktif otomatis.
- **Batas paket gratis Supabase:** payload broadcast maks **256 KB** per pesan, 100 pesan/detik, 200 koneksi bersamaan. Aplikasi ini menyesuaikan: tiap foto dikompres di bawah ±195.000 karakter (sekitar 146 KB), frame custom dikirim dalam potongan 120.000 karakter. Untuk pemakaian berdua, kuotanya sangat longgar.
- **Proyek gratis Supabase di-pause setelah 7 hari tanpa aktivitas.** Pesan error di aplikasi sudah mengarahkan ke tombol *Resume project*.
- **Kamera butuh HTTPS atau localhost.** Di browser dalam aplikasi (Instagram, TikTok, Line, dll.) kamera & unduhan sering diblokir; aplikasi mendeteksi ini dan menyarankan buka di Chrome/Safari.
- **Unduhan di iPhone/iPad:** Safari iOS menyimpan file ke app **Files**; cek di sana kalau unduhan nggak langsung muncul di Galeri. Tombol **📤 Bagikan / Simpan** pakai menu share bawaan HP (ada opsi *Save Image* / simpan ke Galeri di banyak perangkat).
- **PWA/offline:** service worker cuma menyimpan shell aplikasi (HTML/CSS/JS/ikon/font) di perangkat kamu; foto & frame tetap nggak pernah di-upload ke server. Fitur online (room, sinkron pasangan, Supabase) tetap butuh internet.
- **Countdown selalu 5 detik** buat semua pose & kedua sisi — nggak ada lagi pilihan durasi/burst di UI.
- **Mode lokal cuma untuk 2 tab di browser yang sama** — beda perangkat butuh Supabase.
- **Nama panggilan & frame custom lama** disimpan di `localStorage`/`IndexedDB` perangkat kamu sendiri. Editor frame custom sudah dicabut dari UI — frame yang sudah tersimpan tetap nempel di picker, cuma nggak bisa diedit/dibuat baru lagi.
- **Desain frame bawaan orisinal.** Jangan upload gambar milik orang lain/karakter berhak cipta ke frame custom kalau mau dibagikan publik.

---

## Troubleshooting

| Gejala | Penyebab & solusi |
| --- | --- |
| "Kamera nggak ketemu di perangkat ini" / "Izin kamera ditolak" | Browser belum diizinkan pakai kamera. Klik ikon kunci/kamera di address bar → izinkan kamera → muat ulang atau ketuk area kamera buat coba lagi. Pastikan alamatnya `https://` atau `localhost`/`127.0.0.1`. |
| Kamera kebuka tapi hitam / nggak ada gambar | Coba **Ganti Kamera**; tutup aplikasi lain yang lagi pakai kamera; di laptop cek apakah kamera ditutup fisik (webcam shutter). |
| "Room nggak ketemu" padahal kode benar | Pastikan pembuat room masih membuka room-nya (jangan refresh/keluar) dan kodenya 8 karakter (`XXXX-XXXX`). Di mode online, beri jeda sebentar lalu coba **Gabung** lagi. Kalau sebelumnya ada tamu lain yang sempat masuk lalu keluar, tunggu ± 8 detik sampai slot tamu dilepas. |
| "Room sudah penuh — maksimal 2 orang" | Room memang cuma buat 2 orang (pembuat room + 1 tamu). Orang ketiga yang tahu kodenya sengaja ditolak dan nggak menerima frame/foto apa pun. Minta pembuat room keluar lalu **Buat Room** baru buat sesi berikutnya. |
| Console menulis "channel privat belum diizinkan — pakai channel publik bertoken acak" | Proyek Supabase belum punya policy RLS untuk `realtime.messages`. Room tetap jalan (aman dari orang yang cuma tahu kode karena pakai token acak + handshake), tapi biar channel-nya benar-benar privat di level Supabase, jalankan blok SQL di bagian [Keamanan](#channel-privat-supabase-wajib-buat-keamanan-penuh). Setelah itu tunggu ± 5 menit atau muat ulang halaman. |
| "Room online lagi dikunci buat keamanan…" | Channel privat ditolak Supabase dan fallback publik juga gagal. Cek `js/config.js` (URL + anon key benar), pastikan proyek nggak di-pause, lalu muat ulang. |
| "Gagal nyambung ke layanan room" + pesan pause | Proyek Supabase mungkin di-pause atau URL/key salah. Buka dashboard Supabase → **Resume project**; cek ulang `js/config.js` (URL harus diawali `https://`). |
| Tombol Buat Room jalan di Mode lokal padahal sudah isi config | Cek `js/config.js` tidak ada salah ketik/spasi; URL harus lengkap `https://...supabase.co`; muat ulang halaman (Ctrl+F5). Pastikan URL tidak sedang memakai `?local=1`. |
| Pasangan masuk tapi frame custom nggak muncul | Lihat status di bawah toggle tanggal (mis. "Mengirim frame… 3/5"). Kalau gagal, ekspor `.pbframe` dari daftar frame tersimpan dan minta pasangan **Impor .pbframe**. |
| Foto pasangan nggak masuk di beberapa pose | Aplikasi otomatis minta kirim ulang; kalau tetap kosong, slot ditandai placeholder di strip. Ulangi sesi dengan koneksi lebih stabil. |
| Tombol unduh nggak menghasilkan file | Browser dalam aplikasi sering memblokir unduhan. Buka di Chrome/Safari; coba lagi **Unduh PNG**. |
| Halaman blank setelah update | Hard refresh (Ctrl+Shift+R / Cmd+Shift+R). Pastikan tidak ada file yang gagal ter-push. |
| Keep-alive Actions gagal | Cek secret `SUPABASE_URL` & `SUPABASE_ANON_KEY`, pastikan tabel `ping` + policy + `grant select` sudah dibuat, dan proyek belum di-pause. |
| `.../rest/v1/ping` balas 401/403/`permission denied` | Jalankan ulang blok SQL di bagian 4 (terutama baris `grant usage` dan `grant select`), lalu cek `js/config.js` memakai anon/publishable key yang benar. |
| Netlify menampilkan halaman lama setelah update | Deploy ulang zip-nya (Deploys → Drag and drop), tunggu status *Published*, lalu hard refresh di browser. |

---

## Keamanan

### Room cuma buat berdua

- **Maksimal 2 orang per room.** Pembuat room (host) cuma mengangkat **satu tamu pertama** yang mengirim `join-request` di topik lobby (`room:lobby:KODE`). Tamu berikutnya dibalas `room-deny` dan di aplikasi muncul pesan "Room sudah penuh — maksimal 2 orang"; mereka nggak pernah dapat token channel aman, jadi nggak bisa membaca frame, foto, atau sinkronisasi apa pun.
- **Handshake ECDH + token acak.** Tamu bikin pasangan kunci ECDH P-256 sekali pakai dan mengirim kunci publiknya di `join-request`. Host bikin token acak 192-bit, membungkusnya dengan AES-GCM (kunci hasil ECDH), lalu mengirim `room-admit` ke tamu itu saja. Semua pesan aplikasi (presence, pilih frame, foto, retake, dll.) lewat topik channel aman **`room:sec:KODE:TOKEN`** — orang yang cuma tahu kode room nggak tahu tokennya, jadi nggak bisa ikut membaca.
- **Pesan dari pengirim asing dibuang.** Host cuma menerima pesan di channel aman dari `sid` tamu yang diangkat; tamu cuma menerima pesan di channel aman dari `sid` host yang mengangkatnya. Pesan dengan `from` lain diabaikan, presence asing nggak mengubah pasangan.
- **Tamu cuma menerima `room-admit`/`room-deny` dari host di lobby**, lalu langsung menutup lobby setelah diangkat. Kalau pengirimnya sudah tercatat di presence lobby sebagai bukan host, pesannya dibuang; kalau presence belum masuk (sering telat 0,5–2 detik di Supabase), `room-admit` langsung diproses biar tamu nggak nunggu. Setelah channel aman host tersambung, host menunggu sampai ± 8 detik sebelum melepas slot tamu kalau tamu nggak muncul; kalau tamu hilang ± 3 detik, host menandai pasangan terputus dan siap menerima tamu lagi.
- **Kode room tetap rahasia undangan.** Kode 8 karakter dari alfabet 32 huruf/angka (tanpa `I`, `O`, `0`, `1`) sulit ditebak, tapi siapa pun yang tahu kode dan **lebih dulu** mengirim `join-request` bisa mengambil slot tamu. Bagikan kode/link undangan cuma ke pasanganmu; kalau bocor, pembuat room tinggal keluar lalu **Buat Room** baru (kode & token baru).
- **Mode lokal (`?local=1`)** pakai protokol, ECDH, token, dan batas 2 tab yang sama lewat `BroadcastChannel`.

### Channel privat Supabase (wajib buat keamanan penuh)

Aplikasi mencoba membuat channel Supabase dengan `private: true`. Supaya diizinkan, pasang policy RLS di `realtime.messages` (sekali saja):

1. Buka Supabase Dashboard → **SQL Editor** → **New query**.
2. Tempel dan **Run**:

   ```sql
   -- Channel privat kita·booth: anon key cuma boleh baca/tulis topik room:*
   -- (lobby: room:lobby:KODE, channel aman: room:sec:KODE:TOKEN)
   alter table realtime.messages enable row level security;

   drop policy if exists "kita-booth baca channel room" on realtime.messages;
   create policy "kita-booth baca channel room"
     on realtime.messages for select
     to anon, authenticated
     using (realtime.topic() like 'room:%');

   drop policy if exists "kita-booth kirim channel room" on realtime.messages;
   create policy "kita-booth kirim channel room"
     on realtime.messages for insert
     to anon, authenticated
     with check (realtime.topic() like 'room:%');
   ```

3. Tunggu ± 5 menit (status channel privat di-cache 5 menit di browser) atau muat ulang/hapus cache situs. Kalau berhasil, nggak ada lagi pesan fallback di console dan channel aman berjalan sebagai channel privat.

**Kalau SQL belum dipasang:** Supabase menolak channel privat (`CHANNEL_ERROR: Unauthorized …`), lalu aplikasi otomatis pindah ke channel **publik** dengan topik `room:sec:KODE:TOKEN` yang sama (token tetap acak & nggak bisa ditebak dari kode room; pesan dari sid asing tetap dibuang). Bedanya: di level Supabase, channel publik bisa di-subscribe siapa pun yang tahu topik lengkapnya — topik itu cuma diketahui host & tamu yang diangkat lewat handshake ECDH, tapi belum dikunci oleh RLS. Jalankan SQL di atas buat mengunci penuh.

### Lain-lain

- `SUPABASE_ANON_KEY` (atau publishable key) **memang dirancang publik** dan aman berada di `js/config.js` repo publik. Kunci ini cuma bisa melakukan hal-hal yang diizinkan aturan RLS.
- **Jangan pernah** menempel `service_role` / secret key di file mana pun di repo ini, di secret GitHub Actions, atau di chat.
- Fitur inti tidak memakai tabel/storage Supabase sama sekali; tidak ada data foto/nama yang tersimpan di database. Foto, frame, dan pesan cuma lewat broadcast (ephemeral) di channel room.
- `crypto.subtle` (WebCrypto) butuh HTTPS atau `localhost`/`127.0.0.1`. Di konteks yang nggak aman, aplikasi jatuh ke token polos tanpa ECDH — jadi selalu buka lewat HTTPS/localhost.

Selamat foto-fotoan berdua! 📸💕
