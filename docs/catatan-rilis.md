# Catatan Rilis PeKa

## Versi 1.5.1

Masukan dari pengguna: diskon per produk, istilah Produk, dan kolom yang tidak lagi tertutup keyboard.

### Kasir

- Diskon bisa diberikan untuk satu produk saja, dalam rupiah per barang atau persen. Buka Pilihan pada produk di keranjang, lalu pilih Beri diskon produk ini. Diskon nota atau promo tetap bisa dipakai bersamaan, dan dihitung dari harga setelah diskon produk.
- Diskon rupiah yang diketik dengan titik, misalnya 5.000, kini dibaca lima ribu rupiah.
- Jendela Buka Shift, Tutup Shift, dan pengaturan produk di keranjang bisa digulir, jadi kolom paling atas tetap terlihat saat keyboard muncul atau huruf diperbesar.
- Bilah tab di bawah disembunyikan saat keyboard muncul, supaya tidak menutupi kolom yang sedang diisi.
- Pesanan dengan uang muka kini bisa dicatat lewat Tunai, QRIS, atau Transfer. Nyalakan Diserahkan nanti, lalu ketik uang yang diterima sekarang. Sisanya dibayar saat pesanan diambil. Dulu uang muka hanya bisa lewat Bayar Nanti.
- Uang diterima yang sudah diketik tidak lagi berubah sendiri saat diskon diubah. Yang dihitung ulang hanya kembalian atau sisa tagihan.
- Diskon per produk tidak lagi membuat kembalian palsu saat jendela bayar dibuka.
- Uang muka lewat QRIS, Transfer, atau Bayar Nanti yang melebihi total ditolak dengan pesan yang jelas, karena kelebihannya tidak bisa dikembalikan dari laci.
- Setelah pesanan disimpan, PeKa menjelaskan bahwa uangnya dicatat sebagai titipan pelanggan, dan penjualan dihitung saat pesanan diserahkan.
- Penjualan yang lupa dicatat bisa diberi tanggal kemarin atau tanggal lain di jendela bayar. Nota masuk laporan tanggal itu, tidak dihitung di laci shift sekarang, dan tetap tampil di Riwayat Nota hari ini dengan waktu pencatatannya.
- Riwayat Nota menampilkan catatan transaksi, dan kembali ke 50 nota terbaru saat berganti Hari Ini dan Semua.
- Produk dengan jumlah minimal, misalnya laundry minimal 3 kg, langsung masuk keranjang sebesar minimalnya. Pembayaran ditolak dengan pesan jelas bila jumlahnya dikurangi di bawah minimal.
- Pesanan yang semuanya jasa memakai kata dijadwalkan dan Jadwal, bukan diambil, di Kasir, struk, Pesanan, dan pengingat.
- Bayar Nanti tidak bisa disimpan tanpa nama pelanggan, supaya jelas siapa yang belum membayar. Pesannya tampil di kolom nama.

### Keamanan data

- Kirim ke Spreadsheet tidak lagi mengosongkan cadangan lama lebih dulu. Bila kiriman terputus di tengah jalan, cadangan sebelumnya tetap utuh.
- Kiriman cadangan otomatis diantre satu per satu, jadi dua kiriman berdekatan tidak lagi saling menimpa.
- Kirim otomatis ke Spreadsheet tidak lagi berjalan setiap transaksi. Transaksi dalam semenit digabung jadi satu kiriman, dan yang masih menunggu langsung dikirim saat PeKa ditinggalkan. Kasir lebih ringan dan kuota internet lebih hemat.
- Laporan di tab Keuangan tidak dihitung ulang saat tab itu tidak sedang dibuka.
- Tugas latar pengingat hanya membaca data, jadi simpanan berikutnya tidak lagi menulis ulang ribuan catatan.
- Penyimpanan data, pengaturan, dan kirim ke Spreadsheet berjalan sekali per perubahan, tidak bisa terulang dua kali oleh React.
- Tarik Data Terbaru memeriksa cadangan utuh sebelum mengganti data di HP, lalu meminta konfirmasi dengan ringkasan isinya: jumlah nota dan waktu catatan terakhir.
- Bila ada catatan yang rusak di HP, PeKa melewatinya dan tetap memuat catatan lainnya, lalu memberi tahu. Dulu satu catatan rusak membuat PeKa tampil seperti baru dipasang.
- Bila data gagal disimpan, misalnya karena memori HP penuh, PeKa menampilkan pesan yang tetap terlihat dan mencoba menyimpan lagi otomatis.

