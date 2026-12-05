# Daftar Uji PeKa 1.5.1

Daftar ini untuk mencoba perubahan 1.5.1 di HP sungguhan. Sasarannya kriteria PeKa: mudah dipakai dengan TalkBack dan oleh pengguna low vision, terasa profesional, cocok untuk pemula maupun yang sudah mahir, dan setiap angka bisa dilacak dan dipercaya.

Cara memakai daftar ini:
- Setiap butir berisi langkah, lalu hasil yang seharusnya. Tandai lulus atau gagal, dan catat HP, versi Android, tema, dan ukuran huruf bila gagal.
- Bagian A sampai C sebaiknya dicoba dengan TalkBack menyala, lalu diulang tanpa TalkBack.
- Coba juga dengan huruf HP paling besar dan dengan setiap tema PeKa, terutama untuk bagian B.

## A. Pengguna baru, pertama kali membuka PeKa

Dicoba oleh orang yang belum pernah memakai PeKa, tanpa dibantu. Catat di mana ia bingung atau berhenti.

1. Pasang PeKa baru, buka, isi nama usaha, lalu Mulai Pembukuan Usaha. Seharusnya Kasir terbuka dengan "Belum ada produk" dan tombol Tambah Produk Pertama.
2. Tambah satu produk dengan nama dan harga saja, lalu jual 3 lewat Kasir dengan Tunai. Seharusnya selesai tanpa harus mengisi resep, stok, atau bahan.
3. Tambah bahan Gula dengan satuan beli kg dan satuan resep gram, tanpa mengisi angka konversi. Seharusnya tersimpan, karena PeKa sudah tahu 1 kg sama dengan 1.000 gram.
4. Catat belanja 2 kg gula. Seharusnya ada kalimat pratinjau, misalnya "2 kilogram, sama dengan 2 kilogram. Harga per kilogram ...", sebelum disimpan.
5. Buka Keuangan dan cari penjualan hari ini. Seharusnya angkanya sama dengan yang dijual di langkah 2.
6. Catat Uang Keluar untuk belanja pasar. Seharusnya tidak ada jenis yang terpilih sejak awal, ada pilihan Belanja Bahan Harian, dan bila lupa memilih jenis, PeKa memberi tahu.

## B. Tampilan, huruf besar, dan TalkBack

Daftar bug tampilan yang belum pasti ada di rencana-kerja.md, bagian "Bug yang belum bisa dipastikan". Butir di bawah ini perlu dicek bersama.

1. Kasir dengan huruf paling besar: produk paling bawah bisa dijangkau dan tidak tertutup bilah Ringkasan Transaksi.
2. Tab bawah terlihat di Kasir, labelnya terbaca utuh, dan TalkBack menyebut "Kasir, 1 dari 5".
3. Tombol paling atas di setiap layar (Kembali, Tutup) bisa ditekan. Tombol kembali dibacakan "Kembali", bukan "Navigate up".
4. Jendela Buka Shift bisa digulir saat huruf besar, dan tempat baru bawaannya Lokasi tetap.
5. Angka rupiah tidak terpotong di tengah, misalnya "Rp 50.0" lalu "00" di baris berikutnya.
6. Pesan gagal muncul di dalam jendela yang sedang terbuka (misalnya Catat Produksi tanpa jumlah), terlihat, dan tidak menutupi tombol penting.
7. Tombol di kotak konfirmasi: "Batal" di konfirmasi biasa, "Tidak Jadi" di Batalkan Nota dan Batalkan Pesanan.
8. Satuan dibacakan lengkap: "kilogram", "mililiter", bukan "ka ge" atau "em el".
9. Kotak Pembaruan bisa ditutup.

## C. Kasir

