# Security audit — Tegar Portfolio AI

Tanggal: 8 Desember 2026 (Asia/Bangkok). Target: repositori `tegar-portfolio-ai`, baseline Git `99291d934a117de96924808c523ace5e41ec80a3`. Laporan ini merekam hasil fase audit dan perbaikan sebelum operasi Git. Deployment dan migrasi produksi belum dijalankan. Aset yang sudah ada di `public/projects/kos-management-system/` berada di luar commit audit.

## Ringkasan keputusan

Baseline menghasilkan **7 temuan kontrol/komponen: P0 0, P1 3, P2 3, P3 1, P4 0**. Jumlah ini berbeda dari hitungan advisory npm, yang menghitung paket terdampak dan propagasi dependency, bukan tujuh jalur eksploitasi aplikasi yang terpisah.

**P1 yang paling penting terbukti pada Supabase asli:** kredensial publik dapat melakukan insert langsung ke `contacts`, `chat_logs`, dan `page_views` dengan HTTP 201, melewati validasi, proteksi spam, dan rate limit Next.js. Kode server dan migrasi lokal sudah disiapkan atas persetujuan pengguna. Temuan ini **belum tertutup pada database yang berjalan** sampai migrasi diterapkan dan pengujian direct insert ditolak.

Status akhir pengujian dan dependency dicatat pada bagian hasil verifikasi di bawah. Audit ini bukan sertifikasi ASVS dan bukan bukti bahwa aplikasi sepenuhnya aman.

## Cakupan, arsitektur, dan metodologi

- Next.js App Router/React/TypeScript; halaman publik, `/ai-chat`, `/admin/login`, dan `/admin`.
- Tiga entry point POST: `/api/chat`, `/api/contact`, `/api/analytics/track`.
- Supabase PostgreSQL/PostgREST/RLS, Auth, Storage; admin CRUD memakai bearer token browser. Password/session dikelola Supabase, bukan disimpan/dihash oleh aplikasi.
- OpenAI Responses API untuk percakapan/analisis; pricing engine lokal menentukan nominal. Tidak ada tools eksekusi kode atau fetch URL yang diberikan kepada model.
- Resend untuk notifikasi email; konfigurasi Next.js, environment, dependency langsung/transitif, lockfile, riwayat Git yang terjangkau, dan bundle browser.
- Manual source-to-sink/SAST terarah, SCA `npm audit`, redacted secret scanning, unit/negative/boundary regression tests, dan pengujian HTTP lokal dengan layanan Supabase/OpenAI/Resend asli. Tidak ada layanan tiruan dalam pengujian integrasi. Stream/input sintetik unit test digunakan untuk batas ukuran dan timeout.
- Tidak ada destructive exploit, traffic flood, eksekusi RCE, penghapusan data, atau pembuatan akun pengguna. Audit dilakukan satu reviewer tanpa reviewer independen/subagent.

