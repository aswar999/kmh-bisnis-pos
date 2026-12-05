/**
 * Istilah pembukuan yang muncul di PeKa, dijelaskan dengan bahasa sehari-hari.
 * Judul di layar memakai kata sehari-hari; istilah resmi dijelaskan di sini.
 */
export interface GlossaryEntry {
  term: string;
  aka?: string;
  meaning: string;
  example?: string;
}

export const GLOSSARY: GlossaryEntry[] = [
  {
    term: 'Arus kas',
    aka: 'Arus uang masuk dan keluar',
    meaning:
      'Catatan dari mana uang usaha datang dan ke mana uang itu pergi. Dibagi tiga: kegiatan jualan sehari-hari (operasi), membeli alat (investasi), dan modal atau pinjaman (pendanaan).',
  },
  {
    term: 'Batas bawah gaji',
    aka: 'Upah usaha mikro dan kecil',
    meaning:
      'Usaha mikro dan kecil tidak wajib membayar UMP atau UMK. Gaji disepakati bersama, tetapi paling sedikit setengah dari rata-rata pengeluaran satu orang di provinsi itu, dan paling sedikit 25 persen di atas garis kemiskinan provinsi (PP 36 Tahun 2021 Pasal 36). Angkanya dari BPS.',
  },
  {
    term: 'Biaya lain',
    aka: 'Overhead, biaya tidak langsung',
    meaning:
      'Biaya yang tidak menempel ke satu produk tapi tetap harus dibayar dari penjualan: sewa, listrik, air, internet, gaji, upah pemilik, dan penyusutan alat. PeKa menghitungnya dari catatan Anda di halaman Hitung Biaya Lain.',
    example: 'Sewa Rp1,5 juta, listrik Rp500 ribu, dan gaji Rp2,5 juta sebulan berarti biaya lain Rp4,5 juta.',
  },
  {
    term: 'Biaya tetap dan biaya berubah',
    meaning:
      'Biaya tetap besarnya sama walau penjualan naik turun, misalnya sewa dan gaji. Biaya berubah ikut naik saat penjualan naik, misalnya bahan dan bagi hasil petugas.',
  },
  {
    term: 'Biaya dibayar di muka',
    meaning:
      'Biaya yang dibayar sekaligus untuk beberapa bulan, misalnya sewa setahun. PeKa membebankannya rata per bulan. Sisa yang belum terpakai tercatat sebagai harta di neraca.',
    example: 'Sewa Rp12 juta untuk setahun menjadi beban Rp1 juta setiap bulan.',
  },
  {
    term: 'Bagi hasil petugas',
    meaning:
      'Bagian dari harga jual yang menjadi hak orang yang mengerjakan jasa, misalnya terapis pijat. Dicatat terpisah supaya laba usaha tidak terlihat lebih besar dari sebenarnya.',
    example: 'Pijat Rp100.000 dengan bagi hasil 60%: Rp60.000 untuk terapis, Rp40.000 untuk usaha.',
  },
  {
    term: 'Bagi hasil acara',
    meaning:
      'Pembagian laba satu acara, misalnya bazar atau pernikahan, kepada tim yang bekerja. Laba acara dihitung dulu, sebagian disisihkan untuk kas usaha, lalu sisanya dibagi menurut beban kerja. Bila acara rugi, tidak ada yang dibagi, karena membagi uang saat rugi sama dengan memakai modal usaha.',
    example: 'Laba bazar Rp500.000, kas usaha 30% atau Rp150.000, tim Rp350.000 dibagi menurut jam kerja dan peran.',
  },
  {
    term: 'Bahan olahan',
    meaning:
      'Disebut juga racikan: bahan yang dibuat dari bahan lain, misalnya espresso dari biji kopi, atau susu cream dari susu UHT dan creamer. Racikan bisa dibuat di tempat saat ada pembeli, atau diproduksi lebih dulu dan disimpan. Saat produk terjual, stok racikan dipakai dulu; bila habis, bahan dasarnya yang dipotong.',
    example: 'Susu cream diproduksi pagi hari sebelum acara. Saat Kopi Susu terjual, stok susu cream yang berkurang. Bila susu cream habis, stok susu UHT dan creamer yang berkurang.',
  },
  {
    term: 'Batas simpan',
    meaning:
      'Berapa hari hasil produksi masih layak dijual, misalnya kopi botol di kulkas paling lama 7 hari. PeKa mengingatkan bila ada stok yang sudah melewati batas ini, supaya bisa diperiksa dan dicatat di Sisa Barang bila dibuang.',
  },
  {
    term: 'Dompet',
    meaning:
      'Tempat uang usaha disimpan, misalnya laci tunai, rekening bank, atau QRIS. Saldo tiap dompet dihitung terpisah.',
  },
  {
    term: 'Gudang dan toko',
    meaning:
      'Dua lokasi stok. Gudang adalah tempat menyimpan persediaan, toko atau stan adalah tempat berjualan. Stok bisa dipindah di antara keduanya.',
  },
  {
    term: 'Harga karyawan dan jatah karyawan',
    meaning:
      'Harga karyawan adalah harga tetap bila karyawan membeli sendiri; penjualannya dicatat sebesar harga biasa dan selisihnya sebagai potongan. Jatah karyawan adalah barang gratis untuk karyawan, misalnya satu kopi per shift; ini bukan penjualan, dan modal barangnya dicatat sebagai biaya karyawan.',
    example: 'Kopi Rp15.000, harga karyawan Rp10.000: penjualan Rp15.000, potongan Rp5.000.',
  },
  {
    term: 'Hibah',
    aka: 'Bantuan yang tidak dikembalikan',
    meaning:
      'Uang bantuan untuk usaha yang tidak perlu dikembalikan, misalnya dari pemerintah, CSR perusahaan, atau hadiah lomba usaha. Dicatat sebagai pendapatan di luar usaha, terpisah dari laba jualan, supaya tidak terlihat seolah usaha untung. Bila bantuan punya syarat, misalnya wajib dibelikan alat, sebaiknya disimpan dulu dan baru dipakai setelah syaratnya jelas bisa dipenuhi, karena bantuan bersyarat bisa diminta kembali.',
    example: 'Bantuan Rp2 juta dari Dinas Koperasi menambah laba bersih bulan ini, tetapi laba dari kegiatan usaha tetap sama.',
  },
  {
    term: 'Hitung ulang stok',
    aka: 'Stok opname',
    meaning:
      'Menghitung stok yang benar-benar ada, lalu mencocokkannya dengan catatan. Selisihnya, misalnya karena rusak atau susut, dicatat sebagai biaya.',
  },
  {
    term: 'Kas laci',
    aka: 'Total tunai aktual',
    meaning:
      'Uang tunai yang dihitung di laci kasir saat menutup shift. Aplikasi membandingkannya dengan catatan penjualan untuk mencari selisih.',
  },
  {
    term: 'Kasbon',
    aka: 'Bayar nanti',
    meaning: 'Penjualan yang belum dibayar penuh. Sisa yang belum dibayar menjadi piutang.',
  },
  {
    term: 'Laba rugi',
    aka: 'Untung rugi',
    meaning:
      'Hasil penjualan dikurangi modal barang terjual dan semua biaya. Hasilnya positif berarti untung, negatif berarti rugi.',
  },
  {
    term: 'Modal awal',
    aka: 'Ekuitas awal',
    meaning:
      'Harta usaha saat mulai memakai PeKa dikurangi utangnya, yaitu bagian usaha yang benar-benar milik pemilik. Sesudah itu, modal berubah karena laba atau rugi, setoran pemilik, dan uang yang diambil pemilik.',
    example: 'Uang Rp3,5 juta, stok Rp180 ribu, gerobak Rp2,4 juta, utang Rp1,2 juta: modal awal Rp4,88 juta.',
  },
  {
    term: 'Modal penuh',
    meaning:
      'Modal bahan ditambah bagian biaya lain dan bagi hasil petugas untuk satu porsi. Harga jual di bawah modal penuh berarti setiap penjualan sebenarnya rugi, walau terlihat untung dari modal bahannya saja.',
    example: 'Bahan Rp6.000 ditambah biaya lain Rp2.500, jadi modal penuh Rp8.500 untuk kopi seharga Rp18.000.',
  },
  {
    term: 'Modal barang terjual',
    aka: 'HPP (Harga Pokok Penjualan)',
    meaning:
      'Biaya bahan atau barang untuk setiap produk yang terjual. Harga jual dikurangi modal ini adalah untung kotor.',
    example: 'Kopi susu dijual Rp18.000, bahannya Rp6.000. Modalnya Rp6.000, untung kotornya Rp12.000.',
  },
  {
    term: 'Neraca',
    aka: 'Harta, utang, dan modal',
    meaning:
      'Gambaran keadaan usaha pada satu saat: apa yang dimiliki (uang, stok, alat), apa yang masih harus dibayar (utang), dan sisanya milik pemilik (modal).',
  },
  {
    term: 'Pesanan',
    meaning:
      'Barang atau jasa yang diserahkan nanti, misalnya dimsum, kue, katering, atau rias pengantin. Bisa dibayar lunas di depan, dengan uang muka, atau saat diambil. Dicatat di Kasir dengan menyalakan Diserahkan Nanti dan mengisi tanggal ambil. Layar Pesanan menampilkan pesanan per tanggal dan bahan yang perlu disiapkan.',
  },
  {
    term: 'Penitip',
    aka: 'Konsinyasi',
    meaning:
      'Orang yang menitipkan barangnya untuk dijual di usaha Anda. Uang hasil jualannya masih menjadi utang sampai diserahkan ke penitip.',
  },
  {
    term: 'Penyusutan',
    meaning:
      'Nilai alat usaha yang berkurang setiap bulan karena dipakai. Dicatat sebagai biaya bulanan supaya pembelian alat besar tidak membuat satu bulan terlihat rugi besar.',
  },
  {
    term: 'Pinjaman',
    aka: 'KUR, pinjaman koperasi atau keluarga',
    meaning:
      'Uang yang wajib dikembalikan. Dicatat sebagai utang, bukan modal dan bukan pendapatan. Setiap cicilan dipisah: pokok mengurangi utang, bunga menjadi beban yang mengurangi laba.',
    example: 'Cicilan Rp1.639.000 terdiri dari pokok Rp1.389.000 dan bunga Rp250.000. Hanya Rp250.000 yang mengurangi laba.',
  },
  {
    term: 'Potongan harga',
    aka: 'Diskon',
    meaning:
      'Pengurang penjualan, bukan biaya. Laporan menampilkan penjualan kotor, total potongan (dirinci per promo dan harga karyawan), lalu penjualan bersih. Modal barang tetap dihitung penuh, termasuk untuk barang atau perawatan yang digratiskan. Promo yang sering dipakai bisa disimpan di Pengaturan, Diskon dan Promo.',
    example: 'Kopi Rp20.000 dengan Promo Pelajar 10 persen: penjualan kotor Rp20.000, potongan Rp2.000, penjualan bersih Rp18.000.',
  },
  {
    term: 'Prive',
    aka: 'Ambil uang untuk pribadi',
    meaning:
      'Uang usaha yang diambil pemilik untuk keperluan pribadi atau keluarga. Prive bukan biaya usaha, jadi tidak mengurangi laba, tetapi mengurangi modal usaha.',
  },
  {
    term: 'Produksi',
    meaning:
      'Membuat racikan atau barang lebih dulu, sebelum ada pembeli. Misalnya susu cream untuk acara, atau kopi botol untuk pesanan. Bahannya berkurang saat produksi dicatat, dan hasilnya punya stok sendiri. Produksi tidak mengubah laba; laba baru terjadi saat hasilnya terjual atau terbuang. Dicatat lewat tombol Catat Produksi di tab Stok.',
  },
  {
    term: 'Piutang',
    meaning: 'Uang yang masih harus dibayar pelanggan ke usaha Anda.',
  },
  {
    term: 'Selisih kas laci',
    meaning:
      'Beda antara uang yang dihitung di laci dan catatan saat tutup shift. Kekurangan dicatat sebagai beban, kelebihan sebagai pendapatan lain, supaya saldo laci di aplikasi sama dengan uang sebenarnya.',
  },
  {
    term: 'Setoran modal',
    aka: 'Modal pemilik',
    meaning:
      'Uang pribadi pemilik yang dimasukkan ke usaha. Menambah modal usaha, tetapi bukan laba, karena tidak berasal dari jualan.',
  },
  {
    term: 'Saldo awal',
    meaning:
      'Catatan uang, stok, alat, piutang, utang, dan pinjaman yang sudah ada saat usaha mulai memakai PeKa. Saldo awal bukan penjualan dan bukan biaya, jadi tidak mengubah laba. Diisi di Pengaturan, Saldo Awal.',
  },
  {
    term: 'SAK EMKM',
    meaning:
      'Standar Akuntansi Keuangan untuk Entitas Mikro, Kecil, dan Menengah dari Ikatan Akuntan Indonesia. Laporan PeKa disusun mengikuti standar ini, jadi bisa dibaca bank atau pendamping usaha.',
  },
  {
    term: 'Shift',
    meaning:
      'Satu masa kerja kasir, dari membuka laci dengan modal kembalian sampai menutupnya dan menghitung uang.',
  },
  {
    term: 'Titik impas',
    aka: 'Break even point',
    meaning:
      'Omzet sebulan yang pas menutup semua biaya, tidak untung dan tidak rugi. Penjualan di atas titik impas barulah menjadi untung.',
    example: 'Bila titik impas 380 gelas sebulan, gelas ke-381 dan seterusnya yang menghasilkan untung.',
  },
  {
    term: 'Uang muka pesanan',
    aka: 'Pendapatan diterima di muka',
    meaning:
      'Uang yang dibayar pelanggan untuk barang atau jasa yang baru diserahkan nanti. Selama belum diserahkan, uang itu masih titipan pelanggan, jadi dicatat sebagai utang, bukan penjualan. Penjualan baru dihitung saat pesanan ditandai sudah diserahkan.',
    example: 'Rias pengantin Rp3,5 juta dengan uang muka Rp1 juta untuk acara bulan depan: bulan ini tercatat utang Rp1 juta, bulan depan tercatat penjualan Rp3,5 juta.',
  },
  {
    term: 'Untung dari harga jual',
    aka: 'Margin, berbeda dengan markup',
    meaning:
      'Untung 30 persen dari harga jual berarti dari setiap Rp10.000 yang dibayar pembeli, Rp3.000 adalah untung. Ini berbeda dengan menaikkan modal 30 persen (markup), yang hasilnya lebih kecil. Panduan Hitung Harga Jual menanyakan untung dalam rupiah atau persen dari harga jual supaya tidak tertukar.',
    example: 'Modal Rp7.000. Untung 30% dari harga jual: harga Rp10.000. Modal dinaikkan 30%: harga Rp9.100.',
  },
  {
    term: 'Upah pemilik',
    meaning:
      'Bayaran yang pantas untuk tenaga pemilik sendiri. Sering lupa dihitung, sehingga usaha terlihat untung padahal pemiliknya bekerja dengan upah di bawah wajar.',
  },
  {
    term: 'Utang',
    meaning: 'Uang yang masih harus dibayar usaha Anda, misalnya ke pemasok atau penitip.',
  },
];
