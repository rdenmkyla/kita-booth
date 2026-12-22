# kita·booth 💕

Photobooth online **100% gratis** buat kalian berdua yang lagi LDR. Berdua beda kota, beda pulau, atau beda negara? Tetap bisa "foto bareng" dalam satu strip: kalian masuk ke room yang sama, hitung mundur jalan serentak di dua perangkat, lalu masing-masing mengunduh strip PNG yang sama persis.

- **Tanpa install, tanpa build tool, tanpa server bayar.** Murni HTML + CSS + JavaScript.
- **Hosting gratis** di GitHub Pages atau Netlify (HTTPS otomatis, syarat kamera di browser).
- **Mode online gratis** pakai Supabase Realtime (Broadcast + Presence) — cukup daftar akun Supabase, tanpa kartu kredit.
- **Foto nggak disimpan di server mana pun.** Foto dan frame cuma "lewat" sebentar, langsung hilang setelah sesi/room ditutup.
- **Tanpa desain berhak cipta.** Semua 4 frame bawaan digambar sendiri pakai Canvas.

> **Status:** sudah dites end-to-end di Chrome untuk **Mode Solo**, **Mode lokal (2 tab)**, **Mode online lewat proyek Supabase sungguhan** (bikin room, gabung, sinkron frame & tanggal dua arah, sesi pose, ide pose acak, retake 1 pose dari dua sisi, unduh PNG 1080×2700, kirim frame custom 7 potongan, pasangan keluar lalu gabung lagi), editor **Frame Custom** (galeri 66 template dengan 7 kategori + pencarian + acak, grid + magnet + rapikan otomatis, input posisi presisi, latar bawaan & upload gambar, tambah/hapus/duplikat kotak, bentuk/bingkai/filter/crop foto, stiker & teks, gaya tanggal & caption, undo/redo, frame asimetris, sesi yang ikut menyesuaikan jumlah pose), burst 3 foto pilih terbaik, bagikan/simpan ke Galeri, overlay frame + hitungan mundur di kamera, animasi halus & ramah reduced-motion, PWA/offline shell, link undangan room, solo dua kolom, template langsung dari room, dan galeri riwayat strip lokal. Panduan hosting tersedia untuk **Netlify (Drop)** maupun **GitHub Pages**.

