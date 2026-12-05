# Rencana Kerja PeKa

Daftar pekerjaan yang sudah disepakati tetapi belum dikerjakan. Yang sudah selesai dicatat di catatan-rilis.md.

## Berikutnya

### Setelah uji persona selesai

1. **Satuan stok bertingkat.** Ditemukan Aswar saat mencoba di HP, 5 Desember 2026. Rancangan ini disusun dari riset aplikasi sejenis, yang ringkasannya ada di docs/riset/satuan-stok.md.
   - **Tahap 1 selesai 5 Desember 2026 (1.5.1):** mesin satuan, satuan baku otomatis, kemasan per bahan yang diisi saat belanja, tampilan stok campuran yang dibacakan lengkap, kalimat pratinjau, peringatan salah satuan, dan pilihan satuan di Belanja, Hitung Ulang Stok, Pindah Stok, dan Batas Menipis. Belum dicoba di HP.
   - **Tahap 2 selesai 5 Desember 2026:** pilihan satuan di resep, produksi, saldo awal, dan catat rusak, serta Atur Kemasan dari Pilihan bahan. Hitung ulang stok beberapa tingkat dalam satu baris juga selesai.
   - **Tahap 3:** jumlah yang bisa diketik dan pecahan di Kasir, serta jumlah minimal ditagih, selesai 5 Desember 2026. Harga jual per kemasan juga selesai.
   - **Menunggu data dari Aswar:** jembatan berat ke hitungan untuk telur, bawang, dan cabai. Aswar sedang mengumpulkan cara teman-teman menghitungnya.
   - **Satu satuan dasar per bahan,** dipakai untuk menyimpan stok dan resep. Data lama dan laporan tidak berubah. Cara memilihnya bisa dijelaskan dalam satu kalimat: pilih satuan yang paling sering dipakai untuk menghitung sisa barang.
   - **Satuan baku dikenali otomatis:** gram, ons (100 gram), dan kg; ml dan liter. Kuintal dan ton dikenali bila diketik, tetapi tidak muncul di daftar pilihan utama supaya daftarnya pendek untuk pembaca layar.
   - **Kemasan diatur per bahan,** misalnya botol, pak isi 6, dan dus isi 4 pak, atau karung isi 50 kg. Ditanyakan sekali saat pertama belanja dalam kemasan itu, lalu diingat. Paling banyak tiga tingkat kemasan. Kemasan yang sama dengan isi berbeda diberi nama berbeda, misalnya "karung 25 kg".
   - **Satuan hitungan tanpa berat,** misalnya ikat, ekor, dan butir, untuk barang yang tidak perlu ditimbang.
   - **Jembatan berat ke hitungan ditanyakan dalam bahasa pedagang:** "1 kilo tadi dapat berapa butir?", bukan "1 butir berapa gram?".
     - Telur dan ayam: satuan dasar butir, ekor, atau potong. Jumlahnya ditanyakan setiap kali belanja per kilo, dengan jawaban belanja terakhir sebagai saran.
     - Bawang dan cabai: stok tetap per berat (ons atau kg). Resep boleh memakai siung atau biji dengan satu angka perkiraan per ons, ditandai sebagai perkiraan.
     - Ayam per ekor yang dipotong: "1 ekor jadi 8 potong", hitungan ke hitungan.
     - Belum terbukti di aplikasi lain. Sebelum dibuat, tanyakan dulu ke beberapa pengguna bagaimana mereka biasa menghitung telur, bawang, dan cabai.
   - **Stok ditampilkan dalam satuan yang mudah dibaca,** termasuk campuran: "1,97 kg", "2 dus dan 5 botol", "1 karung dan 12,5 kg". Desimal paling banyak dua angka. Untuk TalkBack, satuan dibacakan dengan kata lengkap, misalnya "kilogram" dan "mililiter".
   - **Setiap kolom jumlah punya pilihan satuan:** belanja, hitung ulang stok, pindah stok, batas menipis, sisa barang, produksi, saldo awal, dan resep. Hitung ulang stok menerima beberapa tingkat dalam satu baris, misalnya "2 karung dan 10 kilo".
   - **Kalimat pratinjau dibacakan sebelum disimpan,** misalnya "1 karung berisi 50 kilogram. Harga per kilogram Rp12.400."
   - **Peringatan salah satuan:** bila harga per satuan jauh berbeda dari belanja sebelumnya, PeKa bertanya apakah satuannya sudah benar.
   - **Bahan tanpa konversi tidak boleh diam-diam bermodal nol.** PeKa memberi tahu dan menawarkan mengisi angkanya saat itu juga.
   - **Konversi boleh diubah setelah ada transaksi,** dengan penjelasan apakah berlaku mulai sekarang saja.
   - **Angka disimpan dengan presisi cukup** dan dibulatkan hanya saat ditampilkan.
   - **Uji khusus:** retur, pembatalan, diskon, dan jumlah desimal pada barang berkemasan. Di aplikasi lain bagian inilah yang paling sering bermasalah.
   - **Bersama satuan jual:**
     - Setiap produk dan jasa punya satuan jual, misalnya per kg, per meter, per jam, atau per sesi. Jumlah bisa diketik, termasuk desimal, di Kasir. Ini juga menyelesaikan keluhan mengetuk tambah berkali-kali.
     - Resep jasa dikali jumlahnya, misalnya deterjen 30 ml per kg dikali 2,8 kg.
     - Laundry punya pilihan berat minimum per layanan. Struk menulis berat nyata dan berat yang ditagih.
     - Harga jual per kemasan diisi sendiri, misalnya air mineral per botol dan per dus. Hitungan otomatis hanya sebagai saran. Barang bervarian tetap bisa punya harga per kemasan.
   - **Ditunda:** harga grosir per jumlah (harga turun bila beli banyak), varian durasi untuk pijat dan salon (sementara dibuat sebagai jasa terpisah), dan persentase susut seperti bawang dikupas atau tulang ayam.