### Angka yang lebih tepat

- Barang jadi yang rusak, tumpah, atau terbuang bisa dicatat dari tab Produk: Pilihan, Catat rusak, tumpah, atau terbuang. Modalnya mengurangi laba.
- Mengubah stok barang jadi lewat Ubah Produk kini dihitung seperti hitung ulang stok: kekurangannya menjadi kerugian, jadi laba tidak lagi terlalu besar dan neraca tetap cocok.
- Angka bertitik dibaca sama di semua kolom: 5.000 adalah lima ribu, 1.500.000 adalah satu setengah juta. Koma tetap desimal, misalnya 2,5.
- Pesanan yang dibayar tunai dengan kembalian kini mencatat uang muka sebesar uang yang benar-benar masuk.
- Laba per Tempat hanya tampil bila usaha punya lebih dari satu tempat, dan disebut laba tempat sebelum biaya umum.
- Saldo awal dengan harga bahan atau modal barang yang dikosongkan kini memakai modal yang sudah tercatat, jadi modal awal tidak lagi berselisih dengan neraca.
- Belanja saat stok minus, karena barang terjual lebih dulu sebelum dicatat belanjanya, kini menghitung modal rata-rata dengan benar.
- Saldo Awal punya isian uang muka dari pelanggan, untuk pesanan atau layanan yang dibayar sebelum memakai PeKa. Saat diserahkan, sisa tagihan notanya bisa dipotong dari uang muka itu lewat Pilihan di Keuangan, tanpa uang masuk lagi.
- Biaya yang belum dibayar kini mengikuti pilihan Dibayar untuk berapa bulan, jadi sewa setahun yang dibayar belakangan dibebankan rata per bulan.
- Belanja bahan dengan harga kosong kini ditanyakan dulu, apakah barangnya memang gratis. Jumlah yang kosong tidak lagi dianggap satu.
- Nama acara dicocokkan tanpa membedakan huruf besar kecil dan spasi, jadi semua nota acara masuk ke laba acara itu.
- Di arus kas, uang yang dikembalikan ke pelanggan karena nota atau pesanan batal tampil di baris sendiri, terpisah dari belanja dan biaya.

### Produk terlaris

- Tab Keuangan, Untung Rugi, punya Produk Terlaris untuk periode dan unit yang dipilih: jumlah terjual, penjualan bersih, dan laba kotor setiap produk, bisa diurutkan menurut penjualan, jumlah, atau laba. Jatah gratis karyawan disebut terpisah.
- Di bawahnya, Pilihan yang Terjual, misalnya berapa kali ukuran Besar atau extra shot dipilih, dan tambahan penjualannya.

### Pilihan produk

- Ubah Produk punya Pilihan produk: kelompok seperti Ukuran (wajib pilih satu) atau Tambahan (boleh beberapa). Setiap pilihan boleh menambah atau mengurangi harga, dan menambah atau mengurangi bahan per satuan, misalnya Besar +Rp5.000 dengan susu 50 ml lebih banyak, Extra shot +Rp5.000 dengan 18 gram biji kopi, atau Susu oat +Rp7.000 yang mengganti susu UHT.
- Di Kasir, satu ketukan memakai pilihan bawaan, yaitu pilihan pertama kelompok wajib. Pilihan lain diatur lewat Pilihan produk di keranjang; harganya tertulis di setiap pilihan.
- Jasa bisa punya lama kerja per pilihan, misalnya pijat 60 dan 90 menit, untuk membagi biaya lain di Hitung Harga.
- Yang Perlu Disiapkan untuk pesanan ikut menghitung bahan dari pilihan, misalnya extra shot.
- Stok bahan dan modal mengikuti pilihan, termasuk saat pesanan diserahkan belakangan. Bagi hasil petugas dihitung dari harga akhir. Pilihan yang dibeli tersimpan di nota dan tercetak di struk.

### Harga grosir

- Ubah Produk punya Harga grosir: harga per satuan turun bila beli banyak, misalnya mulai 10 botol Rp3.500 dan mulai 24 botol Rp3.000. Kasir memakainya otomatis dari jumlah produk itu di seluruh keranjang, dan jendela bayar menuliskan harga grosir yang dipakai.
- Harga grosir tidak berlaku untuk baris per kemasan, harga karyawan, dan jatah gratis, yang punya harga sendiri.

