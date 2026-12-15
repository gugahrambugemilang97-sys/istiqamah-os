# Istiqamah OS: Prayer-Anchored Life & Productivity OS

PWA local-first untuk profesional Muslim: jadwal shalat dihitung di perangkat, ibadah dicatat dengan 1 ketukan, dan tugas kerja dijadwalkan di antara waktu shalat.

## Menjalankan

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # unit test (Vitest)
npm run lint       # type-check
npm run build && npm start
```

Butuh Node.js 20+. Service worker hanya aktif di mode produksi (`npm run build && npm start`).

## Fase 1: yang sudah jadi

| Area | Isi | Lokasi |
|---|---|---|
| Jadwal shalat | adhan-js, metode Kemenag RI (20°/18°), MWL, Umm al-Qura, ISNA; madzhab Ashar Syafi'i/Hanafi; ihtiyath per waktu; imsak, dhuha, tengah malam, sepertiga malam; kiblat | `src/lib/fikih/prayer-times.ts` |
| Hijriah | Umm al-Qura via `Intl` (tanpa dependensi) + koreksi −2..+2 hari | `src/lib/fikih/hijri.ts` |
| Kalender puasa | Senin-Kamis, Ayyamul Bidh, Arafah, Tasu'a/Asyura, hari haram (Ied, Tasyrik) | `src/lib/fikih/fasting.ts` |
| Indeks Istiqamah | Rolling 30 hari, tanpa reset streak; UDZUR_EXEMPT & sunnah saat safar keluar dari pembagi | `src/lib/fikih/istiqamah-index.ts` |
| Mesin konteks | Mode Udzur / Safar / Normal, momentum (Sedekah Subuh, Dhuha, Al-Kahfi & shalawat Kamis malam–Jumat Maghrib, tahajud, niat puasa esok), auto dark Maghrib→Subuh | `src/lib/fikih/context-engine.ts` |
| Safar | Haversine, ambang default 85 km, deteksi GPS di perangkat | `src/lib/fikih/safar.ts` |
| Log 1 ketukan | Status default otomatis (≤30 menit = Awal Waktu, selebihnya Munfarid; safar = Jamak/Qashar); long-press = panel detail status + khusyuk 1–5 | `src/lib/fikih/ibadah-status.ts`, `src/app/page.tsx` |
| Task board | 6 blok berjangkar shalat, offset & durasi, penyusunan berurutan, peringatan bila menabrak waktu shalat | `src/lib/productivity/anchor-blocks.ts`, `src/app/tasks` |
| Local-first | Dexie mencerminkan skema SQL (12 tabel), outbox atomik dengan `idempotency_key` + `sync_version`, flush FIFO dengan exponential backoff | `src/lib/db`, `src/lib/sync/outbox.ts` |
| E2EE | Master key AES-256-GCM dibungkus KEK dari PBKDF2-SHA256 600k iterasi (AES-KW); AAD mengikat ciphertext ke record; kunci hanya di memori | `src/lib/crypto/e2ee.ts` |
| Privasi lokasi | Koordinat disimpan sebagai field `local_*` dan dibuang dari payload sync | `src/lib/db/repo.ts` |
| PWA | Manifest, service worker (app shell offline), mode ramah lansia | `public/` |

## Fase 2: yang sudah jadi

| Area | Isi | Lokasi |
|---|---|---|
| Kalibrasi Kemenag | Pembulatan ke atas, ihtiyath Dzuhur 3 menit, Dhuha = matahari 4,5° + 2 menit. Diuji terhadap tabel resmi Bimas Islam Jakarta Desember 2026: selisih maks. 1 menit | `src/lib/fikih/prayer-times.ts`, `tests/kemenag-calibration.test.ts` |
| Tasbih digital | Ketuk layar / spasi / Enter, haptic, preset dzikir, urutan setelah shalat 33·33·34, istighfar 100× otomatis tercatat | `src/lib/ibadah/tasbih.ts`, `src/app/amal/tasbih` |
| Tahfidz SRS | SM-2 (kolom skema `ease_factor`, `interval_days`, `repetitions`), level BARU/RAGU/MUTQIN, 114 surah, peringatan mutasyabihat (kurasi awal 14 kelompok) | `src/lib/quran`, `src/app/amal/tahfidz` |
| Jurnal | Tadabbur ayat, catatan kajian, muhasabah malam dengan prompt; isi terenkripsi E2EE (AAD per record); 1-click "Jadikan habit" | `src/lib/db/repo-fase2.ts`, `src/app/amal/jurnal` |
| Zakat mal | Nisab 85 g emas, gabungan harta, perniagaan dikurangi utang, zakat penghasilan bulanan, hitung mundur haul 354 hari, nominal terenkripsi | `src/lib/zakat/calc.ts`, `src/app/amal/zakat` |
| Kelola target | Aktif/nonaktif amalan sunnah sebagai target indeks, tambah habit sendiri | `src/app/amal` |

## Fase 3: cloud & sosial

| Area | Isi | Lokasi |
|---|---|---|
| Skema cloud | PostgreSQL 16 + Row-Level Security; query pengguna berjalan sebagai peran `app_user` dengan `app.user_id`. Migrasi idempoten dipasang otomatis saat request pertama | `db/migrations/001_cloud.sql`, `src/server/migrate.ts` |
| Akun | Daftar/masuk (scrypt), sesi cookie httpOnly (token disimpan sebagai SHA-256), perlindungan CSRF (JSON + cek Origin) | `src/server/services/auth.ts`, `src/app/api/auth` |
| Sinkronisasi zero-knowledge | Setiap record dienkripsi utuh (AES-256-GCM, AAD `sync:tabel:id`) sebelum dikirim. Server hanya menyimpan amplop. Push idempoten, konflik versi → versi server menang, pull delta berbasis cursor | `src/lib/sync/cloud.ts`, `src/server/services/sync.ts` |
| Multi-perangkat | Vault (master key terbungkus passphrase) disimpan di akun; perangkat baru mengunduh lalu membuka dengan passphrase. Lokasi tidak pernah ikut tersinkron | `reconcileVault()` |
| Halaqah | Lingkaran privat maks. 7, kode undangan, rasio anonim ("2 dari 3 anggota telah Subuh") lewat fungsi agregat; anggota tidak bisa melihat daftar anggota lain maupun sinyal individu; ringkasan disembunyikan bila < 3 anggota berbagi | `src/server/services/halaqah.ts`, `src/app/amal/halaqah` |
| Doa Wall | Anonim secara default, kedaluwarsa 7 hari, aamiin sekali per orang | idem |

Konfigurasi: set `DATABASE_URL` (mis. dari integrasi Neon di Vercel). Tanpa itu, API cloud mengembalikan 503 dan aplikasi tetap berjalan lokal.

**Catatan desain.** Tabel domain (ibadah_logs, tasks, dst.) tidak disimpan relasional di server, melainkan sebagai amplop terenkripsi di `sync_records`. Ini menyimpang dari skema acuan demi zero-knowledge: server memang tidak bisa membaca data ibadah. Kata sandi akun dan passphrase privasi terpisah; lupa passphrase berarti data terenkripsi tidak bisa dipulihkan.

## Asumsi fikih (bukan fatwa)

Aplikasi ini alat bantu. Semua nilai di bawah dapat dikalibrasi, dan sebaiknya diverifikasi dengan ahli/otoritas setempat.

- **Kemenag RI**: Subuh −20°, Isya −18°, ihtiyath 2 menit (Dzuhur 3 menit), pembulatan ke atas. Cocok ±1 menit dengan tabel resmi Jakarta; kota lain belum diverifikasi.
- **Safar**: ambang 85 km dari lokasi rumah (dapat diubah).
- **Awal waktu**: 30 menit pertama sejak masuk waktu (definisi produk, bukan batas syar'i).
- **Bobot status**: Qadha dihitung 50%, Jamak/Qashar 100% (rukhsah), Missed 0%.
- **Dhuha** dimulai saat matahari setinggi 4,5° + 2 menit. **Batas Isya** untuk penjadwalan memakai tengah malam syar'i.
- **Hijriah** memakai Umm al-Qura; gunakan koreksi offset untuk menyesuaikan hasil rukyat/sidang isbat.
- **Udzur**: saat haid/nifas, Al-Kahfi disarankan lewat murattal, tanpa menyentuh mushaf.
- **Haul zakat** (Fase 2): 354 hari Hijriah.

## Sinkronisasi

`POST /api/sync/push` sudah punya kontrak final tetapi masih **stub** (tidak menyimpan apa pun). Karena itu pengiriman outbox dimatikan secara default dan baru aktif bila `NEXT_PUBLIC_SYNC_ENABLED=1`. Tanpa flag ini, semua perubahan tetap aman di antrean IndexedDB sampai backend Fase 3 siap.

## Rencana fase berikutnya

**Sisa Fase 2 (berikutnya)**
- Heatmap penuh & analisis waktu terlemah, pengaturan bobot habit
- Shalat sunnah rawatib lengkap, teks dzikir pagi/petang, pelacak puasa qadha
- Target khatam adaptif (per hari / per waktu shalat)
- FSRS penuh & dataset mutasyabihat lengkap
- Pelacak pemulihan kebiasaan buruk + amal pengganti
- Argon2id via WASM (`kdf` v2), i18n (EN, Arab RTL)

**Sisa Fase 3 (berikutnya)**
- Mode Keluarga (sub-profil anak, poin kebaikan); tabel lokal sudah ada dan otomatis ikut sinkron terenkripsi
- Paket Gratis / Pro / Pro + Wakaf (tabel `subscriptions` sudah ada; butuh payment gateway)
- Sinkronisasi Google/Apple Calendar untuk task board
- Rate limiting login, reset kata sandi lewat email, opsi "ingat kunci di perangkat ini"
- Redis untuk counter Halaqah bila skala membutuhkan (saat ini agregat Postgres)