**Link:**
- 🌐 Situs online: <https://kita-booth.netlify.app>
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
| Mode online (2 perangkat) | Pembuat room dapat kode 8 karakter (contoh `ABCD-2345`), pasangan tinggal gabung pakai kode itu. Di header room ada tombol **🔗 Link** buat menyalin link undangan (`?room=KODE`) — pasangan tinggal klik, kode langsung terisi. |
| Pose serentak | Hitung mundur jalan bareng di dua perangkat (bisa 3 / 5 / 7 detik); frame bawaan 4 pose, frame custom ikut jumlah kotak/pose yang kamu atur (1–8 pose per sisi). |
| Ide pose acak | Tiap pose dapat ide pose seru yang sama di dua perangkat (mis. "Peace sign ✌️", "Peluk bantal 🧸") — bisa dimatikan. |
| Foto per pose | Pilih 1 foto atau **3 foto (burst)** lalu pilih yang paling bagus sebelum masuk strip. |
| Retake 1 pose | Setelah sesi selesai, klik kotak di preview strip lalu **Ulangi pose**. Di mode online, pasangan otomatis ikut motret ulang (kamu bisa minta pasangan mengulang kotaknya, atau minta dia menemani hitung mundur saat kamu mengulang). Hasil strip terbaru otomatis menggantikan versi galeri sesi yang sama. |
| Strip 1080×2700 | Kolom kiri = pembuat room, kolom kanan = pasangan. Hasil akhir diunduh PNG resolusi penuh, **atau dibagikan / disimpan ke Galeri** lewat tombol **📤 Bagikan / Simpan** (Web Share API di HP). |
| Galeri strip lokal | Setiap strip yang selesai **otomatis tersimpan di perangkat ini** (maks. 12 terakhir, IndexedDB): tombol **🖼️ Galeri strip-ku** di panel Hasil → klik thumbnail buat lihat besar, lalu unduh / bagikan / hapus lagi kapan saja tanpa harus foto ulang. |
| Caption & tanggal | Stempel tanggal otomatis (bisa dimatikan) + **caption custom** di bawah strip (mis. `Rani & Bima 💕`). Pilihan tanggal, caption, dan frame ikut tersinkron ke pasangan. |
| Overlay kamera | Panduan bentuk & bingkai kotak yang lagi difoto tampil langsung di atas video kamera, mengikuti bingkai frame yang aktif — bisa dimatikan. |
| 4 frame bawaan | Strawberry Milk, Coquette Bow, Y2K Chrome, Korean Clean 4-Cut. Semua digambar orisinal dengan Canvas. |
| 66 template siap pakai | **7 kategori**: 💗 Manis Pink (10), 🧸 Cute & Lucu (12), 💿 Y2K & Retro (8), 🌿 Alam & Segar (10), 🌙 Elegan Gelap (7), 🤍 Minimal & Polos (7), 🎉 Musiman & Hari Besar (12) — mulai dari Love Letter, Coquette Bow, Cute Bear, Bunny Hop, Cat Cafe, Cyber Babe, Neon Love, Ocean Breeze, Midnight Elegant, sampai Korean Minimal. Ada **pencarian** (mis. `bear`, `y2k`, `2 pose`) dan tombol **🎲 Acak**. Sekali klik langsung jadi frame utuh (latar, kotak, hiasan, caption, tanggal), tinggal diedit. |
| Frame custom | Bebas bikin frame sendiri: upload gambar (PNG/JPG/WebP maks 5 MB) **atau** pakai 16 palet latar + 11 pola bawaan tanpa upload. Jumlah kotak fleksibel (1–16 kotak, maks 8 pose per sisi), simpan di browser, otomatis dikirim ke pasangan saat room online. |
| Editor frame lengkap | **Grid + magnet (snap)** ke tengah/grid/tepi kotak lain + garis bantu sejajar, **🧹 Rapikan otomatis**, **tengah kanan-kiri / atas-bawah**, **samakan pasangan A↔B**, **input posisi & ukuran presisi (px)**, **tambah / hapus / duplikat kotak**, **layout cepat 1–8 pose**, resize dengan **Shift** (kunci rasio 3:4) atau **Alt** (dari tengah), **bentuk kotak** (membulat, kotak, lingkaran/oval, hati), **bingkai** (warna & tebal), bayangan, **filter foto** (hitam putih, warm, cool, pink, vintage, faded, vivid), fit cover/contain, **posisi crop** (atas/tengah/bawah), **stiker emoji & teks** bebas (geser, ukuran, putar, font, warna), **gaya stempel tanggal & caption**, **undo/redo**, unduh template PNG 1080×2700 sesuai kotak, ekspor/impor `.pbframe`. |
| Mode Solo | Buat tes cepat atau kalau mau foto sendiri (kolom A terisi, kolom B placeholder). Aktifkan **Isi kolom B juga (solo)** buat motret kotak A lalu B tiap pose — strip jadi lengkap sendiri dalam satu sesi. |
| Mode lokal | Tanpa Supabase: `Buat Room` / `Gabung` jalan lewat `BroadcastChannel` — cuma buat 2 tab di browser yang sama. |
| Kamera | Mirror on/off, ganti kamera depan/belakang (kalau perangkat mendukung), overlay panduan frame, suara hitungan & shutter on/off, fallback pesan ramah kalau kamera diblokir (termasuk browser dalam aplikasi seperti Instagram/TikTok). |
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

