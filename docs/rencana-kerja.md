# Rencana Kerja PeKa

Daftar pekerjaan yang sudah disepakati tetapi belum dikerjakan. Yang sudah selesai dicatat di catatan-rilis.md.

## Berikutnya

### Konsep UI dan UX

PeKa masih beta karena tampilan dan cara pakainya belum dirancang menyeluruh. Fitur bertambah satu per satu, jadi perlu ditinjau sebagai satu kesatuan sebelum keluar dari masa beta. Setiap keputusan tampilan diuji terhadap tujuan, pengguna, dan prinsip di bawah ini.

**Tujuan PeKa:** pembukuan dan kasir untuk usaha produk maupun jasa. Catatannya rapi, uang usaha terpisah dari uang pribadi, dan laporannya bisa dibaca serta dipercaya. "Catat dengan peka, usaha jadi terbaca."

**Untuk siapa:**
- Pelaku usaha kecil, dari yang baru mulai berjualan sampai yang usahanya sudah berjalan.
- Orang yang memakainya setiap hari: pemilik, kasir, petugas stok, dan yang mengurus pembukuan.
- Semua kalangan, dengan atau tanpa alat bantu: pengguna pembaca layar, low vision, lansia, yang kurang lancar memakai HP, dan pengguna awas.
- Kebutuhan awalnya lahir dari usaha nyata teman-teman KMH, tetapi PeKa dibuat untuk usaha siapa saja. Kebiasaan khusus KMH menjadi isian pengguna atau data contoh, bukan aturan bawaan.

**Prinsip yang sudah disepakati:**
1. Aksesibel dan inklusif: nyaman untuk semua kalangan.
2. Terlihat profesional, bukan aplikasi abal-abal atau alat pribadi.
3. Bisa dipakai pemula maupun pebisnis yang sudah berpengalaman.
4. Angka bisa dipercaya dan dijelaskan:
   - Setiap angka laporan bisa dibuka sampai ke catatannya.
   - Catatan tidak dihapus, hanya dibatalkan dengan jejak.
   - Rumus modal selalu cocok.
   - Foto bukti bisa dilampirkan.
5. Pedoman tampilan inklusif di AGENTS.md, yang diselaraskan dengan infiApp:
   - Tab bawah dengan ikon dan teks.
   - Huruf Atkinson Hyperlegible, dan kontras 7:1.
   - Mengetuk baris menjalankan tindakan utama, dan satu tombol Pilihan memuat tindakan lainnya.
   - Hasil tindakan tampil di layar dan juga diumumkan.
   - Bahasa sehari-hari, dengan istilah resmi dijelaskan di Glosarium.

**Langkah:**
1. Petakan tugas harian tiap pengguna: berjualan, mencatat belanja, menutup shift, membaca laporan. Hitung berapa langkah yang dibutuhkan sekarang.
2. Dengarkan langsung anggota KMH yang sudah memakai PeKa, baik pengguna pembaca layar maupun pengguna awas: bagian mana yang membingungkan, lambat, atau terlalu banyak langkah.
3. Tinjau layar yang sudah padat, terutama Keuangan, Stok, dan formulir panjang seperti Catat Uang dan pembayaran di Kasir. Pertanyaan utamanya: apa yang dibutuhkan pemula, dan apa yang bisa disimpan di bagian lanjutan untuk pengguna berpengalaman.
4. Tinjau alur pertama kali memakai PeKa, dari membuat usaha sampai penjualan pertama.
5. Samakan pola di semua layar: letak tombol utama, lembar Pilihan, pesan hasil, dan cara mengisi tanggal dan jam.
6. Periksa bahasa: istilah yang masih teknis dan teks penjelasan yang terlalu panjang.

**Hasil yang diharapkan:** daftar masalah yang diurutkan menurut dampaknya bagi pengguna, rancangan perbaikan per layar, lalu dikerjakan bertahap sebagai pembaruan 1.5.x atau 1.6.

## Setelah sistem akun dan sinkron berjalan

- Notifikasi per peran (tahap 2). Rinciannya ada di rancangan-sistem-akun.md.
- Pelanggan dan member: daftar pelanggan, kartu member digital, dan paket bayar di muka.
- Keputusan akhir soal pemakaian tanpa internet. Arahnya: catatan disimpan dulu di HP, lalu dikirim saat internet kembali.

## Menunggu

- Jawaban tim IT InfiArtt soal API: siapa yang membuat, domain, ruang disk, dan akun Google Cloud.
- Impor stok dari berkas Excel atau Google Sheets: dikerjakan bila ada pengguna yang membutuhkannya.

## Selalu, untuk setiap layar baru

- Diuji dengan TalkBack, Jieshuo, semua tema, dan ukuran huruf HP paling besar.