Acuan: [OWASP Top 10](https://owasp.org/www-project-top-ten/), [ASVS 5.0.0](https://asvs.owasp.org/), [API Security Top 10 2023](https://api-security.owasp.org/editions/2023/en/0x00-header/), dan prinsip secure development. Mapping fokus: input validation, access control, authentication, browser defenses, resource limits, secrets, configuration dan third-party integration. Seluruh persyaratan ASVS tidak diuji satu per satu.

## Temuan dan perubahan

Nomor baris baseline merujuk revisi Git di atas. Nomor baris perbaikan merujuk working tree akhir; gunakan simbol yang disebut untuk navigasi jika file berubah lagi.

### SEC-01 — P1: insert Supabase publik melewati kontrol aplikasi

- Baseline: `supabase/schema.sql:165–193`, policy `Anyone can insert ...` memakai `TO anon, authenticated WITH CHECK (true)` pada tiga tabel ingestion. Klien server sebelumnya juga memakai anon key (`src/lib/supabase/server.ts`).
- Aliran serangan: URL/anon key yang memang publik → POST langsung PostgREST → insert tabel tanpa melewati schema, honeypot, timestamp, rate limit, atau metadata server.
- Dampak: spam/data poisoning, pemalsuan log dan traffic, konsumsi kapasitas database/biaya. Tidak ada bukti pembacaan pesan privat melalui jalur ini.
- Bukti asli: ketiga direct insert mendapat HTTP **201**. Penanda audit: `security-audit-718914ec-46b6-4002-857a-2e742485834d`. Empat private SELECT (`contacts`, `chat_logs`, `page_views`, `app_admins`) masing-masing HTTP 200 dengan nol baris pada uji anonim.
- Perbaikan lokal: `src/lib/supabase/ingestion.ts:6` menggunakan key khusus server, dipagari `server-only`, tanpa session persistence. Hanya tiga API ingestion menggunakannya. Key publik tidak dijadikan fallback. Contact/analytics memberi 503 bila key server tidak tersedia; chat masih dapat menjawab tanpa log.
- `supabase/schema.sql:167`, `:177`, `:187` mencabut INSERT publik untuk instalasi baru. `supabase/migrations/20261208_lock_ingestion.sql:8` mencabut INSERT dan menghapus policy lama pada database existing, sambil mempertahankan private admin SELECT. CHECK batas kolom ditambahkan pada baris 14, 25 dan 36; `NOT VALID` melindungi penulisan baru tanpa menolak migrasi karena baris lama.
- Status: **terkonfirmasi pada layanan asli; implementasi lokal tersedia; migrasi produksi belum diterapkan/terverifikasi**.
- Verifikasi penutupan: API sah harus menyimpan record nyata, sedangkan insert langsung role anon maupun authenticated non-admin harus ditolak sesudah migrasi. Jangan menandai selesai hanya berdasarkan perubahan SQL di repositori.
- Residual: service/secret key melewati RLS dan berhak luas. Pemisahan key per komponen serta kredensial database khusus INSERT dengan hak sempit tetap peningkatan berikutnya. Urutan rilis ada di `docs/SECURITY_DECISIONS.md`.

### SEC-02 — P1: body dan kerja AI tidak memiliki anggaran resource lengkap

- Baseline: `src/app/api/chat/route.ts:143`, `:159`, `:599`, `:632`; contact `:20`, analytics `:22`. `request.json()` membaca body penuh; hanya pesan user terakhir dibatasi. History lain dapat masuk ke OpenAI tanpa batas karakter agregat. Output model, deadline dan retry belum diatur eksplisit.
- Dampak: penggunaan memori/CPU, tagihan AI dan okupansi request yang berlebihan melalui endpoint anonim. Tidak dilakukan PoC yang menghabiskan resource server.
- Bukti sebelum: body 70 KB dikonsumsi lalu mendapat 400 (bukan 413 ingress); JSON rusak/null pada chat/contact menghasilkan 500. Source trace membuktikan history lama diteruskan ke prompt tanpa batas panjang item/agregat.
- Perbaikan: `src/lib/security/request.ts:15` membaca byte stream aktual dengan cap, termasuk Content-Length palsu/tidak ada, UTF-8 invalid, MIME/encoding, origin, user-agent dan deadline 5 detik. Cap analytics 4.096 byte, contact 16.384 byte, chat 65.536 byte. Unknown fields dan tipe/role tidak sah ditolak server-side.
- `src/lib/pricing/schema.ts:47` membatasi 10 pesan, 2.000 karakter/pesan user, 8.000/pesan assistant dan 16.000 agregat. Representasi `message` dan `messages` yang saling bertentangan ditolak. `src/lib/chat/history.ts` membuang pesan lama secara utuh agar percakapan frontend sah tetap dapat dikirim.
- Dua panggilan OpenAI memakai `max_output_tokens: 2048` dan `store: false`; SDK 15 detik tanpa retry. Output assistant juga dibatasi agar dapat dipakai pada giliran berikut. Supabase/Resend dibatasi 8 detik. Chat dibatasi 4 request aktif serta 60 request global/menit per proses.
- Status: perubahan lokal diuji; hasil HTTP/layanan asli di bagian verifikasi. Batas tetap per proses, sehingga belum menjadi kontrol DDoS terdistribusi atau budget global lintas instance.

### SEC-03 — P2: identitas rate limit bisa dipilih melalui header

- Baseline: `src/lib/security/rate-limit.ts:33–40` langsung mempercayai `x-forwarded-for`/`x-real-ip` dari request.
- Bukti: dua header palsu memberi identitas berbeda pada test baseline; 14 request HTTP kecil dengan IP header berbeda tidak mendapat 429. Tidak ada AI/email/database effect dari payload invalid tersebut.
- Dampak: bypass pembatasan pada origin yang dapat diakses langsung/self-hosted dengan header tidak disanitasi. Vercel menimpa header pada edge-nya, sehingga konteks Vercel membatasi keterjangkauan temuan ini; bukan klaim bypass edge Vercel.
- Perbaikan: `getClientIp()` (`src/lib/security/rate-limit.ts:34`) hanya memakai header platform Vercel, atau header yang dikonfigurasi eksplisit untuk proxy tepercaya. Nilai harus satu IP valid; IPv6 dikanonisasi, zone ID ditolak. Host tanpa konfigurasi memakai bucket bersama konservatif. HTTP 429 menyertakan `Retry-After` dan respons API no-store.
- Residual: bila `TRUSTED_PROXY_IP_HEADER` diaktifkan, proxy wajib menimpa header dan memblokir akses origin langsung. Jangan mengaktifkannya hanya untuk membuat test lolos. [Perilaku header Vercel](https://vercel.com/docs/headers/request-headers).

### SEC-04 — P2: kapasitas Map limiter tidak ditegakkan

- Baseline: `src/lib/security/rate-limit.ts:20–28`, `:51`. Angka MAX_BUCKETS hanya memicu pembersihan expired; entry aktif tetap dapat bertambah melampaui 5.000.
- Dampak: pertumbuhan memori melalui banyak identitas; berkaitan dengan SEC-03 tetapi membutuhkan kontrol kapasitas tersendiri.
- Perbaikan: `src/lib/security/rate-limit.ts:52` menolak identitas baru saat penuh, menjaga counter identitas aktif, dan membersihkan entry expired. Counter request yang ditolak disaturasi agar tidak tumbuh tanpa batas.
- Bukti regresi: 5.001 key diuji di memori lokal; tepat 5.000 diizinkan, key tambahan ditolak, counter aktif tetap berfungsi. Tidak mengirim 5.001 request ke layanan jaringan.

### SEC-05 — P3: error database dan objek exception dapat membocorkan detail

- Baseline: `src/app/api/contact/route.ts:57` mengembalikan `error.message` Supabase ke pemanggil anonim. Chat/contact mencetak objek exception/provider secara utuh.
- Dampak: informasi struktur/operasi backend dan kemungkinan konten request masuk respons/log. Tidak ditemukan bukti key yang sudah bocor lewat jalur ini.
- Perbaikan: respons generik untuk kegagalan storage, JSON rusak menjadi 400, header/body berlebih menjadi 431/413, dan hanya event tetap tanpa token/payload/provider error yang dicatat (`src/lib/security/metadata.ts:10`). Respons error Resend tidak dibaca/dicetak. Kegagalan notifikasi setelah contact tersimpan tidak meminta pengunjung mengirim ulang.
- Verifikasi negatif asli: harness `scripts/security-backend-error.cjs` memakai gateway Supabase asli dengan kredensial sengaja tidak valid hanya pada child process lokal. Tidak mengubah `.env.local` atau kredensial proyek. Hasilnya dicatat di bawah.

### SEC-06 — P2: halaman admin tidak memiliki pembatas framing

- Baseline: `next.config.mjs:2` tidak mengatur CSP frame-ancestors atau X-Frame-Options. Session localStorage tetap tersedia ketika halaman same-origin diframing situs penyerang.
- Dampak: clickjacking terhadap admin yang sudah login dan berinteraksi. Tidak dilakukan eksploitasi tindakan admin nyata.
- Perbaikan: `next.config.mjs:11` menetapkan CSP `frame-ancestors 'none'`, X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy, HSTS produksi, no-store admin/API dan menghapus X-Powered-By. Sumber remote image dipersempit ke hostname proyek serta bucket `portfolio-assets`, menggantikan wildcard seluruh proyek Supabase.
- Residual: CSP memakai `unsafe-inline` untuk bootstrap Next.js/theme dan inline style; ini bukan CSP nonce yang ketat dan tidak menggantikan output encoding. `unsafe-eval` hanya development. TLS/HSTS di domain produksi belum diuji.

### SEC-07 — P1: runtime Next.js dan dependency berada pada rentang advisory

- Baseline: `package-lock.json` memasang Next.js 15.5.18/Sharp 0.34.5. `npm audit` menemukan 20 entri paket: 2 critical, 10 high, 8 moderate. Ini bukan 20 eksploitasi aplikasi terkonfirmasi.
- [Advisory Windows-host RCE](https://github.com/advisories/GHSA-p293-qw3h-jr36) berlaku sebelum 15.5.24; host kerja Windows relevan. [Advisory image optimizer/upstream](https://github.com/advisories/GHSA-2464-fhr4-w9xw) memerlukan Sharp yang sudah diperbaiki dan kondisi platform/input tertentu. Tidak menjalankan RCE atau gambar berbahaya.
- Patch Next.js/eslint-config-next ke 15.5.29 sudah dilakukan tanpa major upgrade. Audit ulang tetap menemukan Sharp/PostCSS lama, sehingga perbaikan ini tidak langsung dinyatakan tuntas. Pengguna menyetujui override lokal Sharp 0.35.5 dan PostCSS 8.5.34 beserta uji kompatibilitas.
- Major Zod/OpenAI tidak dijalankan tanpa persetujuan. [Advisory Zod](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) tetap harus dinilai; body sebelum parser serta jumlah/panjang array sekarang dibatasi. Mitigasi keterjangkauan tidak menghapus advisory paket.
- Versi akhir, hasil SCA, dan risiko sisa dicatat dalam hasil verifikasi.

## Kontrol yang diperiksa dan hipotesis yang ditolak

| Permukaan | Hasil dan batas bukti |
|---|---|
| SQL/NoSQL injection | Tidak ditemukan query SQL mentah yang menggabungkan input. Operasi memakai Supabase query builder dengan field eksplisit; ini bukan bukti bahwa seluruh implementasi backend provider sudah diaudit. |
| Stored/reflected/DOM XSS | React melakukan encoding; react-markdown tidak mengaktifkan raw HTML/plugin rehype-raw dan membatasi protokol URL. HTML email memakai escaping. Satu dangerouslySetInnerHTML hanya memasukkan skrip tema konstan, tanpa input request. Renderer nyata diuji dengan raw HTML dan javascript URL. |
| CSRF/CORS | Tidak ada auth cookie aplikasi untuk API ini; admin memakai bearer token Supabase. POST JSON, pemeriksaan Origin/Sec-Fetch-Site dan CORS tanpa wildcard menjaga penggunaan browser lintas situs. Origin bukan autentikasi bagi bot/non-browser. |
| Broken access/IDOR/escalation | RLS is_app_admin() menjaga private SELECT dan admin CRUD; app_admins tidak memberi write policy publik. Pengalihan client /admin tidak diperlakukan sebagai batas otorisasi. Uji admin/non-admin live tetap memerlukan sesi akun yang diotorisasi. |
| SSRF/open redirect | Endpoint OpenAI/Resend tetap, bukan URL dari pengguna; redirect login/logout konstan. Remote image dipersempit. Tidak ditemukan sink URL server yang menerima nilai anonim bebas pada source aplikasi. |
| RCE/command/path traversal | Tidak ditemukan eval, Function constructor, shell/child_process atau akses filesystem dari input pada source aplikasi. Script audit lokal bukan endpoint aplikasi. Dependency native tetap dianalisis terpisah. |
| Mass assignment/prototype pollution | Schema strict dan field insert/update eksplisit; tidak ditemukan deep merge objek anonim ke konfigurasi/prototype. |
| Upload | Policy Storage admin-only dan bucket 3 MB/MIME PNG/JPEG/WEBP tersedia pada schema. Validasi magic bytes/decode gambar belum dilakukan server-side di aplikasi; client MIME bukan bukti isi. Karena jalurnya admin-only, ini dicatat sebagai hardening/pengujian lanjutan, bukan exploit anonim terkonfirmasi. |
| Auth/session/brute force | Password dan refresh/access token dikelola Supabase. Token browser berada di localStorage sehingga XSS berdampak tinggi. Password policy, MFA, signup, CAPTCHA, refresh expiry dan rate limit provider tidak dapat disimpulkan dari repo. Tidak dilakukan credential stuffing. |
| Business logic/race | Harga dihitung lokal dengan enum/guard mahasiswa; AI tidak memiliki tools atau otoritas mutasi. Concurrency slot dilepas idempotent pada finally. Tidak ada transaksi finansial/order yang dapat diuji sebagai race pembayaran. |

## Hasil verifikasi

| Pemeriksaan | Sebelum | Hasil akhir |
|---|---|---|
| Security regression suite | 2 test baseline gagal: header spoofing dan Retry-After | **15/15 lulus**, tidak ada test gagal/dihapus/skipped |
| TypeScript | Baseline lulus | **Lulus** `npm run typecheck -- --incremental false` setelah build selesai |
| ESLint | Perintah awal masuk wizard karena belum ada config | Config Next ditambahkan; **lulus tanpa warning/error** |
| Production build | Belum merupakan bukti keamanan baseline | **Lulus** Next.js 15.5.29 setelah override dan koreksi Origin; 9 halaman/rute diproses |
| JSON rusak/null | Chat/contact 500 | Ketiga API memberi **400** |
| Body 70 KB | Diparse lalu 400 | Ketiga API memberi **413** sebelum schema/business processing |
| MIME/role/history/unknown field | Pemeriksaan tidak lengkap | MIME salah **415**, role system/history >10/unknown field **400** |
| Cross-site | Tidak ada pemeriksaan origin eksplisit | Origin asing **403**, termasuk X-Forwarded-Host palsu; browser sah berfungsi |
| Rotasi header IP | 14 request invalid tidak mendapat 429 | **429 + Retry-After**, meskipun header diputar |
| Batas limiter/concurrency | Map tanpa kapasitas efektif | Test 5.001 key, counter aktif, empat slot dan release idempotent **lulus** |
| Security headers produksi lokal | Tidak dikonfigurasi pada source | `/`, `/admin`, `/admin/login`, `/ai-chat`: **200, CSP aktif, DENY, tanpa X-Powered-By**; kedua halaman admin private/no-store |
| Native image optimization | Sharp rentan pada baseline | PNG asli `/avatar.png` → **200 image/webp, 346 byte**; hostname Supabase asing ditolak **400** sebelum fetch |
| Supabase private reads | Verifikasi live sempat terhalang DNS | Empat private SELECT anonim **200, 0 baris**, termasuk setelah audit rows tersedia |
| Supabase auth/storage negatif | Belum diuji | Token anonim `/auth/v1/user` **403**; satu login invalid **400**; upload PNG anonim HTTP **400** dengan provider status **403**, tidak diterima |
| OpenAI asli | Health check asli 16 input/5 output token berhasil | Percakapan ID/EN dan pricing **200, source=openai**; bukan fallback lokal |
| Guard harga mahasiswa | Tidak diubah | Hasil nyata **Rp400.000–Rp700.000**, tetap dalam plafon Rp1.200.000 |
| Contact/Resend asli | Kegagalan percobaan pertama dibahas di bawah | Contact **200**, tersimpan; event `contact_notification_accepted` membuktikan provider menerima notifikasi. Kedatangan inbox tidak diverifikasi |
| Persistensi, bukan hanya HTTP 200 | Sebagian write awal gagal 503 | **5 record** audit dibaca kembali dengan key server: 1 page_view, 1 contact, 3 chat_log; masing-masing HTTP **200, stored=true** |
| Error gateway asli | Raw error dapat dikembalikan | Key sengaja invalid dalam child process → **503** dengan pesan generik persis; tidak ada insert/email melalui percobaan negatif ini |
| Secret scanning | Belum ada hasil yang diasumsikan | **82 file teks, 908.618 byte riwayat Git terjangkau, 28 bundle browser**: 0 pattern/privileged JWT/configured private-value hit; 0 entri lockfile tanpa registry HTTPS/integrity |
| SCA akhir | 20 paket: 2 critical/10 high/8 moderate | **2 high, 0 critical, 0 moderate**; OpenAI dan Zod adalah propagasi satu advisory Zod yang masih terbuka |

Versi akhir yang relevan: **Next.js 15.5.29, eslint-config-next 15.5.29, Sharp 0.35.6, PostCSS 8.5.34, brace-expansion 1.1.21 (seri 1.x), Zod 3.25.76, OpenAI 4.104.0**. Override Sharp memakai rentang `^0.35.5` yang disetujui; versi patch 0.35.6 dipilih lockfile. Tidak ada major upgrade OpenAI/Zod/Next.js.

Ringkasan status: **SEC-02 sampai SEC-06 diverifikasi tertutup pada implementasi lokal**. **SEC-01 parsial** karena migrasi live belum dijalankan. **SEC-07 parsial**: advisory runtime Next/Sharp/PostCSS dan tooling yang kompatibel sudah ditutup, tetapi advisory Zod/OpenAI belum dihapus. Tidak ada kesimpulan bahwa seluruh hasil ini sudah berlaku pada deployment produksi.

`react-hook-form` masih dideklarasikan namun tidak ditemukan import-nya dalam `src`; dicatat sebagai dependency yang perlu dievaluasi, bukan kerentanan terkonfirmasi. Tidak dilakukan penghapusan fitur/dependency yang tidak diperlukan untuk menutup temuan.

`npm ls --depth=0` selesai dengan exit 0; paket optional `@img/sharp-wasm32` 0.35.6 yang tercantum di lockfile ditandai extraneous oleh npm pada host Windows, tetap demikian setelah `npm prune`. Paket tersebut berasal dari registry/integrity yang dicatat, bukan dependency source yang tidak dikenal. Optimizer platform Windows berhasil diuji; status ini tidak diperlakukan sebagai kerentanan aplikasi.

### Kegagalan dan koreksi selama verifikasi

- Hostname Supabase awalnya ENOTFOUND; setelah pengguna mengaktifkan/memperbarui konfigurasi, pengujian asli bisa berjalan. Key server diisi pengguna langsung di `.env.local`; nilainya tidak dicetak.
- Drive C: sempat 0 byte kosong; install gagal ENOSPC dan paket Next sempat tidak lengkap. Cache build yang dapat dibuat ulang dibersihkan, pengguna membebaskan ruang, kemudian dependency dipulihkan dan build benar-benar lulus. Kegagalan install tersebut bukan hasil audit bersih.
- Typecheck pernah bertabrakan dengan regenerasi `.next/types` oleh build (TS6053). Pemeriksaan dijalankan ulang secara berurutan setelah build dan lulus; file/test yang gagal tidak dihapus.
- Pengujian produksi menemukan Origin sah ditolak 403 karena URL internal Next memakai localhost. Perbaikan memakai Host asli, tetap menolak forwarded-host palsu, ditambah regresi, rebuild dan uji HTTP asli ulang. Ini tidak diatasi dengan mematikan pemeriksaan origin.
- Percobaan flow awal memberi 503 pada sebagian storage. Query terarah dan insert diagnostik asli memastikan key/schema berfungsi. Pengulangan proses lokal berhasil menyimpan seluruh lima record. Request HTTP mentah saat readback sempat berulang ECONNRESET; pembacaan melalui SDK Supabase resmi yang sama dengan aplikasi berhasil dan diulang untuk evidence. Tidak ada retry otomatis untuk mutasi yang bisa menggandakan pesan; retry harness dibatasi hanya pembacaan.
- Perintah `--flows` saat itu keluar gagal pada langkah readback transport, meskipun operasi pengulangan sudah 200. **`--verify-marker` kemudian lulus** pada kelima record yang sama tanpa insert/email tambahan. Hasil dibedakan secara eksplisit; tidak menganggap fallback/mock sebagai layanan asli.

Marker flow yang seluruh record-nya terverifikasi: **`security-audit-5b9ffd42-ba80-4afa-befa-c9a5dae3dbf3`**. Marker flow sebelumnya `security-audit-476790cb-6f95-42bf-8aa4-e3617c42657e` dan satu baris contact diagnostik dengan suffix `-diagnostic` juga berasal dari audit. Record dan browser analytics audit tidak dihapus karena tidak ada izin penghapusan data. Navigasi browser juga menambah kunjungan normal ke `/` dan `/ai-chat`.

### Bukti yang disimpan

Salinan bukti berikut disertakan di repositori agar dapat ditinjau bersama PR. Baseline yang sudah disegel disimpan terpisah dan tidak diubah:

- [Log 15 security tests](docs/security-evidence/security-tests.txt).
- [JSON npm audit akhir](docs/security-evidence/sca-final.json).
- [Bukti readback lima record asli](docs/security-evidence/real-persistence.txt).
- [Screenshot UI chat](docs/security-evidence/browser-chat.jpg). Screenshot memakai viewport bawaan panel browser yang sempit; accessibility tree juga mengonfirmasi jawaban lengkap: “React is a JavaScript library for building interactive user interfaces, especially for web applications.” `/admin` tanpa sesi teramati mengarah ke `/admin/login`.

Pemakaian token/allowance akhir dari plugin baseline tidak tersedia sebagai pengukuran final; tidak diasumsikan nol atau dikonversi menjadi biaya.

## Rekomendasi deployment dan risiko residual

1. Selesaikan konfigurasi key server dan verifikasi API asli; terapkan migrasi hanya setelah rilis kode ingestion dan persetujuan eksekusi database. Uji anon dan authenticated non-admin sesudahnya. Jangan mengekspos key server dalam NEXT_PUBLIC_, source atau log. [Penempatan key Supabase](https://supabase.com/docs/guides/getting-started/api-keys).
2. Gunakan rate limiter terdistribusi atomik dengan TTL, budget AI harian/global, concurrency pada platform, CDN/WAF dan proteksi DDoS penyedia. Batas aplikasi lokal tidak mampu menangani serangan volumetrik. Tentukan perilaku saat store limit tidak tersedia sebelum rilis.
3. Verifikasi TLS, redirect HTTPS, security headers aktual pada domain produksi, private cache behavior, trusted proxy/origin isolation, log retention/redaction dan alarm lonjakan biaya/error.
4. Audit dashboard Supabase: admin MFA, matikan signup publik bila tidak dibutuhkan, kebijakan password/session, auth rate limits/CAPTCHA, grants aktual, storage policies, retention contact/chat/page_views, backup dan pemulihan. Jangan menganggap schema Git sama dengan state produksi.
5. Tinjau major dependency upgrade secara terpisah; pertahankan install dengan lockfile (`npm ci`), audit di CI, review dependency/registry dan rahasia sebelum merge. Paket dev yang rentan memerlukan input build/tooling berbahaya; jangan menyamakan seluruh severity scanner dengan exploit publik.
6. Pertimbangkan CSP nonce, upload decode/re-encode di server dan admin audit trail. Perubahan arsitektur/infrastruktur tambahan memerlukan keputusan terpisah.

## Batas pengujian

Belum ada sertifikasi TLS/WAF/CDN produksi, pengujian volumetrik, exploit RCE/destruktif, pengujian akun admin/non-admin lengkap, validasi SQL migration pada PostgreSQL nyata setelah penerapan, uji magic bytes/decompression bomb upload, OCR/secret atau malware review seluruh aset biner PDF/gambar, atau bukti email tiba di inbox. Tidak ada klaim bebas kerentanan dari hasil scanner bersih.

Audit baseline Codex Security disimpan terpisah dan disegel sebelum perbaikan; konteksnya saat itu masih mencatat DNS Supabase gagal. Hasil live lanjutan dan status remediasi dalam dokumen ini menjadi pelengkap, bukan penulisan ulang baseline. Untuk Next.js gunakan lokasi lockfile/versi di atas: anchor package.json dalam baseline workbench tercatat sebelum perubahan dan tidak digunakan sebagai nomor baris final.