> Di salinan repo ini `js/config.js` **sudah terisi** proyek Supabase-nya, jadi kalau kamu pakai proyek yang sama, langkah 1–5 di atas tidak perlu diulang.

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
- Kamu (pembuat room) yang menekan **Mulai 4 Pose** (atau **Mulai N Pose** kalau frame custom-mu punya N pose). Hitung mundur dan pengambilan foto jalan di dua perangkat.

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
3. **Pasangan**: isi nama → tempel kode di kolom `KODE ROOM` → **Gabung**. Kalau muncul "Pembuat room terputus", cek kodenya atau pastikan pembuat room masih membuka room-nya.
4. Begitu badge di kamera hijau (*Terhubung · Nama*), kalian bisa saling ganti frame, toggle tanggal, dan caption — pilihan di satu sisi langsung diikuti sisi lain. Di panel **Pilih Frame** juga ada opsi sesi: durasi hitung mundur (3/5/7 detik), foto per pose (1 atau 3 burst), ide pose acak, dan suara hitungan/shutter. Tombol **Overlay** di kamera buat nampilin/menyembunyikan panduan bingkai.
5. **Pembuat room** menekan **Mulai 4 Pose** (frame bawaan) atau **Mulai N Pose** (frame custom). Di layar kalian berdua muncul ide pose + hitungan mundur, lalu otomatis jepret pose 1, jeda sebentar, lanjut pose berikutnya sampai semua kotak foto frame terisi. Kalau pakai mode burst 3 foto, setelah jepret akan muncul 3 thumbnail — klik yang paling bagus.
6. Setelah selesai: cek strip di panel **Hasil Strip**, lalu tekan **⬇ Unduh PNG** atau **📤 Bagikan / Simpan** (di HP: menu share → Simpan ke Galeri / kirim ke aplikasi lain; kalau browser belum mendukung, file otomatis diunduh). Nama file: `kita-booth-TANGGAL-nama-kode.png`. Strip ini juga **otomatis tersimpan di 🖼️ Galeri strip-ku** (perangkat ini saja, maks. 12 terakhir) — bisa dibuka, diunduh, atau dibagikan lagi kapan saja, termasuk setelah refresh/keluar room.
7. Kurang pas di satu pose? **Klik kotak di preview strip** lalu tekan **↻ Ulangi pose N**. Di mode online, kalau yang diklik kotak pasangan, dia yang akan motret ulang (kamu ikut hitungan mundur); kalau kotakmu sendiri, kamu yang motret ulang dan pasangan ikut menemani hitungan mundur. Pasangan juga bisa memulai retake dari sisinya sendiri. Hasil galeri sesi itu otomatis ter-update.

### Mode Solo

Klik **Langsung Mode Solo →** di lobby (nama boleh diisi atau dikosongkan). Cocok buat tes kamera/frame. Kolom kiri (A) terisi fotomu, kolom kanan (B) tetap placeholder. Semua fitur sesi (ide pose, burst, retake, overlay, caption, bagikan) jalan juga di mode ini.

Mau strip lengkap sendiri? Aktifkan **Isi kolom B juga (solo)** di panel frame — tiap pose kamu akan motret kotak A lalu B secara berurutan (overlay & countdown terpisah per kotak), jadi satu sesi langsung menghasilkan strip utuh dua kolom.

### Galeri strip lokal

- Setiap sesi selesai, strip jadi (1080×2700 PNG + thumbnail) disimpan di IndexedDB browser perangkat ini (maks. 12 strip, yang paling lama/auto terbuang).
- Buka lewat tombol **🖼️ Galeri strip-ku** di panel Hasil Strip (atau thumbnail di panel galeri inline). Klik strip buat lihat besar, lalu **⬇ Unduh PNG**, **📤 Bagikan / Simpan**, atau **Hapus**.
- Retake pada sesi yang sama memperbarui record galerinya (nggak dobel).
- Data galeri cuma di perangkat/browser ini — nggak pernah di-upload ke server mana pun.

### Mode lokal (2 tab di browser yang sama)

Kalau `js/config.js` belum diisi (atau ada `?local=1`), tombol **Buat Room** dan **Gabung** otomatis pakai `BroadcastChannel`:

- Tab 1: isi nama → **Buat Room** → salin kodenya.
- Tab 2 (browser yang sama): isi nama → tempel kode → **Gabung**.
- Sisanya sama persis dengan mode online. Ini juga cara paling gampang buat ngetes semua fitur sebelum push ke GitHub.

