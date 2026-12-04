# Rencana Kerja PeKa

Daftar pekerjaan yang sudah disepakati tetapi belum dikerjakan. Yang sudah selesai dicatat di catatan-rilis.md.

## Berikutnya

### Konsep UI dan UX

PeKa masih beta karena tampilan dan cara pakainya belum dirancang menyeluruh. Fitur bertambah satu per satu, jadi perlu ditinjau sebagai satu kesatuan sebelum keluar dari masa beta.

Yang perlu dipikirkan:
1. Siapa saja penggunanya dan apa tugas hariannya: kasir, pemilik, petugas stok. Ini termasuk pengguna pembaca layar, low vision, lansia, yang kurang lancar memakai HP, dan pengguna awas.
2. Mendengar langsung dari anggota KMH yang sudah memakai PeKa: bagian mana yang membingungkan, lambat, atau terlalu banyak langkah.
3. Meninjau layar yang sudah padat, terutama Keuangan, Stok, dan formulir panjang seperti Catat Uang dan pembayaran di Kasir.
4. Alur pertama kali memakai PeKa: dari membuat usaha sampai penjualan pertama.
5. Pola yang konsisten di semua layar: letak tombol utama, lembar Pilihan, pesan hasil, dan cara mengisi tanggal dan jam.
6. Bahasa: istilah yang masih terasa teknis, dan panjang teks penjelasan.
7. Pedoman tampilan inklusif di AGENTS.md tetap menjadi dasar, dan diselaraskan dengan infiApp.

Hasil yang diharapkan: daftar masalah yang diurutkan, rancangan perbaikan per layar, lalu dikerjakan bertahap sebagai pembaruan 1.5.x atau 1.6.

## Setelah sistem akun dan sinkron berjalan

- Notifikasi per peran (tahap 2). Rinciannya ada di rancangan-sistem-akun.md.
- Pelanggan dan member: daftar pelanggan, kartu member digital, dan paket bayar di muka.
- Keputusan akhir soal pemakaian tanpa internet. Arahnya: catatan disimpan dulu di HP, lalu dikirim saat internet kembali.

## Menunggu

- Jawaban tim IT InfiArtt soal API: siapa yang membuat, domain, ruang disk, dan akun Google Cloud.
- Impor stok dari berkas Excel atau Google Sheets: dikerjakan bila ada pengguna yang membutuhkannya.

## Selalu, untuk setiap layar baru

- Diuji dengan TalkBack, Jieshuo, semua tema, dan ukuran huruf HP paling besar.