1. Ketik jumlah: Pilihan produk di keranjang, Ketik jumlah, isi 25. Ada tombol Kurangi dan Tambah di samping kolom. Seharusnya keranjang berisi 25 tanpa mengetuk 24 kali.
2. Laundry (data contoh Laundry): ketuk Cuci Kering Lipat. Seharusnya langsung masuk 3 kg dan jendela jumlah terbuka. Isi 2,5. Seharusnya ditagih 3 kg dengan catatan berat sebenarnya. Coba kurangi di bawah 3 lalu bayar. Seharusnya ditolak dengan pesan jelas.
3. Pilihan produk (data contoh Kedai Kopi): ketuk Kopsuren. Seharusnya masuk ukuran Sedang. Buka Pilihan, pilih Besar dan Extra shot. Seharusnya harga naik Rp10.000, dan TalkBack membacakan pilihannya di kartu.
4. Permintaan untuk sebagian: Kopsuren 10 gelas, pilih Kurang gula, isi Untuk berapa gelas 6. Seharusnya ada 6 kurang gula dan 4 biasa. Lalu beri kurang gula ke 4 sisanya. Seharusnya kembali satu baris berisi 10.
5. Harga grosir: Keripik Pisang 5 bungkus. Seharusnya harganya Rp11.000 per bungkus, dan jendela bayar menuliskan harga grosir yang dipakai.
6. Harga per kemasan: Kopsuren Botol, Pilihan, Ketik jumlah, Dijual per pak isi 6. Seharusnya harga Rp135.000 per pak, dan stok berkurang 6 botol per pak.
7. Tambah Biaya Lain di jendela bayar: pilih Ongkos Kirim, lalu buat biaya baru. Seharusnya biaya lain tidak muncul di daftar produk Kasir, tapi tercetak sebagai baris sendiri di struk.
8. Diskon per produk dan diskon nota bersamaan. Seharusnya struk menulis keduanya, dan totalnya benar.
9. Uang muka pesanan lewat Tunai, QRIS, dan Transfer. Seharusnya sisanya menjadi tagihan, dan pesannya menjelaskan bahwa uangnya dicatat sebagai titipan.
10. Bayar Nanti tanpa nama. Seharusnya ditolak dengan pesan di kolom nama.
11. Tanggal penjualan "Kemarin, lupa dicatat". Seharusnya nota masuk laporan kemarin dan tetap tampil di Riwayat Nota hari ini dengan waktu pencatatannya.
12. Perkiraan porsi: kartu Kopsuren menulis "Cukup sekitar ... gelas". Habiskan susu lewat Hitung Ulang Stok, lalu lihat kartunya. Seharusnya menulis bahan habis dan namanya.
13. Shift acara dengan stok dari stan: jual sampai bahan di stan habis. Seharusnya stok stan menjadi minus dan gudang tidak berkurang.
14. Kosongkan Keranjang. Seharusnya minta konfirmasi dulu.
15. Mode pesanan: Pesanan, Buat Pesanan. Seharusnya setiap nota otomatis menjadi pesanan sampai Selesai Mencatat Pesanan ditekan.
16. Pesanan pijat (data contoh Pijat): seharusnya tertulis "dijadwalkan" dan "Jadwal", bukan "diambil".

## D. Stok dan satuan

1. Belanja dalam kemasan baru: Kemasan lain, karung berisi 50 kilogram. Seharusnya kemasan diingat untuk belanja berikutnya.
2. Peringatan salah satuan: belanja gula 2 dengan satuan gram dan harga Rp34.000. Seharusnya PeKa bertanya apakah satuannya sudah benar.
3. Hitung Ulang Stok bahan berkemasan (Susu UHT di Kedai Kopi): isian awal sesuai stok tercatat, misalnya dus dan liter. Ubah, simpan, lalu cek stoknya.
4. Atur Kemasan dari Pilihan bahan: tambah, ubah isi, hapus. Seharusnya stok tidak berubah.
5. Stok tampil campuran, misalnya "2 dus dan 5 botol", dan dibacakan lengkap.
6. Pindah stok melebihi isi gudang. Seharusnya hanya yang ada yang dipindah, dan pesannya menyebut jumlahnya.
7. Racikan dibuat lebih dulu: Catat Produksi, Buat ... Lebih Dulu. Seharusnya produk itu bisa diproduksi dan punya stok sendiri.
8. Tolak penjualan bila bahan habis di tab Stok: nyalakan, lalu jual produk yang bahannya habis. Seharusnya ditolak. Matikan lagi. Seharusnya boleh dijual dengan pemberitahuan.