### Kalau ada yang keluar / koneksi putus

- Pembuat room bisa menekan **Batalkan** saat sesi berjalan (pasangan ikut dibatalkan).
- Kalau pasangan keluar di tengah sesi, strip yang sudah terkumpul tetap bisa diunduh; slot yang belum terisi ditandai placeholder.
- Setelah selesai, tombol berubah jadi **Ulangi 4 Pose** (atau **Ulangi N Pose** sesuai frame custom yang aktif) buat sesi baru. Kalau cuma mau mengulang satu pose, pakai **↻ Ulangi pose N** lewat klik kotak di preview strip.

### Install sebagai aplikasi (PWA / offline)

- Di Chrome/Edge (Android/desktop): menu browser → **Install app / Tambahkan ke layar utama**. Di iPhone (Safari): **Share → Add to Home Screen**.
- Setelah pertama kali dibuka, shell aplikasi (HTML, CSS, JS, ikon, font) disimpan service worker (`sw.js`), jadi kalau internet putus aplikasi tetap kebuka dan editor frame tetap bisa dipakai. Room online, Supabase, dan pengiriman foto tetap butuh internet.
- Waktu online, service worker selalu ambil versi terbaru dari server dulu (network-first), jadi update dari GitHub/Netlify langsung kepakai di buka berikutnya.

---

## Frame custom

Tombol **+ Frame Custom** di room (atau **🎨 Bikin / kelola frame custom** di lobby) membuka editor. Semua frame tersimpan **hanya di browser kamu** (IndexedDB), bukan di server.

0. **66 template siap pakai** — di paling atas editor ada galeri template dengan **7 kategori** (💗 Manis Pink · 🧸 Cute & Lucu · 💿 Y2K & Retro · 🌿 Alam & Segar · 🌙 Elegan Gelap · 🤍 Minimal & Polos · 🎉 Musiman & Hari Besar), kolom **cari** (mis. `bear`, `y2k`, `pink`, `natal`, `2 pose`), dan tombol **🎲 Acak** buat milih template random. Klik satu kartu → latar, jumlah & gaya kotak, stiker/teks, caption, tanggal, dan sudut kotak langsung terpasang; tinggal edit dan simpan (boleh diganti gambar upload juga). Galeri yang sama juga bisa dibuka langsung dari room lewat tombol **✨ Template** di panel Pilih Frame — klik template langsung jadi frame aktif (tersimpan otomatis sebagai frame custom `tpl-…` dan, di mode room, terkirim ke pasangan).
1. **Latar frame** — pilih salah satu:
   - **Upload gambar** PNG/JPG/WebP, maksimal 5 MB, disarankan rasio 2:5 (mis. 1080×2700). Gambar otomatis dipotong cover ke 1080×2700 dan dikompres ke WebP (fallback PNG kalau browser nggak bisa bikin WebP) biar ringan dikirim. Tombol **Pakai latar bawaan** buat balik ke latar bawaan.
   - **Latar bawaan tanpa upload** — 16 palet gradasi (Pink Manis, Peach, Lavender, Mint, Biru Langit, Kuning Mentega, Krem Klasik, Malam Elegan, Sakura, Mawar, Permen, Cokelat, Laut, Hutan, Anggur, Neon Malam) × 11 pola (polos, polkadot, garis miring, gingham, garis kotak, bintang, hati, confetti, papan catur, gelembung, ombak). Cocok kalau mau bikin frame simpel tanpa desain di Canva.
