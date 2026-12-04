# Pengantar PeKa untuk Tim IT InfiArtt

Dokumen ini dibaca pertama kali, sebelum dua dokumen teknisnya:

1. rancangan-sistem-akun.md: rancangan akun, peran, dan sinkron banyak HP.
2. kebutuhan-api.md: daftar kebutuhan API yang kami minta dari server InfiArtt.

## Apa itu PeKa

PeKa adalah aplikasi Android untuk pembukuan dan kasir usaha kecil. Taglinenya: "Catat dengan peka, usaha jadi terbaca."

PeKa dibuat oleh Aswar, bersama InfiArtt. Kode sumbernya terbuka di GitHub: aswar999/peka.

## Latar belakang

1. **Berawal dari usaha teman-teman KMH.** Komunitas Mata Hati (KMH) adalah komunitas inklusif di Surabaya. Lewat program PelUK (Pelatihan UMKM), KMH merumuskan usaha bersama: KoPiCek (kopi racikan barista tunanetra), layanan Terapi Pijat (TePi), dan merchandise.
2. **Catatan usahanya belum rapi.** Penjualan di tempat tetap maupun di acara, bagi hasil petugas, stok bahan, dan modal belum tercatat dengan baik. Akibatnya sulit menjawab pertanyaan sederhana: usaha ini untung atau rugi?
3. **Aplikasi kasir yang ada belum ramah pembaca layar.** Banyak aplikasi kasir dan pembukuan sulit dipakai dengan TalkBack. Tombolnya tanpa label, susunannya membingungkan, atau memakai gerakan seret.
4. **Pengguna PeKa beragam.** Ada pengguna pembaca layar, pengguna low vision, lansia, orang yang kurang lancar memakai HP, dan pengguna awas. Ada yang baru mulai berjualan, ada juga yang usahanya sudah berjalan lama.

## Tujuan

PeKa dibangun dengan empat kriteria:

1. **Aksesibel dan inklusif.** Bisa dipakai penuh dengan pembaca layar, huruf besar, dan kontras tinggi. Tampilannya mengikuti pedoman infiApp.
2. **Terlihat profesional.** Layak dipakai usaha sungguhan, bukan sekadar aplikasi latihan.
3. **Bisa dipakai pemula dan yang sudah mahir.** Ada versi singkat dan panduan untuk pemula, dan fitur lengkap untuk yang mahir.
4. **Angka bisa dipercaya dan dijelaskan.** Setiap angka di laporan bisa ditelusuri sampai catatan asalnya. Catatan tidak pernah dihapus, hanya dibatalkan dengan jejak. Persamaan modal selalu diperiksa.

Sasaran penggunanya usaha kecil di mana saja, bukan hanya anggota KMH. Sementara ini PeKa gratis dengan dukungan donasi. Nanti ada versi berbayar untuk tim besar dan usaha dengan banyak tempat.

## Sudah sejauh apa

Versi sekarang 1.3.0. Aplikasinya sudah berjalan penuh di satu HP, tanpa akun dan tanpa server.

### Fitur yang sudah ada

1. **Kasir.** Tunai, QRIS, transfer, pesanan dengan uang muka, dan buka tutup shift laci kasir. Ada juga harga karyawan, jatah gratis karyawan, potongan harga, dan nama pembeli di struk.
2. **Struk.** Cetak lewat printer thermal Bluetooth 58 dan 80 mm, kirim lewat WhatsApp, riwayat struk, cetak ulang, dan pembatalan struk.
3. **Menu dan resep.** Usaha produk maupun jasa. Harga pokok bisa dibiarkan kosong, ditaksir, atau dihitung otomatis dari resep.
4. **Stok bahan.** Satuan beli dan satuan pakai, harga rata-rata, stok di dua tempat, stok opname, barang rusak, dan peringatan stok menipis.
5. **Pembukuan.** Dompet usaha terpisah (tunai, QRIS, bank), buku kas, utang dan piutang, pinjaman dan hibah, aset dan penyusutannya, prive, dan setoran modal.
6. **Laporan.** Laba rugi, neraca, dan arus kas mengikuti SAK EMKM. Laporannya bisa per unit usaha, per tempat, dan per periode. Setiap angka bisa dibuka rinciannya.
7. **Tempat dan acara.** Tempat tetap dan acara seperti bazar, termasuk acara beberapa hari. Ada laba per tempat dan bantuan menghitung bagi hasil acara.
8. **Saldo awal.** Untuk usaha yang sudah berjalan sebelum memakai PeKa. Ada versi lengkap dan versi singkat.
9. **Bantu hitung.** Panduan harga jual dan panduan gaji berdasarkan data BPS per provinsi.
10. **Bukti transaksi.** Foto nota bisa dilampirkan di catatan uang.
11. **Pendukung.** Sinkron ke Google Sheets, Tiket Bantuan, pembaruan aplikasi dari dalam aplikasi, enam contoh usaha untuk mencoba, dan glosarium istilah.