2. **Stok minus diberitahukan.** Selesai 5 Desember 2026 (1.5.1), belum dicoba di HP. Menu dari resep tetap boleh dijual walau bahannya habis, karena penjualannya memang terjadi.
   - Kasir mendengar pesan sekali per bahan, misalnya "Bahan susu tercatat habis, nanti periksa stok".
   - Di tab Stok, stok minus ditandai "minus, perlu diperiksa", dengan pilihan catat belanja yang terlupa atau hitung ulang stok.
   - Stok minus ikut masuk pengingat harian.
   - Ada pilihan pemilik "Tolak penjualan bila bahan habis", yang bawaannya mati.
3. **Stok per tempat, dirancang bersama sistem akun dan sinkron.** Setiap tempat (gudang, outlet, acara) punya stok sendiri untuk bahan dan barang jadi, pindah stok antar tempat, dan setiap shift memotong stok tempatnya. Sementara itu (1.5.1), shift acara memotong bahan hanya dari stan, dan stok barang jadi di Kasir ditandai semua tempat.
   - Semula: **Stok barang jadi per tempat.** Contohnya bawa 20 botol ke stan bazar. Saat shift bazar, kasir mendengar sisa stok di stan, dan stok outlet tidak ikut terpotong.
4. **Perbaikan dari laporan uji.** Ringkasan gabungan dan usulan isi 1.5.1 ada di docs/uji/ringkasan-temuan.md. Folder docs/uji belum masuk repo selama repo masih publik, karena berisi kunci jawaban uji.
5. **Daftar periksa tampilan setiap rilis,** dicoba manusia di HP. Smoke test (typecheck, lint, dan semua tes) sudah berjalan otomatis setiap kali kode dikirim ke GitHub, sejak 5 Desember 2026. Uji dengan penguji Claude di emulator tidak lagi dipakai rutin.
6. **Build GitHub, untuk 1.5.1.** Batas waktu 90 menit dan APK rilis tanpa x86 sudah dipasang di build-android.yml, 5 Desember 2026. Ukuran APK baru dipastikan saat build rilis berikutnya.
   - Batas waktu dinaikkan dari 45 menit. Merakit APK rilis dan Dev Client sekaligus melewati batas itu, sehingga rilis 1.4.0 dan 1.5.0 sempat batal.
   - APK rilis tidak lagi membawa isi untuk prosesor x86 dan x86_64, yang hanya dipakai komputer dan emulator. Ukurannya turun dari 106 MB menjadi sekitar 55 MB. Dev Client tetap membawa x86 untuk emulator.
   - Satu APK per jenis prosesor, sekitar 30 MB, dengan pembaruan dalam aplikasi yang memilih APK yang cocok: dipasang 5 Desember 2026 (plugins/withAbiSplits.js dan expo-device). APK universal tetap diterbitkan lebih dulu untuk versi lama. Dev Client perlu dirakit ulang karena expo-device modul native.