2. Atur kotak fotonya — default-nya 8 kotak: `A1–A4` = kolom kiri untuk pembuat room, `B1–B4` = kolom kanan untuk pasangan.
   - **Grid & bantuan sejajar** (toolbar di bawah kanvas): tombol **Grid: ON/OFF** (atau tekan `G`), ukuran grid 25/50/100 px, **Magnet** (snap), dan **Tengah** (garis tengah kanvas). Garis bantu tengah & grid digambar langsung di kanvas; saat kotak didekatkan ke tengah, garis grid, tepi/tengah kotak lain, atau kolom A/B, kotak otomatis "nempel" dan muncul garis panduan pink. Tahan **Alt** saat menggeser biar bebas tanpa magnet.
   - **Resize**: tarik sudut kanan-bawah kotak terpilih. Tahan **Shift** = kunci rasio 3:4, tahan **Alt** = resize dari tengah.
   - **🧹 Rapikan otomatis** — semua kotak dirapikan sekaligus: lebar & tinggi seragam, kolom A/B sejajar simetris kiri-kanan, jarak antar baris sama, dan duduk pas di tengah secara vertikal.
   - **Posisi presisi (px 1080×2700)**: isi langsung angka **X, Y, Lebar, Tinggi** kotak terpilih; tombol **↔ Tengah kanan-kiri**, **↕ Tengah atas-bawah**, dan **⇄ Samakan pasangan (A↔B)** buat menyamakan ukuran & posisi vertikal dengan kotak pasangannya di sisi seberang. Nilai ikut ter-update live saat kotak digeser/di-resize.
   - **Layout cepat**: pilih 1–8 pose, kotak langsung ditata rapi (N baris × 2 kolom) dan tetap bisa digeser/diatur sesuka hati.
   - **Tarik kotaknya** buat mindahin posisi; **tarik sudut kanan-bawah kotak yang dipilih** buat resize.
   - **Klik kotak** buat memilih, lalu tekan **Delete/Backspace** di keyboard atau tombol **Hapus kotak terpilih** buat membuangnya. Jumlah pose ikut menyesuaikan: mis. buang `A3, A4, B3, B4` → frame jadi 4 kotak = **2 pose**, jadi sesi cuma motret 2 pose. Minimal harus tersisa 1 kotak.
   - **＋ Tambah kotak** buat nambah pose baru (otomatis ditaruh di sisi yang dipilih atau sisi yang kotaknya lebih sedikit), **⧉ Duplikat** buat menyalin kotak terpilih. Maksimal 8 pose per sisi (16 kotak). Nomor pose tiap sisi selalu dirapikan otomatis (`A1, A2, ...` / `B1, B2, ...`).
   - **Gaya kotak terpilih**: bentuk (sudut membulat / kotak tegas / lingkaran-oval / hati), penyesuaian foto (cover / contain), **posisi crop** (atas / tengah / bawah), filter foto, warna & tebal bingkai, bayangan, plus slider **sudut membulat** buat semua kotak.
   - **Stempel tanggal & caption**: atur font, ukuran, dan warna tanggal; isi **Caption di bawah strip** (opsional, mis. `Rani & Bima · 2 tahun 💕`) dengan font/warna/ukuran sendiri. Pratinjau caption + tanggal ikut tampil di kanvas.
   - Info di bawah kanvas nunjukin jumlah kotak, jumlah pose, jumlah hiasan, dan yang lagi dipilih (mis. `4 kotak foto · 2 pose (A: 2 · B: 2) · 2 hiasan · dipilih A2`).
   - **Ctrl+Z / Ctrl+Shift+Z** (atau tombol **Undo / Redo**) buat batalin / ngulang perubahan. **Ctrl+D** duplikat, **panah keyboard** geser tipis (Shift = lebih jauh), **G** grid on/off, **Esc** tutup editor.
   - Tombol **Reset posisi slot** balik ke layout 8 kotak bawaan; **Frame baru** mulai kanvas kosong.
   - Bingung naruh kotak di mana? Klik **Unduh template PNG (1080×2700)** — gambar panduan yang ikut jumlah & posisi kotak yang lagi diedit; desain di Canva/Figma di atasnya, ekspor PNG, lalu upload lagi ke sini.
