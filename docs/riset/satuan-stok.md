# Hitung bahan seperti pedagang menghitungnya

Jawaban singkatnya begini. Hampir semua aplikasi yang diteliti memakai pola yang sama. Setiap bahan punya satu satuan dasar untuk stok. Satuan lain diubah ke satuan dasar lewat angka konversi yang disimpan di bahan itu. Satuan baku dalam satu jenis, misalnya gram dan kilogram, diubah otomatis. Lompatan antara berat dan hitungan, misalnya kilogram ke butir, selalu butuh angka yang diisi pengguna. Tidak ada satu pun aplikasi kasir Indonesia yang ditemukan punya cara khusus untuk telur per butir, bawang per siung, atau cabai per biji. Aplikasi resep luar negeri menanganinya dengan "1 buah kira-kira sekian gram", dan mereka sendiri mengakui angkanya perkiraan. Rancangan PeKa sudah searah dengan praktik terbaik. Perubahan terpenting adalah ini: jembatan antara berat dan hitungan sebaiknya ditanyakan dalam bahasa hitungan pedagang, misalnya "1 kilo tadi dapat berapa butir?", bukan "1 butir berapa gram?". Laporan ini membedakan bukti dari sumber dengan penilaian kami. Bagian "Penilaian kami" adalah inferensi, bukan temuan sumber.

## Semua aplikasi menyimpan stok dalam satu satuan dasar