7. **Pindah ke InfiArtt, bersama 1.5.2.** Diputuskan 5 Desember 2026: 1.5.1 terbit lebih dulu dengan identitas lama sebagai pembaruan biasa, dan pindah identitas digeser ke 1.5.2. Menunggu Rafli menyiapkan server build. Rinciannya ada di rancangan-sistem-akun.md, bagian Build aplikasi dan repo.
   - Repo kode pindah ke organisasi InfiArtt, lalu dijadikan privat dan memakai server build InfiArtt.
   - APK rilis diletakkan di repo publik terpisah, dan pembaruan dalam aplikasi diarahkan ke sana.
   - Keystore baru dan identitas aplikasi baru, usulannya com.infiartt.peka. 1.5.2 terpasang di samping PeKa lama, dan Aswar membagikan APK-nya sendiri.
   - Lisensi diganti dari MIT menjadi hak cipta penuh.

### Permintaan untuk sebagian gelas, pengganti Pisahkan 1

Usulan Aswar, disepakati 5 Desember 2026. Selesai 5 Desember 2026 (1.5.1), belum dicoba di HP.

- Tindakan "Pisahkan 1" di Pilihan keranjang dihapus. Kasir tidak perlu memahami konsep memisahkan baris.
- Saat memilih permintaan (Pilih permintaan dan catatan) pada baris berisi lebih dari 1, muncul kolom "Untuk berapa gelas?" dengan isian awal semua. Bila diganti, mis. 6 dari 10, PeKa memisahkan barisnya sendiri: 6 kurang gula dan 4 biasa.
- Kolom itu punya tombol tambah dan kurang di sampingnya (usulan Aswar), selain bisa diketik. Tombolnya minimal 48 x 48, berlabel lengkap untuk TalkBack, misalnya "Tambah satu gelas" dan "Kurangi satu gelas", dan angkanya diumumkan setiap berubah. Tidak bisa kurang dari 1 atau lebih dari isi baris.
- Kolom hanya muncul bila barisnya lebih dari 1 dan permintaannya diubah, jadi pesanan biasa tidak berubah.
- Penggabungan baris kembar tetap berjalan: bila sisanya kemudian diberi permintaan yang sama, semuanya kembali menjadi satu baris.
- Tombol tambah dan kurang yang sama sebaiknya juga dipakai di kolom jumlah lain yang sering diubah sedikit-sedikit, mis. Ketik jumlah di keranjang, supaya kasir tidak selalu harus mengetik.

### Pilihan Produk, tahap berikutnya

Selesai 5 Desember 2026 (1.5.1), belum dicoba di HP: kelompok pilih satu atau beberapa, harga dan bahan per pilihan, pilihan bawaan, stok, modal, bagi hasil, struk, dan pesanan. Lama kerja per pilihan, rincian pilihan terjual (bersama Produk Terlaris), dan bahan pilihan di Yang Perlu Disiapkan juga selesai.

