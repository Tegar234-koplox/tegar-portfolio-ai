# Keputusan keamanan yang memerlukan persetujuan

Tanggal: 8 Desember 2026. Status: implementasi lokal untuk bagian 1 disetujui pengguna; belum diterapkan ke database atau produksi. Bagian 2 dan major upgrade bagian 3 tetap proposal.

## 1. Tutup akses insert langsung ke tabel ingestion Supabase

Bukti sumber: `supabase/schema.sql` memberi role `anon` dan `authenticated` kebijakan `INSERT WITH CHECK (true)` pada `contacts`, `chat_logs`, dan `page_views`. URL dan anon key memang publik. Penyerang dapat mengirim langsung ke PostgREST dan melewati validasi, honeypot, metadata tepercaya, dan rate limit Next.js. RLS untuk private SELECT dan admin CRUD tetap terpisah; temuan ini bukan bukti kebocoran pembacaan.

Usulan konkret:

1. Tambahkan kredensial server khusus ingestion dengan hak INSERT hanya pada tiga tabel, atau gunakan secret/service role Supabase dalam modul server khusus yang tidak diekspor ke browser. Pilihan kredensial berhak terbatas lebih baik jika infrastruktur mendukungnya.
2. Pindahkan hanya tiga operasi insert API ke klien server tersebut; public portfolio tetap memakai anon key dan admin tetap memakai token pengguna.
3. Migrasi SQL mencabut INSERT dari anon/authenticated pada tiga tabel serta menghapus ketiga policy publik. Pertahankan policy pembacaan admin. Tambahkan CHECK panjang/format untuk kolom ingestion sebagai pertahanan tambahan.
4. Urutan rilis: konfigurasi secret server, rilis perubahan API dan verifikasi, kemudian terapkan migrasi dengan transaksi; uji bahwa API sah berhasil dan direct REST anonim mendapat penolakan. Jangan mencabut policy sebelum API pengganti siap.
5. Tidak ada penghapusan data. Rotasi key hanya jika ada bukti kebocoran. Secret tidak boleh memakai prefix NEXT_PUBLIC_ dan tidak boleh ditempel di chat.

Dampak: perubahan batas otoritas API/database dan konfigurasi secret produksi. Pengguna menyetujui implementasi lokal. Modul `src/lib/supabase/ingestion.ts`, perubahan tiga API, schema baru dan `supabase/migrations/20261208_lock_ingestion.sql` disiapkan. Implementasi awal memakai service role yang dipagari `server-only` dan hanya digunakan untuk insert; kredensial database dengan hak lebih sempit tetap peningkatan berikutnya. Migrasi, konfigurasi secret produksi dan deployment belum diizinkan/dijalankan.

## 2. Pembatasan terdistribusi dan perlindungan infrastruktur

Limiter dalam memori tidak konsisten antar instance/restart. Usulkan Redis/Upstash dengan operasi atomik dan TTL, batas per-IP/per-endpoint, batas global biaya AI, serta WAF/CDN dan batas concurrency pada platform hosting. Tentukan anggaran dan kebijakan saat store tidak tersedia sebelum implementasi. Pembatasan aplikasi tidak menahan DDoS volumetrik.

## 3. Major dependency upgrade

`zod` 3 dan `openai` 4 tidak akan dinaikkan major tanpa persetujuan. Mitigasi sementara untuk jalur tak tepercaya: batas body sebelum JSON/Zod, batas jumlah/panjang history, batas output dan timeout upstream. Advisory dependency tetap dicatat terbuka sampai pembaruan yang kompatibel disetujui dan diuji.

## 4. Override dependency transitif image/CSS

Setelah Next.js 15.5.29 terpasang, lockfile masih memilih Sharp 0.34.5 dan PostCSS versi lama; scanner tetap melaporkan advisory keduanya. Next.js mengunci versi/rentang transitif sehingga pembaruan patch framework saja belum menutup seluruh hasil SCA.

Pengguna menyetujui override dan pengujian lokal: gunakan npm overrides untuk Sharp >=0.35.5 dalam seri 0.35, PostCSS 8.5.34 dan patch brace-expansion seri 1.x ke 1.1.21, pertahankan Next.js 15, Zod 3 dan OpenAI 4. Sharp memerlukan Node >=20.9; host memiliki Node 24.16.0. Gerbang verifikasi: install scripts nonaktif, production build, optimasi PNG asli lokal melalui /_next/image, seluruh security test dan audit dependency ulang. Tidak ada perubahan produksi/deployment otomatis.
