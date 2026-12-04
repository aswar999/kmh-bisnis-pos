# Rancangan Sistem Akun dan Banyak HP

Status: draf untuk ditinjau. Belum ada kode yang dibuat.

Dokumen ini menjelaskan cara PeKa dipakai oleh satu usaha dengan beberapa orang dan beberapa HP. Pembacanya Aswar dan Divisi Teknologi InfiArtt.

## Ringkasan

1. Pemilik usaha membuat akun, lalu mengundang staf dengan peran masing-masing.
2. Semua HP dalam satu usaha menyimpan data di HP sendiri seperti sekarang, lalu menyinkronkannya lewat server InfiArtt.
3. Server menjaga hak akses per peran, sehingga kasir tidak bisa membuka laporan laba atau mengubah catatan lama.
4. Pemilik boleh menghubungkan Google Drive. HP pemilik mengirim salinan harian ke Drive itu.
5. PeKa tetap bisa dipakai tanpa akun di satu HP. Data bisa dipindah ke akun kapan saja.

## Keputusan yang sudah diambil

- Pemilik mengundang staf. Staf tidak bisa mendaftar sendiri ke usaha orang lain.
- Mode tanpa akun tetap ada dan tetap gratis.
- Tahap pertama, masuk hanya lewat akun Google. Masuk lewat nomor HP ditunda karena biaya SMS per pesan.
- Di HP bersama, staf berganti pengguna dengan PIN pendek, tanpa keluar dari akun Google.
- Biaya: gratis untuk pemakaian sendiri dan tim kecil, berbayar untuk tim besar dan banyak tempat. Sementara itu ada donasi. Harga diputuskan nanti.
- Server dikelola InfiArtt, dirawat Divisi Teknologi InfiArtt.
- Salinan Drive dikirim dari HP pemilik, bukan dari server. Server tidak menyimpan kunci akses Drive siapa pun.
- Keputusan soal "semua fitur jalan tanpa internet" baru diambil setelah akun dan sinkron selesai.

## Peran dan hak akses

Setiap catatan menyimpan siapa yang membuatnya. Staf yang dikeluarkan tetap tercatat di catatan lamanya.

### Pemilik

Semua hak, termasuk:
- mengundang dan mengeluarkan staf, serta mengubah peran;
- stok opname, membayar pemasok, prive, dan setoran modal;
- mengubah harga dan harga pokok;
- saldo awal, hapus data, dan pengaturan usaha;
- menghubungkan Google Drive.

### Manajer

- Semua hak kasir.
- Belanja stok dan memindahkan stok antar-tempat.
- Menerima pembayaran piutang.
- Membatalkan struk dari shift yang sudah ditutup, dengan alasan.
- Melihat laporan.

### Kasir

- Menjual, membuat pesanan, dan menandai pesanan sudah diserahkan.
- Membuka dan menutup shift.
- Membatalkan struk dari shift miliknya sendiri yang masih buka, dengan alasan.

### Petugas stok

- Belanja stok, memindahkan stok, dan mencatat barang rusak.
- Tidak bisa menjual atau melihat laporan laba.

### Pembukuan

- Mencatat uang masuk dan keluar, serta utang dan piutang.
- Melihat semua laporan.
- Tidak bisa menjual.

### Pengamat

- Hanya melihat laporan. Cocok untuk investor, pendamping, atau keluarga.

### Pengaturan tambahan pemilik

- Pembatalan struk wajib PIN manajer. Mati secara bawaan.
- Daftar semua struk yang dibatalkan: siapa, kapan, dan alasannya.

## Alur pengguna

### Pemilik baru

1. Membuka PeKa, memilih "Masuk dengan Google".
2. Mengisi nama usaha. Usaha dibuat di server, pemilik otomatis berperan Pemilik.
3. Kalau sebelumnya sudah memakai PeKa tanpa akun, PeKa menawarkan memindahkan data lama ke usaha ini.

### Mengundang staf

1. Pemilik membuka Pengaturan, Anggota Tim, lalu Undang Anggota.
2. Pemilik memilih peran. PeKa membuat kode undangan enam huruf dan tautan.
3. Kode berlaku 7 hari dan hanya bisa dipakai satu kali.
4. Pemilik membagikan kode lewat WhatsApp atau dibacakan langsung.

### Staf bergabung

1. Staf membuka PeKa, masuk dengan Google, lalu memilih "Gabung ke Usaha".
2. Staf memasukkan kode undangan.
3. Staf membuat PIN empat sampai enam angka untuk berganti pengguna di HP bersama.

### HP bersama di kasir

1. HP tetap masuk dengan akun Google usaha atau pemilik.
2. Di awal shift, kasir memilih namanya lalu memasukkan PIN.
3. Semua catatan selama shift tercatat atas nama kasir itu.
4. PIN disimpan di server dalam bentuk acak satu arah, bukan angka aslinya. Lima kali salah, pengguna dikunci 5 menit.

### Mengeluarkan staf

Pemilik menekan Keluarkan pada nama staf. Akses staf dicabut di semua HP saat HP itu tersambung lagi ke server. Catatan lamanya tetap ada.

## Sinkron antar-HP

### Cara kerja

PeKa sekarang sudah menyimpan data per catatan di SQLite, satu baris per catatan. Sinkron memakai bentuk yang sama:

1. Setiap catatan punya nomor id unik, nomor usaha, pembuat, dan waktu ubah.
2. HP mengirim catatan yang berubah sejak sinkron terakhir.
3. Server memberi setiap catatan nomor urut server, lalu memeriksa hak akses pengirim.
4. HP lain menarik catatan dengan nomor urut lebih besar dari yang terakhir diterimanya.
5. HP yang tersambung menerima perubahan langsung lewat fitur pembaruan langsung Supabase. HP yang tidak tersambung menarik saat tersambung lagi.