### Mutu

- 142 tes otomatis, termasuk pemeriksaan logika akuntansi dan kontras warna.
- Diuji langsung di HP Android dengan TalkBack dan Jieshuo.
- GitHub Actions membangun APK otomatis dan menerbitkannya di GitHub Releases.

## Teknologi

- Expo SDK 58, React Native, dan TypeScript. Navigasi memakai Expo Router.
- Penyimpanan di HP: SQLite, satu baris per catatan. Saat menyimpan, hanya catatan yang berubah yang ditulis.
- Modul Kotlin buatan sendiri: printer Bluetooth, kolom isian yang ramah pembaca layar, berbagi struk, dan suara antarmuka.
- Tiket Bantuan: lewat perantara Google Apps Script ke GitHub Issue di repo privat. Isinya tidak memuat data usaha.
- Sinkron Google Sheets: langsung ke Google Sheets API dari HP.

## Logika yang dipakai

Bagian ini penting untuk tim IT, karena menentukan bagaimana server menyimpan dan menyaring data.

### Data dan catatan

1. **Catatan usaha terpisah dari uang pribadi.** Uang yang diambil pemilik dicatat sebagai prive. Uang pribadi yang dimasukkan dicatat sebagai setoran modal.
2. **Satu catatan, satu id.** Setiap catatan punya id unik berupa teks yang dibuat di HP. Inilah yang dikirim dan ditarik saat sinkron.
3. **Catatan uang dan barang tidak pernah dihapus.** Struk yang salah dibatalkan, bukan dihapus. Pembatalan menyimpan waktu, siapa yang membatalkan, dan alasannya. Stok dan uangnya dikembalikan otomatis.
4. **Siapa yang mencatat.** Mutasi stok dan buku kas sudah menyimpan nama pencatat, dan penjualan menyimpan kasir atau petugasnya. Saat fitur tim dibuat, semua catatan akan menyimpan id akun pencatat.

### Laporan dihitung di HP

1. **Laporan bukan disimpan, tapi dihitung.** Laba rugi, neraca, dan arus kas selalu dihitung ulang dari semua catatan. Server tidak perlu menghitung laporan.
2. **Setiap angka bisa ditelusuri.** Rincian setiap baris laporan memakai rumus yang sama dengan laporan, jadi jumlahnya selalu cocok.
3. **Persamaan modal diperiksa.** Modal awal ditambah laba, ditambah setoran, dikurangi prive, harus sama dengan aset dikurangi utang. Kalau tidak sama, PeKa memberi tahu.
4. **Akibatnya untuk server.** HP yang menerima semua catatan bisa menghitung laba. Karena itu server perlu menyaring catatan yang dikirim ke HP kasir. Rinciannya ada di kebutuhan-api.md.

### Harga pokok dan stok

1. **Harga bahan memakai harga rata-rata.** Setiap belanja baru mengubah harga rata-rata bahan.
2. **Penjualan mengurangi bahan sesuai resep.** Harga pokok terjual dihitung dari resep itu.
3. **Barang rusak dan jatah gratis karyawan** dicatat sebagai beban, bukan penjualan.
4. **Jumlah stok dihitung dari mutasi stok.** Setiap perubahan stok punya catatan mutasi, dan angka stok bisa dihitung ulang dari mutasi itu. Jadi aman dipakai banyak HP: server cukup menyalurkan mutasi.

### Bagi hasil dan karyawan

1. **Bagi hasil petugas jasa.** Persentase per layanan, dicatat sebagai beban usaha.
2. **Bagi hasil acara.** PeKa memberi rekomendasi dari laba acara: sebagian untuk kas usaha (bawaannya 30 persen), sisanya dibagi sesuai beban kerja.
3. **Harga karyawan.** Selisih dari harga biasa dicatat sebagai potongan harga.

### Tempat dan acara

Setiap penjualan dan biaya bisa diberi tanda tempat. Biaya yang khusus untuk satu acara tidak ikut membebani tempat lain. Dengan begitu laba per tempat dan per acara bisa dibandingkan.

## Kenapa sekarang butuh server

Sampai sekarang PeKa hanya dipakai di satu HP. Usaha sungguhan butuh:

1. beberapa orang dengan hak berbeda, misalnya pemilik, manajer, dan kasir;
2. beberapa HP yang datanya sama, misalnya kasir di bazar dan pemilik di rumah;
3. data yang tidak hilang kalau HP rusak atau hilang.

Mode tanpa akun di satu HP tetap ada untuk pemula.

## Pembagian peran yang kami harapkan

- **Aswar:** aplikasi Android, termasuk sinkron di sisi HP.
- **Tim IT InfiArtt:** sistem akun dan API sesuai kebutuhan-api.md, serta perawatan server.

Pembagian ini masih bisa dibicarakan. Pertanyaannya ada di akhir kebutuhan-api.md.