## E. Angka yang bisa dilacak

Setelah setiap langkah, buka Keuangan dan pastikan Cek rumus modal tidak menunjukkan selisih.

1. Produk Terlaris di Keuangan, Untung Rugi: total penjualan semua produk sama dengan penjualan bersih Untung Rugi untuk periode yang sama.
2. Pilihan yang Terjual: ukuran Besar dan Extra shot dari data contoh Kedai Kopi muncul dengan jumlah dan tambahan penjualannya.
3. Barang jadi tumpah lewat Pilihan, Catat rusak. Seharusnya laba turun sebesar modalnya.
4. Saldo Awal dengan uang muka pelanggan, lalu lunasi nota pelanggan itu lewat Potong dari uang muka lama. Seharusnya tidak ada uang masuk baru, dan titipan berkurang.
5. Belanja dengan Uang Pribadi. Seharusnya saldo laci tidak berubah dan modal bertambah.
6. Biaya belum dibayar untuk 12 bulan, misalnya sewa. Seharusnya laporan bulan ini hanya membebankan sekitar seperdua belasnya, dan utangnya tetap penuh.
7. Batalkan nota yang dibayar tunai. Seharusnya arus kas menulis "Uang Dikembalikan ke Pelanggan" sebagai baris sendiri.
8. Angka bertitik: ketik 5.000 di kolom harga atau diskon. Seharusnya dibaca lima ribu.

## F. Data dan penyimpanan

1. Catat 5 penjualan cepat berturut-turut, tutup paksa PeKa, buka lagi. Seharusnya kelima nota dan stoknya ada.
2. Tarik Data Terbaru dari Spreadsheet. Seharusnya ada konfirmasi dengan jumlah nota dan waktu catatan terakhir sebelum data diganti.
3. Kirim ke Spreadsheet otomatis: catat beberapa penjualan, lalu tinggalkan PeKa. Seharusnya cadangan terkirim sekali, tidak setiap transaksi.
4. Notifikasi dengan Sembunyikan rupiah dan nama pelanggan menyala. Seharusnya pengingat pesanan hanya menyebut jumlah pesanan.
5. Cek Pembaruan. Seharusnya memilih APK yang cocok dengan HP, dan ukurannya sekitar 30 MB.

## G. Data contoh

Buka setiap data contoh lewat Pengaturan. Seharusnya:
1. Kedai Kopi: pilihan ukuran dan tambahan, permintaan, harga grosir keripik, Kopsuren Botol per pak, Ongkos Kirim, susu per dus.
2. Laundry: jumlah minimal 3 kg, pewangi ekstra, Antar Jemput.
3. Rumah Sehat Pijat: Pijat Tradisional dengan durasi 60 dan 90 menit, Ongkos Jalan Panggilan yang seluruhnya untuk terapis.
4. Toko Sembako: harga grosir mi, air, telur, sabun, serta mi dan air per dus, dan Ongkos Antar.
5. Salon dan Spa: Facial dengan durasi, tambahan Cuci dan blow, Transport Rias ke Rumah.
6. Bengkel: jenis oli, harga grosir busi, oli per dus, Jasa Panggilan Motor Mogok.
7. Di setiap data contoh: satu penjualan yang lupa dicatat, dan belanja bahan harian yang dibayar uang pribadi. Produk Terlaris terisi, dan Cek rumus modal tidak berselisih.