### Jenis catatan dan bentrok

Catatan uang dan barang hanya ditambah, tidak pernah diubah. Contohnya penjualan, buku kas, mutasi stok, dan shift. Pembatalan dicatat sebagai catatan baru yang menunjuk catatan lama. Jenis ini tidak bisa bentrok.

Data induk bisa diubah, misalnya menu, harga, bahan, pemasok, dan dompet. Kalau dua orang mengubah hal yang sama, perubahan terakhir yang dipakai. Perubahan sebelumnya tetap tersimpan di riwayat.

### Perubahan penting yang dibutuhkan: jumlah stok

Saat ini jumlah stok disimpan sebagai angka di catatan bahan, yaitu stockBasecamp dan stockBooth. Kalau dua HP menjual pada saat yang sama, keduanya mengubah angka yang sama, dan salah satu pengurangan bisa hilang.

Usulan: jumlah stok dihitung dari jumlah semua mutasi stok, bukan disimpan sebagai angka yang ditimpa. Angka di catatan bahan hanya menjadi simpanan hasil hitungan. Perubahan ini perlu dikerjakan dan diuji sebelum sinkron dimulai.

### Nomor struk

Nomor struk sekarang dibuat di satu HP. Dengan banyak HP, setiap HP diberi awalan sendiri, misalnya A-0001 dan B-0001, supaya nomornya tidak pernah sama.

## Salinan ke Google Drive

1. Pemilik menghubungkan Google Drive satu kali di Pengaturan. Ini pilihan.
2. Sekali sehari, saat PeKa dibuka di HP pemilik, PeKa mengirim salinan: spreadsheet yang mudah dibaca dan satu file cadangan lengkap.
3. Salinan hanya dikirim dari HP pemilik. Server tidak menyimpan kunci akses Drive.
4. Nama lembar dan kolom spreadsheet tetap sama seperti sinkron Google Sheets yang sekarang.

Kekurangannya, salinan baru terkirim saat pemilik membuka PeKa. PeKa menampilkan tanggal salinan terakhir, dan mengingatkan kalau sudah lebih dari 7 hari.

## Server

### Teknologi

Supabase yang dipasang sendiri di server InfiArtt, berjalan di Docker dalam wadah terpisah dari layanan InfiArtt lainnya. Isinya:

- database PostgreSQL;
- sistem masuk dengan Google;
- aturan hak akses per baris, sehingga setiap permintaan dibatasi pada usaha dan peran pengirimnya;
- pembaruan langsung antar-HP.

Supabase sumber terbuka dan gratis. Kalau nanti pindah server, data PostgreSQL bisa dipindah utuh.

### Kapasitas

Server InfiArtt punya RAM 24 GB dan 12 core. Ini jauh lebih dari cukup. Perkiraan: 1.000 usaha dengan 200 transaksi per hari menghasilkan sekitar 300 MB data per hari.

Foto bukti transaksi paling banyak memakan tempat, sekitar 200 KB per foto. Usulan: tahap pertama, foto tetap hanya di HP. Sinkron foto ditambahkan setelah ruang disk dipastikan.

### Yang perlu disiapkan Divisi Teknologi InfiArtt

1. Domain untuk server, misalnya api.peka.infiartt.com.
2. Sertifikat HTTPS.
3. Cadangan database harian ke lokasi lain, bukan di disk server yang sama.
4. Pemantauan: pemberitahuan kalau server mati atau disk hampir penuh.
5. Akun Google Cloud untuk masuk dengan Google, atas nama InfiArtt.
6. Kebijakan privasi yang bisa dibuka dari aplikasi. Ini diwajibkan Google untuk fitur masuk dengan Google.

## Keamanan dan privasi

- Kunci rahasia server tidak pernah dimasukkan ke dalam aplikasi.
- Setiap permintaan dibatasi aturan hak akses di database, bukan hanya oleh aplikasi.
- Data usaha tidak dibuka oleh InfiArtt kecuali diminta pemilik untuk bantuan.
- Pemilik bisa mengunduh semua datanya dan menghapus usahanya dari server.
- Tiket Bantuan tetap tidak memuat data usaha.

## Urutan pengerjaan

1. Jumlah stok dihitung dari mutasi, dan nomor struk diberi awalan per HP. Dikerjakan dan diuji tanpa server.
2. Pemasangan Supabase di server InfiArtt, oleh Divisi Teknologi bersama Aswar.
3. Masuk dengan Google, membuat usaha, dan memindahkan data dari mode tanpa akun.
4. Sinkron satu pemilik dengan dua HP.
5. Undangan, peran, hak akses, dan PIN.
6. Salinan ke Google Drive.
7. Uji coba dengan usaha teman-teman KMH.
8. Setelah itu baru diputuskan: fitur tanpa internet, masuk lewat nomor HP, sinkron foto, dan harga versi berbayar.

## Pertanyaan yang masih terbuka

1. Berapa ukuran disk server, dan berapa yang boleh dipakai PeKa?
2. Nama domain yang akan dipakai.
3. Akun Google Cloud atas nama siapa: InfiArtt atau Aswar?
4. Apakah satu akun boleh menjadi anggota beberapa usaha? Usulan: boleh, dengan pilihan usaha saat membuka PeKa.
5. Apakah manajer boleh mengundang kasir? Usulan: tidak di tahap pertama, hanya pemilik.