3. **Stiker & teks** — klik emoji di palet stiker (❤️ 💕 ✨ 🌸 🍓 🎀 🧸 dll.) atau **＋ Tambah teks** buat nambah tulisan (mis. nama & tanggal anniversary). Klik stiker/teks di kanvas buat memilih, tarik buat mindahin (ikut magnet ke tengah/grid), tarik **pegangan bundar di atasnya** buat memutar (tahan Shift = kelipatan 15°), atau atur ukuran/putar/warna/font dari panel. **Hapus hiasan** / **Delete** buat membuangnya.
4. Isi **Nama frame** → **Simpan & Pakai**. Frame langsung aktif dan (kalau sedang di room online dan pasangan sudah masuk) otomatis dikirim ke pasangan sebagai badge *"dari pasangan"* — termasuk latar, bentuk kotak, stiker/teks, caption, dan gaya tanggalnya.
5. Di daftar **Frame tersimpan**: **Edit** (atau klik nama frame) buat memuat ulang ke editor, **Duplikat** buat bikin salinan, **Ekspor** (`.pbframe`), **Hapus**. Kalau editor dibuka dari dalam room, ada juga tombol **Pakai** buat langsung memakainya (dan mengirimnya ke pasangan). Kalau dibuka dari lobby, frame yang baru disimpan otomatis jadi pilihan saat kamu masuk room.
6. **Impor `.pbframe`** buat mindahin frame ke perangkat lain atau kiriman manual dari pasangan. Frame hasil impor otomatis tersimpan di browser kamu.

Cara pengiriman ke pasangan: gambar dikirim lewat room dalam potongan kecil (chunk) yang dikonfirmasi satu per satu, jadi nggak nabrak batas ukuran pesan Supabase. Frame yang cuma pakai latar bawaan (tanpa gambar upload) tetap terkirim sebagai satu paket data kecil berisi kotak, palet/pola, stiker/teks, caption, dan gaya tanggal. Kalau pengiriman gagal setelah 2 percobaan, muncul saran buat ekspor `.pbframe` dan kirim manual. Frame yang kamu terima saat sesi berjalan cuma ada di memori (hilang kalau halaman ditutup) — minta pasangan kirim `.pbframe`-nya atau pilih lagi frame-nya kalau mau disimpan permanen.

---

## Struktur folder

```
photobooth/
├── index.html                  # semua tampilan: lobby, room, modal editor
├── manifest.webmanifest        # manifest PWA (install ke home screen)
├── sw.js                       # service worker: shell offline + network-first
├── favicon.svg
├── icons/                      # ikon PWA 192 & 512 (any + maskable)
├── css/
│   └── style.css               # tema, komponen, responsif, modal, animasi
├── js/
│   ├── config.js               # ← isi SUPABASE_URL & SUPABASE_ANON_KEY di sini
│   ├── util.js                 # helper: kode room, canvas, blob, toast, suara
│   ├── frames.js               # 4 frame bawaan, 66 template (7 kategori), 16 palet/11 pola, ide pose
│   ├── frame-store.js          # simpan/muat frame custom + galeri strip di IndexedDB
│   ├── strip.js                # penyusun strip 1080×2700 (frame + foto + caption + tanggal + overlay kamera)
│   ├── camera.js               # akses kamera, mirror, kompresi JPEG
│   ├── room.js                 # transport room: Supabase Realtime / BroadcastChannel
│   ├── template-gallery.js     # galeri template bersama (editor + room): cari, kategori, acak, thumbnail cache
│   ├── frame-editor.js         # editor frame custom (grid+magnet, kotak, hiasan, caption, ekspor/impor)
│   └── main.js                 # alur utama: lobby → room → sesi pose (ide, burst, retake) → bagikan/unduh
├── vendor/
│   └── supabase.js             # supabase-js (disimpan lokal biar nggak tergantung CDN)
├── .github/workflows/keepalive.yml  # ping Supabase tiap 3 hari (opsional)
└── README.md
```

Font diambil dari Google Fonts (`Bungee`, `Pacifico`, `Playfair Display`, `Quicksand`, `Space Mono`); kalau internet lambat/keblok, tampilan tetap jalan dengan font cadangan sistem.

---

## Batasan & hal yang perlu diketahui