Disepakati 5 Desember 2026. Satu mekanisme untuk ukuran, tambahan berharga, durasi jasa, dan permintaan. Permintaan cepat (tanpa harga dan bahan) sudah ada di 1.5.1 dengan bentuk data yang sama, jadi tahap ini tidak perlu mengubah data lama.

- Setiap produk boleh punya beberapa kelompok pilihan: pilih satu atau boleh beberapa, wajib atau tidak, dan setiap pilihan punya perubahan harga dan perubahan bahan (menambah, mengurangi, atau mengganti bahan).
- Contoh: Ukuran (sedang bawaan, besar +Rp5.000 dengan bahan lebih banyak), Tambahan (extra shot +Rp5.000 menambah biji kopi; susu oat +Rp7.000 mengganti susu UHT), Durasi pijat (60 menit dan 90 menit, masing-masing dengan lama kerja dan bahan).
- Di Kasir, satu ketukan tetap cukup karena pilihan bawaan langsung terpilih. TalkBack membacakan ringkasnya, misalnya Kopsuren, besar, extra shot, kurang gula, 28 ribu rupiah.
- Satu produk dengan pilihan berbeda menjadi baris terpisah di keranjang: sudah ada di 1.5.1 lewat Pisahkan 1. Nanti pilihan wajib (ukuran, durasi) langsung membuat baris sendiri.
- Stok, modal, dan bagi hasil mengikuti pilihan. Pilihan yang dibeli disimpan di nota, supaya nota lama tetap benar bila menu diubah. Laporan bisa merinci pilihan yang terjual.
- Pilihan tidak boleh mematikan fitur lain (kemasan, diskon, harga karyawan), berbeda dengan majoo.
- Produk lama yang dibuat terpisah (Pijat 60 Menit dan Pijat 90 Menit) tetap jalan; menggabungkannya boleh, tidak dipaksa.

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

**Saran usaha, dirancang bersama konsep UI dan UX.** Setiap saran dihitung dari catatan usaha itu sendiri, menyebut asal hitungannya, dan berupa saran, bukan perintah. Saran baru muncul bila catatannya cukup, dan jumlahnya dibatasi supaya pemula tidak bingung.
- Saran stok untuk dibawa ke bazar, dari penjualan bazar sebelumnya.
- Target jual supaya tidak rugi, per bazar (sewa stan dan bagi hasil panitia) dan per hari untuk outlet.
- Saran memperbaiki rugi dan menambah untung:
  - Menu di bawah modal penuh.
  - Harga bahan yang naik.
  - Bahan yang paling banyak terbuang.
  - Promo yang memakan untung.
  - Stok yang tidak terjual 30 hari.
  - Piutang lama.
- Ide tambahan: saran paket dari menu yang sering dibeli bersama, hari dan jam ramai atau sepi, dan laporan singkat setelah bazar.

**Hasil yang diharapkan:** daftar masalah yang diurutkan menurut dampaknya bagi pengguna, rancangan perbaikan per layar, lalu dikerjakan bertahap sebagai pembaruan 1.5.x atau 1.6.

## Setelah sistem akun dan sinkron berjalan

- Notifikasi per peran (tahap 2). Rinciannya ada di rancangan-sistem-akun.md.
- Pelanggan dan member: daftar pelanggan, kartu member digital, dan paket bayar di muka.
- Outlet dan stan bazar buka bersamaan, dengan dua HP yang datanya tersambung. Satu HP hanya bisa membuka satu shift.
- Keputusan akhir soal pemakaian tanpa internet. Arahnya: catatan disimpan dulu di HP, lalu dikirim saat internet kembali.
- **Dibahas bersama peran: membatalkan nota dari bulan yang sudah lewat** (temuan C5 di ringkasan uji). Sekarang nota yang dibatalkan hilang dari semua periode, jadi laba bulan lalu ikut berubah walau laporannya mungkin sudah dibagikan. Uang kembalinya tercatat hari ini. Yang perlu diputuskan:
  - Apakah bulan yang sudah lewat dikunci, dan siapa yang boleh membukanya.
  - Siapa yang boleh membatalkan nota dari periode yang sudah ditutup. Arah yang sudah ada: kasir hanya shift sendiri yang masih buka, selebihnya pengelola.
  - Cara mencatatnya: nota tetap dihitung di bulan asalnya, dan pembatalan dicatat sebagai pengurang penjualan di tanggal pembatalan.