### Biaya lain dan permintaan cepat

- Jendela bayar punya tombol Tambah Biaya Lain, untuk ongkos jalan, ongkos kirim, atau biaya bungkus. Biaya baru cukup diisi nama, harga, dan apakah uangnya untuk usaha atau dibagi ke petugas, lalu lain kali tinggal dipilih. Biaya lain tercatat sebagai baris sendiri di struk dan laporan, tanpa stok dan tanpa modal, dan tidak muncul di daftar produk Kasir.
- Ubah Produk punya Permintaan cepat, misalnya kurang gula, kurang es, atau tanpa es. Di keranjang, kasir tinggal memilihnya lewat Pilihan, tanpa mengetik. Permintaan tercetak di struk dan tampil di Riwayat Nota dan Pesanan. Harga, stok, dan modal tidak berubah.
- Satu produk bisa punya beberapa baris di keranjang, misalnya 6 Kopsuren kurang gula dan 4 biasa. Buka Pilihan, Pilih permintaan, pilih kurang gula, lalu isi Untuk berapa gelas. Sisanya tetap seperti sebelumnya. Mengetuk kartu produk tetap menambah ke baris biasa.
- Kolom jumlah di pengaturan produk keranjang punya tombol Kurangi dan Tambah, jadi tidak harus mengetik. Baris yang menjadi sama persis digabung lagi. Kartu produk dan TalkBack menyebut isi setiap baris.
- Jatah gratis karyawan tidak terpakai dua kali bila produknya ada di dua baris.

### Jumlah yang bisa diketik di Kasir

- Jumlah produk di keranjang bisa diketik lewat Pilihan, Ketik jumlah. Tidak perlu lagi mengetuk tambah 24 kali untuk 25 porsi.
- Produk dengan satuan ukur, misalnya kg, meter, atau jam, boleh pecahan, misalnya laundry 2,5 kg. Saat pertama dimasukkan ke keranjang, PeKa langsung meminta jumlahnya.
- Ubah Produk punya isian Paling sedikit ditagih, misalnya laundry minimal 3 kg. Bila kurang, Kasir menagih jumlah minimal dan mencatat jumlah sebenarnya di catatan nota.
- Bahan resep ikut dikali jumlahnya, misalnya deterjen 30 ml per kg untuk cucian 2,5 kg.
- Barang jadi bisa punya harga per kemasan, misalnya air mineral per botol Rp4.000 dan per dus isi 24 Rp85.000. Atur di Ubah Produk, Harga per kemasan, lalu di Kasir pilih lewat Pilihan, Ketik jumlah. Stok berkurang sesuai isi kemasan.

### Stok habis

- Saat penjualan membuat stok bahan atau barang menjadi minus, Kasir memberi tahu sekali, misalnya Stok susu tercatat habis, nanti periksa stok. Penjualan tetap dicatat.
- Pemilik bisa memilih Tolak penjualan bila bahan habis di tab Stok. Bawaannya mati.
- Di tab Stok, stok minus ditandai minus, perlu diperiksa, dan ikut masuk pengingat harian.
- Kartu produk di Kasir menulis perkiraan sisa, misalnya Cukup sekitar 65 gelas, dihitung dari stok bahan dengan cara yang sama seperti pemotongan stok. Bila tinggal sedikit, TalkBack ikut membacakannya bersama bahan yang hampir habis.
- Saat shift acara dengan stok dari stan, perkiraan dan pemotongan bahan hanya dari stok di stan. Bahan yang habis di stan dicatat minus di stan, tidak diam-diam diambil dari gudang.
- Stok produk jadi ditulis dengan satuan dan kemasannya, misalnya 2 dus dan 5 botol. Saat acara ditandai semua tempat, karena stok produk jadi belum dipisah per tempat.
- Produk jadi yang tercatat habis tetap bisa dijual, lalu diberi tahu saat bayar, sama seperti bahan. Penjualan ditolak hanya bila Tolak penjualan bila bahan habis dinyalakan.

### Satuan bertingkat, tahap pertama