- **Foto sesi nggak pernah di-upload ke server.** Supabase cuma meneruskan pesan (broadcast) dan status hadir (presence). Galeri strip (maks. 12) & frame custom cuma hidup di IndexedDB perangkatmu. Kalau satu sisi keluar sebelum sempat mengunduh strip sesi, foto di sisi itu hilang dari sesi — tapi salinan strip yang sudah jadi (kalau sempat selesai) tetap ada di galeri perangkat masing-masing.
- **Batas paket gratis Supabase:** payload broadcast maks **256 KB** per pesan, 100 pesan/detik, 200 koneksi bersamaan. Aplikasi ini menyesuaikan: tiap foto dikompres di bawah ±195.000 karakter (sekitar 146 KB), frame custom dikirim dalam potongan 120.000 karakter. Untuk pemakaian berdua, kuotanya sangat longgar.
- **Proyek gratis Supabase di-pause setelah 7 hari tanpa aktivitas.** Pesan error di aplikasi sudah mengarahkan ke tombol *Resume project*.
- **Kamera butuh HTTPS atau localhost.** Di browser dalam aplikasi (Instagram, TikTok, Line, dll.) kamera & unduhan sering diblokir; aplikasi mendeteksi ini dan menyarankan buka di Chrome/Safari.
- **Unduhan di iPhone/iPad:** Safari iOS menyimpan file ke app **Files**; cek di sana kalau unduhan nggak langsung muncul di Galeri. Tombol **📤 Bagikan / Simpan** pakai menu share bawaan HP (ada opsi *Save Image* / simpan ke Galeri di banyak perangkat).
- **PWA/offline:** service worker cuma menyimpan shell aplikasi (HTML/CSS/JS/ikon/font) di perangkat kamu; foto & frame tetap nggak pernah di-upload ke server. Fitur online (room, sinkron pasangan, Supabase) tetap butuh internet.
- **Batas foto burst:** mode 3 foto ngambil 3 jepretan berjarak ±0,4 detik lalu nunggu kamu milih (otomatis pilih foto terakhir setelah 12 detik kalau nggak milih).
- **Mode lokal cuma untuk 2 tab di browser yang sama** — beda perangkat butuh Supabase.
- **Nama panggilan & frame custom** disimpan di `localStorage`/`IndexedDB` perangkat kamu sendiri.
- **Desain frame bawaan orisinal.** Jangan upload gambar milik orang lain/karakter berhak cipta ke frame custom kalau mau dibagikan publik.

---

## Troubleshooting

| Gejala | Penyebab & solusi |
| --- | --- |
| "Kamera nggak ketemu di perangkat ini" / "Izin kamera ditolak" | Browser belum diizinkan pakai kamera. Klik ikon kunci/kamera di address bar → izinkan kamera → muat ulang atau ketuk area kamera buat coba lagi. Pastikan alamatnya `https://` atau `localhost`/`127.0.0.1`. |
| Kamera kebuka tapi hitam / nggak ada gambar | Coba **Ganti Kamera**; tutup aplikasi lain yang lagi pakai kamera; di laptop cek apakah kamera ditutup fisik (webcam shutter). |
| "Room nggak ketemu" padahal kode benar | Pastikan pembuat room masih membuka room-nya (jangan refresh/keluar) dan kodenya 8 karakter (`XXXX-XXXX`). Di mode online, beri jeda sebentar lalu coba **Gabung** lagi. |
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

- `SUPABASE_ANON_KEY` (atau publishable key) **memang dirancang publik** dan aman berada di `js/config.js` repo publik. Kunci ini cuma bisa melakukan hal-hal yang diizinkan aturan RLS.
- **Jangan pernah** menempel `service_role` / secret key di file mana pun di repo ini, di secret GitHub Actions, atau di chat.
- Fitur inti tidak memakai tabel/storage Supabase sama sekali; tidak ada data foto/nama yang tersimpan di database.
- Kode room bersifat acak (8 karakter dari alfabet 32 huruf/angka tanpa karakter mirip seperti `I`, `O`, `0`, `1`), jadi sulit ditebak orang lain. Room tetap bersifat publik untuk siapa pun yang tahu kodenya — jangan bagikan kode ke orang yang bukan pasanganmu.

Selamat foto-fotoan berdua! 📸💕