## Bug yang belum bisa dipastikan

Bug yang dilaporkan pengguna atau penguji, tetapi penyebab atau hasil perbaikannya belum bisa dipastikan tanpa mencoba di HP. Dikerjakan setelah ada HP untuk mencoba. Kode dalam kurung merujuk ke ringkasan uji 5 Desember 2026.

- **Bilah Ringkasan Transaksi di Kasir menutupi produk paling bawah** saat huruf besar, sehingga produk terakhir tidak terjangkau. Ketukan pada produk yang tertutup malah membuka Pembayaran (B1).
- **Tombol Kembali dan Tutup di bagian paling atas tidak bereaksi atau terpotong,** kemungkinan berada di bawah bilah status HP (B3).
- **Kotak Pembaruan tidak bisa ditutup,** dan pesannya menutupi tombol. Mungkin hanya terjadi di Dev Client, jadi perlu dicek di versi rilis (B4).
- **Jendela Buka Shift terpotong saat huruf besar** (B5). Pilihan bawaan Acara sudah diganti di 1.5.1.
- **Angka rupiah dan kata terpotong di tengah saat huruf besar,** misalnya "Rp 50.0" lalu "00" di baris berikutnya (E1).
- **Label tab bawah saat huruf terbesar.** Ukurannya sudah dinaikkan ke 15 di 1.5.1. Perlu dicek apakah labelnya muat atau terpotong.
- **Kolom wajib berubah di atas posisi fokus TalkBack,** jadi perubahannya tidak terdengar (D10, Pak Darto 6).
- **Pesan di dalam lembar.** Mulai 1.5.1 kotak pesan juga tampil di dalam setiap lembar yang terbuka. Perlu dilihat di HP apakah kotaknya menutupi tombol di bagian bawah lembar. Lembar yang tidak memakai A11ySheetBackdrop belum ikut, jadi perlu diperiksa satu per satu.
- **Tombol kembali baru berlabel "Kembali"** menggantikan tombol bawaan Android yang dibacakan "Navigate up". Perlu dicek letak, ukuran, dan warnanya di semua tema.
- **Tombol di kotak konfirmasi tertulis huruf besar semua,** misalnya "TIDAK JADI" dan "YA, BATALKAN NOTA". Ini gaya bawaan Android. Perlu dicek di HP apakah bisa diubah lewat tema aplikasi.

- **Tab bawah tidak terlihat di Kasir,** dan baru muncul saat membayar. Dilaporkan teman awas Aswar, 5 Desember 2026.
  - Dugaan: bilah tab tertutup tombol navigasi HP, dan baru terlihat saat terdorong ke atas oleh keyboard.
  - Yang sudah dilakukan: bilah tab disembunyikan saat keyboard muncul (1.5.1). Ini mencegah bilah tab menutupi kolom, tetapi belum tentu memperbaiki tab yang tidak terlihat.
  - Yang dibutuhkan: foto layar Kasir saat tab tidak terlihat, dan merek serta tipe HP-nya. Atau dicoba langsung dengan Dev Client.

## Menunggu

- Jawaban tim IT InfiArtt soal API: siapa yang membuat, domain, ruang disk, dan akun Google Cloud.
- Impor stok dari berkas Excel atau Google Sheets: dikerjakan bila ada pengguna yang membutuhkannya.

## Selalu, untuk setiap layar baru

- Diuji dengan TalkBack, Jieshuo, semua tema, dan ukuran huruf HP paling besar.