- Satuan baku dikenali otomatis: gram, ons, kilogram, mililiter, dan liter. Bahan bersatuan gram bisa dibelanjakan dalam kilogram tanpa mengisi konversi.
- Belanja bisa dalam kemasan apa pun, misalnya dus, karung, atau pak. Kemasan baru cukup diisi sekali saat belanja, misalnya 1 karung berisi 50 kilogram, lalu diingat. Satuan beli yang sudah ada tetap dipakai sebagai kemasan.
- Sebelum disimpan, PeKa membacakan ringkasannya, misalnya 3 dus sama dengan 72 botol, harga per botol Rp3.500.
- Bila harga per satuan jauh berbeda dari biasanya, PeKa bertanya apakah satuannya sudah benar.
- Hitung Ulang Stok, Pindah Stok, dan Batas Menipis bisa diisi dalam satuan mana pun. Bahan berkemasan dihitung ulang beberapa tingkat sekaligus, misalnya 2 dus dan 5 botol, atau 1 karung dan 12,5 kg, dengan isian awal sesuai stok tercatat.
- Stok ditampilkan dalam satuan yang mudah dibaca, misalnya 1,97 kg, 2 dus dan 5 botol, atau 1 karung dan 12,5 kg. Pembaca layar membacakan satuannya lengkap, misalnya kilogram dan mililiter.
- Bahan baru dengan satuan baku sekeluarga, misalnya kg dan gram, tidak perlu diisi angka konversinya.
- Resep, Catat Produksi, Catat Rusak, dan stok di Saldo Awal juga bisa diisi dalam satuan mana pun. Contohnya resep 0,5 kg tepung, yang disimpan sebagai 500 gram.
- Kemasan bisa diatur dari Pilihan bahan, Atur Kemasan: tambah, ubah isi, atau hapus. Stok tidak berubah, karena kemasan hanya cara menulis jumlah.

### Catat Uang Keluar

- Ada jenis baru Belanja Bahan Harian, untuk belanja pasar yang langsung habis dan tidak dicatat stoknya. Langsung mengurangi laba hari itu.
- Tidak ada lagi jenis yang terpilih sejak awal. Dulu Sewa Tempat sudah terpilih, sehingga bensin bisa tercatat sebagai sewa. Sekarang PeKa meminta memilih dulu.
- Pilihan Unit Usaha hanya muncul bila usaha punya lebih dari satu unit, jadi formulirnya lebih pendek.

### Pesanan, produksi, dan uang pribadi

- Pesanan yang diambil sambil dilunasi cukup satu langkah: Pilihan pesanan, Serahkan dan terima pelunasan.
- Layar Pesanan punya tombol Buat Pesanan. Kasir terbuka dalam mode pesanan: setiap nota otomatis dicatat sebagai pesanan sampai Selesai Mencatat Pesanan ditekan. Tanggal ambil terakhir dipakai lagi untuk pesanan berikutnya.
- Racikan yang dibuat lebih dulu, misalnya kopi botol untuk pesanan, bisa dijadikan barang buatan sendiri langsung dari Catat Produksi. Resepnya tetap.
- Penjelasan jenis produk diperjelas: racikan dibuat saat dipesan, produk jadi punya stok sendiri, termasuk yang dibuat lebih dulu.
- Belanja dan uang keluar bisa dibayar dengan Uang Pribadi. PeKa mencatatnya sebagai setoran modal, jadi saldo dompet tidak minus dan modal usaha benar.

### Perbaikan lain

- Kosongkan Keranjang meminta konfirmasi dulu, supaya keranjang tidak hilang karena salah ketuk.
- Tempat baru di Buka Shift bawaannya Lokasi tetap, bukan Acara.
- Riwayat Nota tidak lagi berhenti di 100 nota. Total penjualan dihitung dari semua nota, dan nota lama bisa ditampilkan lewat Tampilkan Lagi.
- Pindah stok menyebut jumlah yang benar-benar dipindah, dan memberi tahu bila stok asal kosong.
- Pesan di dalam lembar kini tampil di lembar itu sendiri, jadi pengguna awas juga melihat pesan gagal, misalnya di Catat Produksi.
- Mode privasi notifikasi kini juga menyembunyikan nama pelanggan. Namanya menjadi Sembunyikan rupiah dan nama pelanggan.
- Uang keluar yang membuat saldo dompet minus ditanyakan dulu, dengan saran mencatat setoran modal bila memakai uang pribadi.
- Bahan baru tanpa batas aman tidak lagi langsung ditandai menipis. Stok minus tetap diperingatkan.
- Label tab bawah tidak lebih kecil dari ukuran 15.
- Huruf beraksen tercetak sebagai huruf dasarnya di struk, dan emoji dibuang, jadi tidak ada lagi tanda tanya.
- Tombol kembali dibacakan Kembali, bukan Navigate up.
- Di konfirmasi Batalkan Nota, Batalkan Pesanan, dan Batalkan Pencairan, tombol untuk tidak melanjutkan kini bertuliskan Tidak Jadi, supaya tidak tertukar dengan tombol pembatalannya. Konfirmasi lain tetap memakai Batal.
- Angka sangat besar dibacakan dengan miliar dan triliun.
- Satuan beli bawaan bahan baru kini kg, bukan kg (1.000 gram).
- Pilihan Lusa di pesanan menyebut harinya.
- Pengaturan yang rusak disalin dulu sebelum dikembalikan ke bawaan, dan PeKa memberi tahu.