Bukti. Odoo memakai satu satuan acuan per kelompok. Satuan lain dalam kelompok itu punya rasio. Berat tidak bisa diubah ke panjang ([Odoo 18](https://www.odoo.com/documentation/18.0/applications/inventory_and_mrp/inventory/product_management/configure/uom.html)). Zoho Inventory menyimpan barang dalam satuan dasar. Contohnya 1 lusin sama dengan 12 buah. Menjual 1 lusin mengurangi stok 12 buah ([Zoho](https://www.zoho.com/inventory/help/settings/uom.html)). Square mengatur konversi per barang. Contohnya "4 gelas sama dengan 1 botol". Konversinya harus berpangkal pada satuan stok ([Square](https://squareup.com/help/us/en/article/7237-stock-conversion-sell-by)).

Bukti dari Indonesia. majoo membolehkan satu bahan baku punya beberapa satuan lewat tombol "Tambah Satuan" ([majoo panduan 598](https://majoo.id/panduan-pengguna/detail/598)). Contoh majoo adalah resep dalam gram, sedangkan stok berkurang dalam kilogram ([majoo inventori](https://majoo.id/aplikasi-inventori)). Opaper memakai menu "Konversi Unit". Contohnya gram sebagai dasar, 1 kg sama dengan 1.000 gram, dan 1 kardus sama dengan 10.000 gram ([Opaper](https://intercom.help/pt-opaper-international-indonesia/en/articles/10531535-konversi-unit)). iReap memakai cara lain. Kemasan besar dibuat sebagai barang paket terpisah. Paket isi 6 botol punya barcode dan harga sendiri, dan menjualnya memotong 6 botol dari stok ([iReap](https://ireappos.com/en/how-to-ireappos-pro/how-to-use-uom-in-sales-ireappos-pro.php)).

Bukti dari aplikasi resep. Restaurant365 membagi satuan menjadi tiga jenis: berat, volume, dan hitungan. Satu persamaan bisa menghubungkan ketiganya. Contohnya 1 ember acar sama dengan 20 pon sama dengan 80 buah acar ([Restaurant365](https://docs.restaurant365.com/docs/unit-of-measure-conversions)). meez meminta dua dari tiga isian itu saja, dan sisanya boleh kosong ([meez](https://intercom.help/getmeez/en/articles/6492463-uom-equivalency-tab-explained)).

Penilaian kami. Rancangan PeKa dengan satu satuan dasar per bahan sudah sesuai dengan pola umum. Satuan baku dikenali otomatis juga sesuai, karena semua aplikasi di atas mengubah satuan dalam satu jenis tanpa bertanya. Satu hal perlu diperhatikan. "Ons" di Indonesia berarti 100 gram. Pastikan PeKa memakai arti itu.

## Telur, bawang, cabai, dan ayam tidak punya jalan pintas

Bukti. Tidak ditemukan aplikasi kasir Indonesia dengan fitur khusus untuk barang yang dibeli per kilo tetapi dipakai per butir. Yang paling dekat adalah "Stok Produksi" majoo. Contohnya satu ayam utuh diubah menjadi 10 potong ([majoo inventori](https://majoo.id/aplikasi-inventori)). Ini langkah produksi dengan rasio tetap, bukan berat rata-rata.

Bukti dari luar negeri. xtraCHEF dari Toast mengatakan resepnya tidak mendukung langsung perubahan dari berat ke buah. Pengguna harus mengisi kalkulator. Contohnya dada ayam 4 pon seharga 16 dolar. Kalau 8 ons dianggap 1 buah, biaya per buah menjadi 2 dolar ([xtraCHEF](https://support.toasttab.com/en/article/xtraCHEF-Recipe-Yield-and-Usable-Yield)). WISK menyatakan pengguna harus memakai rata-rata karena berat tiap buah berbeda ([WISK](https://help.wisk.ai/en/articles/5087243)). meez juga menyebut berat rata-rata satu bawang bombai sebagai contoh isian yang boleh diubah ([meez](https://intercom.help/getmeez/en/articles/6492463-uom-equivalency-tab-explained)). Apicbase menyarankan gram bila memungkinkan. "Buah" disimpan untuk barang yang beratnya tidak bermakna. Contohnya, kalau satu butir telur dijadikan buah, kotak isi 24 tidak boleh juga dijadikan buah ([Apicbase](https://support.apicbase.com/help/what-is-the-is-piece-checkbox-on-ingredient-level)). FoodCore menyebut barang yang dibeli per buah tanpa catatan berat sebagai kesalahan biaya yang klasik ([FoodCore](https://foodcore.io/blog/recipe-costing-unit-conversion-errors)).

Penilaian kami. Aplikasi luar negeri menyatakan jembatannya sebagai "1 buah sekian gram". Itu masuk akal untuk dapur restoran yang punya timbangan. Kekhawatiran Anda benar untuk pedagang Indonesia. Orang biasanya tahu "sekilo dapat 15 sampai 16 butir", bukan "sebutir 60 gram". Jadi angka jembatannya sama, tetapi pertanyaannya harus dibalik. Tanyakan berapa buah dalam satu satuan beli. Jangan tanyakan berapa gram dalam satu buah.

Ada juga peluang yang lebih baik dari rata-rata tetap. Telur dan ayam bisa dihitung saat dibeli. Kalau PeKa bertanya "dapat berapa butir?" di setiap pembelian, harga per butir menjadi nyata, bukan tebakan. Jawaban pembelian terakhir bisa diisi otomatis sebagai saran, jadi pengguna cukup menekan Simpan kalau sama. Ini belum ditemukan di aplikasi mana pun. Ini peluang, bukan praktik yang sudah terbukti.

## Rekomendasi untuk tiap bahan

Semua butir di bawah ini adalah penilaian kami, disusun dari pola dalam bukti di atas.

- Telur. Satuan dasar butir. Resep memakai butir. Kalau dibeli per kilo, PeKa bertanya "1 kilo tadi dapat berapa butir?". Kalau dibeli per tray atau peti, PeKa bertanya isinya sekali, lalu mengingatnya. Gram tidak perlu muncul sama sekali.
- Ayam yang dibeli per ekor. Satuan dasar ekor. Potong adalah satuan kedua dengan angka tetap, misalnya "1 ekor dipotong jadi 8". Ini hitungan ke hitungan, tanpa berat, sama seperti contoh majoo.
- Ayam yang dibeli per kilo. Satuan dasar tetap ekor atau potong, sesuai cara jual. Saat pembelian, PeKa bertanya "dapat berapa ekor?" atau "dapat berapa potong?". Kalau usaha itu memang menjual ayam per kilo mentah, satuan dasarnya kilogram.
- Bawang merah dan bawang putih. Satuan dasar sebaiknya berat, yaitu ons atau kilogram. Alasannya, bawang dibeli per berat dan dicek per berat. Menghitung siung di stok tidak masuk akal. Resep boleh memakai siung dengan jembatan "1 ons kira-kira berapa siung?". Angka per ons lebih mudah ditebak daripada per kilo. PeKa menandai angka ini sebagai perkiraan.
- Cabai. Sama seperti bawang. Satuan dasar ons atau kilogram. Resep boleh memakai biji dengan jembatan "1 ons kira-kira berapa biji?". Harga cabai sering naik turun. Karena itu biaya per biji harus ikut harga beli terakhir, seperti biaya konversi di WISK yang ikut berubah saat harga beli berubah ([WISK](https://help.wisk.ai/en/articles/5087243)).
- Kangkung, sawi, dan sayur ikat. Satuan dasar ikat. Tidak perlu berat. Ini sesuai rancangan PeKa.
- Beras. Satuan dasar kilogram atau liter, sesuai kebiasaan usaha. Karung adalah kemasan, misalnya "1 karung berisi 50 kg".

Satu cara memilih satuan dasar bisa dijelaskan dalam satu kalimat kepada pengguna. Pilih satuan yang paling sering dipakai untuk menghitung sisa barang.

Untuk bumbu yang dipakai sedikit-sedikit, ada pilihan lain. Banyak warung tidak akan mencatat stok bawang per siung. PeKa bisa membolehkan bahan seperti ini hanya dicatat biayanya saat dibeli, tanpa dipotong lewat resep. Ini juga inferensi. Belum ada bukti aplikasi lain melakukannya dengan sengaja.

## Kemasan dan harga eceran perlu harga sendiri

Bukti. Lightspeed memakai "format kemasan". Contohnya enam botol satu pak, dan empat pak satu dus. Membeli 1 dus menambah 24 botol, dan stok tetap dalam botol ([Lightspeed](https://k-series-support.lightspeedhq.com/hc/articles/6669636140443)). xtraCHEF menampilkan kalimat pratinjau untuk memeriksa susunan kemasan, misalnya satu karung gula 5 pon ([xtraCHEF glosarium](https://support.toasttab.com/en/article/xtraCHEF-Glossary-and-Terminology)). Square memberi setiap satuan, misalnya dus dan satuan, SKU dan barcode sendiri ([Square Community](https://community.squareup.com/t5/Product-Updates/Sell-by-units-and-stock-conversion-for-retail/ba-p/350755)).

Bukti dari Indonesia. Kasir Pintar POS menghitung harga satuan besar otomatis dari harga satuan kecil kali isi. Contohnya 1 buah Rp5.000 dan 1 lusin Rp60.000 ([Kasir Pintar multisatuan](https://help.kasirpintar.co.id/knowledge-base/cara-menambah-barang-multisatuan-kasir-pintar-pos/)). Versi desktopnya membolehkan harga satuan besar diisi sendiri ([Kasir Pintar desktop](https://kasirpintar.co.id/solusi/detail/fitur-baru-kasir-pintar-desktop-multi-satuan-dan-harga-bertingkat)). Qasir punya harga grosir. Harga berubah otomatis kalau jumlah beli mencapai batas tertentu, sampai 5 tingkat per barang ([Qasir](https://www.qasir.id/en/tips/maximize-sales-with-the-wholesale-price-feature)). majoo mematikan multi satuan dan harga grosir kalau varian dinyalakan ([majoo panduan 637](https://majoo.id/panduan-pengguna/detail/637)).

Penilaian kami. Ada dua hal yang berbeda, dan rancangan PeKa sebaiknya tidak mencampurnya.

- Harga per kemasan. Satu dus air mineral punya harga sendiri. Harganya biasanya lebih murah daripada 24 kali harga botol. Jadi harga dus harus bisa diisi sendiri. Hitungan otomatis boleh muncul sebagai saran saja.
- Harga grosir per jumlah. Satuannya sama, tetapi harga per satuan turun kalau beli banyak. Contohnya beli 10 botol ke atas.

Untuk PeKa, harga per kemasan lebih penting dan sebaiknya dikerjakan dulu. Harga grosir per jumlah bisa menyusul. Jangan ulangi batasan majoo. Barang bervarian tetap harus bisa punya harga per kemasan.

Rancangan PeKa untuk bertanya isi kemasan sekali, saat pembelian pertama, sesuai dengan pola Lightspeed dan Opaper. Kalimat pratinjau ala xtraCHEF sangat cocok untuk TalkBack. Contohnya PeKa membacakan "1 karung berisi 50 kilogram. Harga per kilogram Rp12.400." sebelum disimpan.

## Jasa dijual dengan jumlah desimal atau varian durasi

Bukti. Kasir Pintar membolehkan jasa laundry dihargai per kilogram. Petugas mengisi berat, lalu total dihitung otomatis ([Kasir Pintar laundry](https://kasirpintar.co.id/solusi/detail/gak-perlu-bayar-mahal-ini-aplikasi-kasir-laundry-gratis-buat-usaha-kamu)). Loyverse menampilkan papan angka untuk berat, misalnya 2,8 kg ([Loyverse](https://help.loyverse.com/help/how-sell-items-weight)). Banyak laundry kiloan memakai berat minimum 2 sampai 3 kg. Cucian di bawah minimum tetap dibayar sebesar minimum ([cleanmate](https://cleanmate.id/harga-layanan-laundry/); [langsungcuan](https://langsungcuan.biz.id/2/ARTICLES/13/berapa-harga-laundry-1-kilo-tips-lengkap)). Tidak ditemukan aplikasi kasir Indonesia yang punya pengaturan berat minimum bawaan.

Bukti untuk salon dan pijat. Fresha dan Square Appointments memakai satu layanan dengan beberapa varian. Setiap varian punya durasi dan harga sendiri, misalnya pijat 60 menit dan 90 menit ([Fresha](https://www.fresha.com/help-center/knowledge-base/catalog/75-create-service-variants); [Square](https://squareup.com/help/us/en/article/6487)). majoo memberi produk layanan isian durasi, varian per terapis, dan resep bahan ([majoo produk layanan](https://majoo.id/panduan-pengguna/detail/32)). Untuk sewa per jam, pengguna Square memakai satuan "jam" dengan jumlah desimal. Square tidak punya pengatur waktu bawaan ([Square Community](https://community.squareup.com/t5/Questions-How-To/Can-we-charge-based-on-hourly-use/m-p/2746)).

Penilaian kami.

- Laundry per kilo. Pertahankan jumlah desimal yang diketik kasir. Tambahkan pilihan berat minimum per layanan. Struk sebaiknya menulis berat nyata dan berat yang ditagih, supaya pelanggan paham.
- Pijat dan salon. "Per jam" dengan desimal kurang cocok. Paket 60 atau 90 menit lebih tepat dibuat sebagai varian dengan harga tetap. Jumlah desimal per jam lebih cocok untuk sewa.
- Bahan per layanan. Resep "per 1 kilo" sebaiknya dikali dengan jumlah desimal. Contohnya 30 ml deterjen per kilo kali 2,8 kilo. Tidak ada sumber yang memastikan aplikasi lain melakukannya dengan benar, jadi ini perlu diuji.

## Keluhan pengguna berkumpul di titik yang sama

Bukti. Catatan rilis Kasir Pintar dari 2024 sampai 2026 berulang kali memperbaiki multi satuan. Masalahnya muncul di total struk, retur, diskon per buah, laba dari stok transfer cabang, dan jumlah desimal ([Kasir Pintar App Store](https://apps.apple.com/app/id1594336570)). Odoo menolak perubahan satuan kalau barang sudah punya pergerakan stok ([Odoo forum](https://www.odoo.com/forum/help-1/change-uom-in-pos-288494)). Zoho tidak bisa mematikan konversi satuan setelah dinyalakan ([Zoho](https://www.zoho.com/inventory/help/settings/uom.html)). Restaurant365 tidak membolehkan jenis satuan diubah setelah barang dibuat ([Restaurant365](https://docs.restaurant365.com/docs/unit-of-measure-conversions)). Odoo membulatkan pemakaian 0,004762 kg menjadi 0,01 kg ([Odoo forum](https://www.odoo.com/forum/help-1/rounding-issue-in-manufacturing-order-when-consuming-raw-materials-with-decimal-precision-odoo-18-281030)). Beberapa aplikasi resep diam-diam memberi biaya kosong kalau konversi tidak ada. Galley dan Gaia menampilkan pesan "konversi tidak ditemukan" ([Galley](https://support.galleysolutions.com/how-do-i-fix-an-ingredient-missing-unit-conversion-error); [Gaia](https://intercom.help/gaiak12/en/articles/15216994-item-units-conversions-and-packaging)). Fitur satuan dan resep juga sering dikunci di paket berbayar, misalnya Qasir Pro dan Square Plus ([Qasir](https://blog.qasir.id/en/tips/kini-menu-bahan-baku-resep-bisa-diakses-langsung-di-aplikasi-qasir?region=id); [Square](https://squareup.com/help/us/en/article/7237-stock-conversion-sell-by)).

Bukti untuk stok opname. MarketMan membolehkan satu barang dihitung dalam beberapa satuan sekaligus, misalnya dus, pak, dan kilogram ([MarketMan](https://mealticket.my.site.com/helpcenter/s/article/AddRemoveitemsandunitsfrominventorycount65d630090bd62?language=en_US)). TracRite menerima pecahan seperti 1,75 botol ([TracRite](https://learn.tracrite.net/how-do-i-enter-an-inventory-count)).

Penilaian kami. Ada lima pelajaran untuk PeKa.

- Simpan semua stok dalam satu buku besar dengan satuan dasar. Uji retur, pembatalan, diskon, dan desimal pada barang berkemasan.
- Simpan angka dengan presisi cukup di dalam. Bulatkan hanya saat ditampilkan.
- Jangan biarkan bahan tanpa konversi diam-diam berbiaya nol. Tampilkan peringatan dan tawarkan isi angkanya saat itu juga.
- Izinkan konversi diubah. Tanyakan apakah perubahan berlaku mulai sekarang atau juga untuk data lama, lalu jelaskan akibatnya.
- Stok opname sebaiknya menerima "2 karung dan 10 kilo" dalam satu baris, lalu menjumlahkannya.

## Apa yang dipertahankan, diubah, dan dibuang dari rancangan

Bagian ini seluruhnya penilaian kami.

Dipertahankan:

- Satuan baku dikenali otomatis. Ini sesuai semua aplikasi yang diteliti.
- Satu satuan dasar per bahan untuk stok dan resep. Resep tetap boleh memakai satuan lain yang dihubungkan ke dasar.
- Kemasan ditetapkan per bahan dan ditanyakan sekali saat pembelian pertama.
- Satuan dasar berupa hitungan tanpa berat, untuk ikat, ekor, dan butir.
- Harga jual per kemasan untuk eceran dan grosir.
- Satuan jual jasa dengan jumlah desimal di kasir.
- Satuan dibacakan dengan kata lengkap untuk TalkBack.
- Peringatan kalau harga per satuan terlihat aneh. Ini penting, karena salah satuan adalah kesalahan biaya yang paling umum.

Diubah:

- Gagasan "rata-rata 1 butir berapa gram" diganti dengan "1 satuan beli dapat berapa buah". Untuk telur dan ayam, tanyakan di setiap pembelian dengan saran dari pembelian terakhir. Untuk bawang dan cabai, simpan satu angka perkiraan per ons.
- Jembatan berat ke hitungan dijadikan fitur umum untuk bahan apa pun, bukan khusus telur. Satu bahan cukup punya satu jembatan.
- Harga per kemasan dan harga grosir per jumlah dipisahkan sebagai dua fitur. Harga per kemasan diisi sendiri, dengan hitungan otomatis hanya sebagai saran.
- Jasa berdurasi seperti pijat dibuat sebagai varian durasi dengan harga tetap. Jumlah desimal per jam disimpan untuk sewa.
- Satuan tampilan otomatis sebaiknya juga bisa membaca campuran, misalnya "2 karung 10 kilogram", bukan hanya pecahan karung.
- Kalimat pratinjau dibacakan sebelum kemasan atau jembatan disimpan.

Ditambahkan:

- Berat minimum per layanan laundry.
- Stok opname dengan beberapa satuan dalam satu baris.
- Cara aman mengubah konversi setelah ada transaksi.

Dibuang atau ditunda:

- Kuintal dan ton cukup dikenali kalau diketik. Keduanya tidak perlu muncul di daftar pilihan utama, supaya daftar pendek untuk pengguna pembaca layar.
- Persentase susut, misalnya bawang dikupas atau ayam dibuang tulangnya, ditunda dulu. Aplikasi resep punya fitur ini, tetapi Craftable menunjukkan pengguna bingung kolom mana yang mengubah biaya ([Craftable](https://help.craftable.com/learning/understanding-yields)). Untuk usaha mikro, stok opname sudah cukup menangkap selisihnya.

## Celah dalam riset ini

- Tidak ada bukti langsung tentang cara orang Indonesia menghitung telur, bawang, dan cabai. Klaim bahwa pedagang lebih paham "sekilo dapat berapa butir" adalah dugaan kami. Ini perlu dicek dengan beberapa pengguna PeKa.
- Help center Moka, Olsera, Pawoon, dan BukuWarung tidak terjangkau. Tidak ada temuan tentang satuan di aplikasi itu. Tidak ditemukan bukan berarti fiturnya tidak ada.
- Ulasan Google Play, Kaskus, dan grup Facebook tidak diperiksa. Bukti keluhan hampir semuanya dari catatan rilis dan forum luar negeri.
- Tidak ditemukan aplikasi mana pun yang bertanya jumlah buah di setiap pembelian. Rekomendasi itu belum teruji di tempat lain.
- Tidak ditemukan cara Kasir Pintar menghitung HPP per tingkat kemasan, atau apakah stok ditampilkan campuran.
- Tidak ditemukan dokumentasi aplikasi Indonesia untuk sewa per jam atau per hari.
- Halaman majoo nomor 637 dan halaman MarginEdge hanya terbaca dari cuplikan pencarian.

## Kesimpulan

Masalah telur dan bawang bukan masalah teknis. Mesin konversinya sama di semua aplikasi, yaitu satu angka jembatan per bahan. Yang membedakan adalah bahasa pertanyaannya dan kapan pertanyaan itu muncul. Aplikasi luar negeri bertanya dalam gram karena penggunanya punya timbangan. PeKa bisa bertanya dalam butir, siung, dan ekor, tepat saat barang dibeli, dan itu membuat biaya per porsi lebih jujur daripada rata-rata tetap.

Keunggulan kedua PeKa ada pada hal yang sering dikunci pesaing. Satuan bertingkat dan desimal biasanya ada di paket berbayar, dan justru di sanalah bug paling banyak muncul. Kalau PeKa membuatnya gratis, satu buku besar, dan bisa dibacakan dalam satu kalimat jelas, PeKa menutup celah yang nyata bagi warung, dapur kecil, dan laundry.
