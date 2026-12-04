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
- Server dikelola InfiArtt, dirawat Divisi Teknologi InfiArtt, memakai sistem akun dan API InfiArtt dengan MySQL.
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
5. HP yang sedang membuka PeKa menanyakan perubahan ke server setiap 10 sampai 30 detik. HP yang tidak tersambung menarik saat tersambung lagi.

### Jenis catatan dan bentrok

Catatan uang dan barang tidak pernah dihapus. Contohnya penjualan, buku kas, mutasi stok, dan shift. Catatan lama hanya boleh diubah pada kolom tertentu: pembatalan struk, penutupan shift, dan pelunasan. Server menolak perubahan kolom lain, jadi jenis ini praktis tidak bisa bentrok.

Data induk bisa diubah, misalnya menu, harga, bahan, pemasok, dan dompet. Kalau dua orang mengubah hal yang sama, perubahan terakhir yang dipakai. Perubahan sebelumnya tetap tersimpan di riwayat.

### Jumlah stok dihitung dari mutasi (sudah dikerjakan)

Dulu jumlah stok hanya disimpan sebagai angka di catatan bahan dan barang jadi. Kalau dua HP menjual pada saat yang sama, salah satu pengurangan bisa hilang.

Sekarang setiap perubahan stok punya catatan mutasi: belanja, terjual, terpakai resep, pindah tempat, rusak, hitung ulang, nota batal, dan penyesuaian. Angka stok di catatan bahan hanya simpanan hasil hitungan, dan selalu bisa dihitung ulang dari mutasi. Setelah menerima mutasi dari HP lain, HP cukup menghitung ulang.

Aturan tambahan:
- Stok yang diisi langsung, misalnya saldo awal atau ubah menu, dicatat sebagai mutasi penyesuaian. Penyesuaian tidak masuk laba rugi.
- Data lama disamakan sekali saat aplikasi dibuka, dengan satu mutasi penyesuaian per bahan yang selisih.
- Kalau stok tercatat kurang saat menjual, pemakaian tetap dicatat penuh dan stok menjadi minus. Ini tanda perlu hitung ulang stok, dan menjaga modal di nota sama dengan nilai stok yang terpotong.

### Nomor struk (sudah dikerjakan)

Setiap HP bisa punya kode satu huruf, misalnya A atau B. Nomor struk menjadi INV-20261204-A001 dan INV-20261204-B001, dan urutannya dihitung per HP, jadi nomornya tidak pernah sama. HP tanpa kode tetap memakai bentuk lama, INV-20261204-001. Kodenya nanti diberikan server saat HP didaftarkan.

## Salinan ke Google Drive

1. Pemilik menghubungkan Google Drive satu kali di Pengaturan. Ini pilihan.
2. Sekali sehari, saat PeKa dibuka di HP pemilik, PeKa mengirim salinan: spreadsheet yang mudah dibaca dan satu file cadangan lengkap.
3. Salinan hanya dikirim dari HP pemilik. Server tidak menyimpan kunci akses Drive.
4. Nama lembar dan kolom spreadsheet tetap sama seperti sinkron Google Sheets yang sekarang.

Kekurangannya, salinan baru terkirim saat pemilik membuka PeKa. PeKa menampilkan tanggal salinan terakhir, dan mengingatkan kalau sudah lebih dari 7 hari.

## Server

### Teknologi

PeKa memakai sistem akun dan API milik InfiArtt, sesuai usulan tim IT InfiArtt (Rafli). Database-nya MySQL. Pengguna masuk dengan akun InfiArtt, termasuk lewat Google.

Usulan awal memakai Supabase dibatalkan, karena InfiArtt sudah punya sistem sendiri yang dirawat tim IT.

Kebutuhan lengkapnya ada di dokumen kebutuhan-api.md, untuk ditinjau tim IT.

### Kapasitas

Server InfiArtt punya RAM 24 GB dan 12 core, dipakai bersama layanan InfiArtt lain. Ini jauh lebih dari cukup. Perkiraan: 1.000 usaha dengan 200 transaksi per hari menghasilkan sekitar 300 MB data per hari.

Foto bukti transaksi paling banyak memakan tempat, sekitar 200 KB per foto. Usulan: tahap pertama, foto tetap hanya di HP. Sinkron foto ditambahkan setelah ruang disk dipastikan.

### Yang perlu disiapkan tim IT InfiArtt

1. API sesuai dokumen kebutuhan-api.md.
2. Domain dan HTTPS.
3. Cadangan database harian ke lokasi lain.
4. Pemantauan server. Ini sudah dijalankan Divisi Teknologi InfiArtt.
5. Akun Google Cloud untuk masuk dengan Google.
6. Kebijakan privasi yang bisa dibuka dari aplikasi.

## Keamanan dan privasi

- Kunci rahasia server tidak pernah dimasukkan ke dalam aplikasi.
- Setiap permintaan dibatasi aturan hak akses di database, bukan hanya oleh aplikasi.
- Data usaha tidak dibuka oleh InfiArtt kecuali diminta pemilik untuk bantuan.
- Pemilik bisa mengunduh semua datanya dan menghapus usahanya dari server.
- Tiket Bantuan tetap tidak memuat data usaha.

## Urutan pengerjaan

1. Jumlah stok dihitung dari mutasi, dan nomor struk diberi kode per HP. Sudah selesai dan diuji.
2. Pembuatan API tahap 1 di server InfiArtt, sesuai kebutuhan-api.md.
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