### Ukuran aplikasi

- APK rilis hanya membawa isi untuk prosesor HP, jadi ukurannya kira-kira setengah dari sebelumnya.
- Rilis kini juga punya APK per jenis prosesor, sekitar 30 MB. Cek Pembaruan otomatis memilih APK yang cocok dengan HP, atau APK universal bila jenis prosesornya tidak diketahui.

### Data contoh

- Keenam usaha contoh berisi fitur baru supaya bisa langsung dicoba: pilihan produk dan permintaan cepat (Kedai Kopi, Laundry, Pijat, Salon, Bengkel), durasi sebagai pilihan (Pijat Tradisional, Facial), harga grosir dan harga per kemasan (Kedai Kopi, Toko Sembako, Bengkel), biaya lain seperti ongkos kirim dan ongkos jalan, jumlah minimal laundry, kemasan bahan, belanja bahan harian yang dibayar uang pribadi, dan satu penjualan yang lupa dicatat.

### Istilah

- Tab Menu kini bernama Produk, karena PeKa dipakai untuk berbagai usaha, bukan hanya makanan dan minuman.

## Versi 1.5.0

Diskon dan promo, pengingat di HP, dan pencatatan yang lebih luwes untuk kejadian yang tidak berurutan.

PeKa masih dalam masa beta: tampilan dan cara pakainya masih bisa berubah. Pembaruan kecil akan terbit sebagai 1.5.1, 1.5.2, dan seterusnya.

### Notifikasi dan pengingat

- Pengingat di HP, tetap muncul walau PeKa ditutup: pesanan hari ini, besok, yang terlambat, dan yang perlu dikonfirmasi; acara besok; stok menipis; batas simpan hasil produksi; piutang dan utang setiap Senin; cadangan data setiap tanggal 1.
- Jam pengingat harian dipilih sendiri. Pengingat shift belum ditutup, belum ada penjualan, dan ringkasan hari ini memakai jam pilihan sendiri, dan boleh dimatikan.
- Angka rupiah bisa disembunyikan dari notifikasi di layar kunci.
- Pemberitahuan versi baru PeKa, juga saat aplikasi tidak dibuka. Kotak Pembaruan kini menampilkan Apa yang Baru sebelum memperbarui.
- Atur semuanya di Pengaturan, Notifikasi dan Pengingat.

### Pencatatan yang tidak berurutan

- Pesanan yang diterima saat shift acara bisa dicatat untuk tempat tetap. Bawaannya tempat tetap, jadi pesanan dari luar acara tidak menambah laba acara, dan stoknya diambil dari gudang.
- Catat Uang Masuk dan Keluar punya Tanggal Kejadian: hari ini, kemarin, atau tanggal lain. Catatan masuk ke laporan tanggal itu, dan Buku Kas tetap menampilkan kapan catatan itu dibuat.
- Biaya yang belum dibayar, misalnya kabel yang dipesan dan dibayar saat datang, bisa dicatat sebagai utang. Biayanya langsung masuk laba rugi dan laba acara, sedangkan uangnya keluar saat dilunasi.
- Utang bisa dilunasi dari dompet mana pun lewat tombol Pilihan.

### Diskon dan promo

