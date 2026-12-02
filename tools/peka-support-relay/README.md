# Perantara Tiket Bantuan PeKa

Tiket Bantuan di aplikasi PeKa dikirim ke skrip Google Apps Script ini. Skrip menyimpannya sebagai GitHub Issue di repo private aswar999/peka-laporan.

- Pelapor tidak perlu akun apa pun.
- Laporan hanya bisa dibaca pemilik repo dan orang yang diberi akses. Orang lain tidak bisa.
- Balasan tim ditulis sebagai komentar biasa di Issue GitHub, lalu muncul di aplikasi pelapor. Menutup Issue berarti tiket selesai, dan pelapor bisa memberi nilai.
- Token GitHub hanya disimpan di skrip, tidak pernah ada di dalam APK.

Pemasangan cukup sekali, sekitar 10 menit.

## 1. Buat token GitHub khusus Issues

1. Buka github.com, lalu Settings, Developer settings, Personal access tokens, Fine-grained tokens.
2. Tekan Generate new token.
3. Isi nama, misalnya "PeKa tiket bantuan", lalu pilih masa berlaku, misalnya 1 tahun.
4. Pada Repository access, pilih Only select repositories, lalu pilih peka-laporan saja.
5. Pada Repository permissions, atur Issues menjadi Read and write. Izin lain biarkan tidak diberikan.
6. Tekan Generate token, lalu salin tokennya. Token hanya ditampilkan sekali.

## 2. Pasang skrip

1. Buka script.google.com dengan akun Google pengurus, lalu tekan New project.
2. Ganti nama proyek menjadi "PeKa Tiket Bantuan".
3. Hapus isi Code.gs bawaan, lalu tempel seluruh isi file Code.gs dari folder ini. Tekan Save.
4. Buka Project Settings, lalu di bagian Script Properties tambahkan:
   - `GITHUB_TOKEN`: token dari langkah 1.
   - `GITHUB_REPO`: `aswar999/peka-laporan`
   - `STAFF_NAME`: nama tim yang tampil di aplikasi, misalnya `Tim PeKa`. Tidak wajib.

## 3. Terbitkan sebagai Web App

1. Tekan Deploy, lalu New deployment, lalu pilih jenis Web app.
2. Execute as: Me.
3. Who has access: Anyone.
4. Tekan Deploy, izinkan akses yang diminta, lalu salin Web app URL yang berakhiran `/exec`.

Untuk mengecek, buka URL itu di browser. Harus muncul tulisan "Perantara Tiket Bantuan PeKa aktif".

Kalau nanti Code.gs diubah, terbitkan ulang lewat Deploy, Manage deployments, ikon pensil, lalu pilih Version: New version. Dengan cara itu URL-nya tetap sama.

## 4. Hubungkan ke aplikasi

Isi `supportApiUrl` di app.json dengan Web app URL dari langkah 3, lalu terbitkan versi aplikasi baru.

## Cara membalas tiket

1. Buka repo peka-laporan di GitHub, lalu tab Issues.
2. Tulis komentar di Issue. Komentar itu muncul di aplikasi pelapor sebagai balasan tim.
3. Tekan Close issue kalau masalahnya sudah selesai. Pelapor lalu bisa memberi nilai.

Balasan dan penilaian dari pelapor juga muncul sebagai komentar di Issue yang sama.

## Saat ada gangguan besar

Tambahkan Script Property `INCIDENT` dengan nilai `true`. Pembuatan tiket baru akan ditutup sementara, dan aplikasi menampilkan pemberitahuan. Hapus properti itu kalau gangguan sudah selesai.

## Catatan keamanan

- Setiap pemasangan aplikasi punya kunci acak sendiri. Skrip menyimpan hash-nya dan menolak kunci yang tidak cocok, jadi tiket orang lain tidak bisa dibuka.
- Batasnya 10 tiket baru per pemasangan per jam, dan 60 permintaan per menit.
- Kalau token bocor atau kedaluwarsa, buat token baru lalu ganti `GITHUB_TOKEN`. Aplikasi tidak perlu diterbitkan ulang.
- Aplikasi tidak mengirim data usaha. Yang dikirim hanya isian pelapor, info perangkat, layar yang sedang dibuka, dan catatan error yang sudah dibersihkan dari nomor HP dan email.