- Diskon di Kasir bisa dalam persen atau rupiah, dan boleh diberi nama.
- Promo yang sering dipakai bisa disimpan di Pengaturan, Diskon dan Promo, lalu tinggal dipilih di Kasir. Promo bisa berlaku untuk semua menu atau menu tertentu, dengan potongan paling banyak per nota.
- Laporan Keuangan merinci potongan per promo. Nama promo ikut tercetak di struk.
- Diskon untuk menu tertentu hanya mengurangi penjualan dan bagi hasil menu itu, termasuk di laporan per unit.
- Pemilik memilih cara bagi hasil terapis atau barista saat ada diskon: dari harga normal (bawaan, diskon ditanggung usaha) atau dari uang yang diterima. Pilihannya di Diskon dan Promo.
- Data contoh berisi beberapa promo, termasuk Gratis Member.

### Perbaikan

- Menambah dan mengurangi barang di Kasir tidak lagi menimbulkan galat tersembunyi, dan bunyi serta pengumumannya tidak terulang.

## Versi 1.4.0

Pembaruan besar sejak versi 1.1.0. Catat dengan peka, usaha jadi terbaca.

### Tampilan dan kemudahan

- Tampilan baru mengikuti infiApp: huruf Atkinson Hyperlegible, kontras tinggi, tab bawah dengan ikon dan teks.
- Lebih cepat dan tidak membaca dua kali dengan TalkBack maupun Jieshuo.
- Tindakan untuk tiap barang: ketuk barisnya, atau tekan tombol Pilihan.
- Suara transaksi baru, dan suara tidak lagi memindahkan TalkBack ke speaker HP.
- Daftar panjang seperti Riwayat Stok dan Buku Kas tidak lagi membuat aplikasi macet.

### Pembukuan

- Saldo awal untuk usaha yang sudah berjalan, dengan versi singkat untuk pemula.
- Setiap angka di laporan bisa dibuka rinciannya sampai catatan asalnya.
- Foto nota atau kuitansi bisa dilampirkan di catatan uang.
- Pesanan dengan uang muka, pinjaman, hibah, biaya lain, dan penyusutan alat.
- Pemeriksaan persamaan modal.

### Kasir, stok, dan produksi

- Nama pembeli di struk, harga karyawan, dan jatah gratis karyawan.
- Catat Produksi: racikan dan barang buatan sendiri, misalnya kopi botol, dibuat lebih dulu dengan stok dan modal sendiri.
- Batas simpan hasil produksi, diisi sendiri, dengan peringatan bila sudah lewat.
- Stok dihitung dari catatan mutasi, sebagai persiapan memakai beberapa HP.
- Batas stok menipis bisa diatur per bahan.
- Kolom uang tidak lagi terisi angka contoh, jadi tidak ada angka karangan yang ikut tersimpan.

### Pesanan

- Pesanan bisa dicatat dengan cara bayar apa pun: lunas di depan, uang muka, atau bayar saat diambil.
- Tanggal dan jam ambil atau kirim, serta alamat atau catatan. Tanggal ambil ikut tercetak di struk.
- Layar Pesanan dari Kasir: pesanan dikelompokkan Terlambat, Hari Ini, Besok, 7 Hari ke Depan, lalu per bulan, cocok juga untuk pesanan jasa berbulan-bulan ke depan. Pilihannya: Serahkan, Terima Pelunasan, Kirim Pengingat lewat WhatsApp, Ubah Jadwal, dan Batalkan.
- Pesanan yang tinggal 7 hari lagi dan belum lunas ditandai Perlu Dikonfirmasi.
- Yang Perlu Disiapkan: jumlah yang harus dibuat dan bahan yang kurang untuk pesanan hari ini, besok, lusa, atau 7 hari ke depan.
- Nomor WhatsApp dengan spasi atau tanda strip sekarang bisa dipakai untuk kirim struk dan pengingat.

### Tempat dan acara

- Lokasi tetap dan acara dibedakan, termasuk acara beberapa hari.
- Laba per tempat, dan Bagi Hasil Acara menurut beban kerja.
- Sisa barang rusak atau dibuang bisa dibebankan ke acara.

### Bantu Hitung

- Panduan harga jual untuk pemula.
- Panduan gaji karyawan dengan data BPS per provinsi.

### Lainnya

- Tiket Bantuan untuk melaporkan masalah tanpa mengirim data usaha.
- Enam contoh usaha untuk mencoba.
- Halaman Tentang: PeKa lahir dari kebutuhan teman-teman KMH, bersama InfiArtt.
