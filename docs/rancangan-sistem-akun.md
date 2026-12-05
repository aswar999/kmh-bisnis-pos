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

### Build aplikasi dan repo

Keputusan 5 Desember 2026, setelah membandingkan dengan cara infiApp:
- **Sekarang,** repo PeKa (aswar999/peka) publik dan ada di akun pribadi. Build memakai server GitHub, yang gratis tanpa batas menit untuk repo publik. Batas waktu build cukup dinaikkan, sebab server GitHub mengizinkan sampai 6 jam.
- **Server build InfiArtt (self-hosted) belum dipakai,** karena dua alasan:
  - GitHub memperingatkan bahwa repo publik yang memakai server sendiri bisa menjalankan kode orang lain di server itu. InfiArtt hanya memakai server sendiri untuk repo privat di organisasi.
  - Pembaruan dalam aplikasi mengambil APK dari halaman rilis GitHub tanpa masuk akun. Repo privat akan membuat pembaruan itu berhenti bekerja.
- **Nanti, bersama sistem akun:** bila PeKa sudah resmi menjadi proyek InfiArtt dan pembaruan aplikasi bisa diambil dari server InfiArtt, repo dipindah ke organisasi InfiArtt, dijadikan privat, lalu memakai server build InfiArtt seperti infiApp.
- **Pengujian mengikuti cara infiApp:** smoke test berupa typecheck, lint, tes otomatis, dan build. Tidak ada uji rutin dengan emulator. Tampilan dan pembaca layar diuji manusia lewat daftar periksa singkat setiap rilis.

Keputusan yang diperbarui, 5 Desember 2026, setelah Rafli menyarankan pindah sekarang supaya kode tidak dipakai orang lain:
- **Repo pindah ke InfiArtt sekarang, tidak menunggu sistem akun.** Aswar sudah menyalakan 2FA. Setelah pindah, repo kode dijadikan privat dan memakai server build InfiArtt. Waktunya menunggu Rafli menyiapkan server.
- **APK rilis diletakkan di repo terpisah yang publik,** khusus untuk berkas rilis. Dengan begitu, pembaruan dalam aplikasi tetap bisa mengambil APK tanpa masuk akun walau repo kodenya privat.
- **Mulai 1.5.2, PeKa memakai keystore baru dan identitas aplikasi baru,** (semula 1.5.1; diputuskan 5 Desember 2026 bahwa 1.5.1 terbit dulu dengan identitas lama) supaya nama KMH tidak lagi menjadi identitas aplikasi. Usulan identitas mengikuti pola infiApp (com.infiartt.app): com.infiartt.peka, slug peka, dan scheme peka. Nama pastinya dikonfirmasi ke Rafli.
- **Akibatnya, 1.5.2 adalah aplikasi baru di mata Android.** APK ini terpasang di samping PeKa lama, tanpa menghapusnya, jadi data lama tetap aman di aplikasi lama. Pembaruan dalam aplikasi PeKa lama tidak akan menawarkan 1.5.1. Aswar sendiri yang membagikan APK baru kepada pengguna.
- **Yang ikut berubah:**
  - Dev Client memakai identitas baru dengan akhiran .dev, jadi Dev Client baru harus dipasang di HP.
  - Alamat kembali untuk masuk Google di Kirim ke Spreadsheet ikut berganti, karena memakai scheme. Pengguna yang memakai ID klien Google sendiri perlu memperbarui pengaturan klien mereka.
  - Pembaruan dalam aplikasi diarahkan ke repo rilis yang baru.
  - Rahasia GitHub untuk keystore dibuat baru di InfiArtt. Keystore baru dan kata sandinya disimpan juga di dua tempat aman di luar GitHub, karena rahasia GitHub tidak bisa diunduh kembali.
- **Memindahkan data dari PeKa lama ke PeKa baru** lewat cadangan Google Sheets: Kirim di aplikasi lama, lalu Tarik di aplikasi baru. Perbaikan keamanan cadangan (temuan A di ringkasan uji) perlu selesai sebelum pengguna memindahkan datanya. Nanti bisa ditambah pilihan ekspor dan impor berkas, supaya pengguna yang tidak memakai Google Sheets juga bisa pindah.

### Kebutuhan build di server InfiArtt (per 1.5.1)

- **Satu kali build menghasilkan empat APK:**
  - APK universal, untuk semua HP.
  - APK untuk prosesor arm64-v8a.
  - APK untuk prosesor armeabi-v7a.
  - Dev Client.
- **APK rilis dirakit dengan** `./gradlew assembleRelease -PreactNativeArchitectures=armeabi-v7a,arm64-v8a -PpekaAbiSplits`. Pemecahan per prosesor diatur plugins/withAbiSplits.js dan hanya aktif dengan -PpekaAbiSplits. Dev Client tetap satu APK dan masih membawa x86 untuk emulator.
- **Sebelum merakit,** build menjalankan typecheck, lint, dan semua tes otomatis, dan berhenti bila salah satunya gagal.
- **Lama build:** di runner GitHub, rilis dan Dev Client sekaligus bisa lebih dari 45 menit, jadi batasnya 90 menit. Server InfiArtt sebaiknya menyimpan cache Gradle antar-build, beberapa GB.
- **Nama berkas di repo rilis publik wajib tetap,** karena pembaruan dalam aplikasi memilih APK dari namanya (src/utils/apkSelect.ts):
  - peka-release-v[versi].apk: APK universal, diunggah paling awal, karena versi PeKa lama memilih APK pertama yang bukan dev-client.
  - peka-release-v[versi]-arm64-v8a.apk dan peka-release-v[versi]-armeabi-v7a.apk.
  - peka-dev-client.apk.
- **Modul native expo-device** dipakai untuk mengenali prosesor HP. Setiap modul native baru membutuhkan Dev Client baru.
- **Catatan rilis** diambil dari docs/catatan-rilis.md oleh scripts/release-notes.js.
- **Repo kode lama masih publik.** Folder uji dengan kunci jawaban sempat terkirim ke salah satu commit lama, lalu dikeluarkan dari cabang. Commit itu baru benar-benar tertutup setelah repo dijadikan privat, jadi repo sebaiknya tidak dibiarkan publik terlalu lama setelah pindah.

### Yang perlu disiapkan tim IT InfiArtt

1. API sesuai dokumen kebutuhan-api.md.
2. Domain dan HTTPS.
3. Cadangan database harian ke lokasi lain.
4. Pemantauan server. Ini sudah dijalankan Divisi Teknologi InfiArtt.
5. Akun Google Cloud untuk masuk dengan Google.
6. Kebijakan privasi yang bisa dibuka dari aplikasi.
7. Server build dan repo rilis publik sesuai bagian Kebutuhan build di atas.
8. Tempat menyimpan keystore baru dan kata sandinya, beserta cadangannya, di luar GitHub.
9. Konfirmasi nama identitas aplikasi, usulannya com.infiartt.peka.

## Notifikasi per peran (tahap 2)

Tahap 1 sudah ada: pengingat lokal yang disusun dari data di HP itu sendiri. Setelah sinkron berjalan, setiap HP punya data seluruh usaha, jadi sebagian besar pengingat per peran tetap bisa disusun di HP masing-masing. Server hanya dibutuhkan untuk kejadian yang perlu diketahui orang lain saat itu juga.

### Dua jenis notifikasi

1. **Pengingat terjadwal, disusun di HP.** Sama seperti tahap 1, tetapi isinya disaring menurut peran. Contohnya, petugas stok mendapat stok menipis, kasir tidak. Tidak membebani server.
2. **Kabar kejadian, dikirim server.** Saat sebuah HP mengirim catatan yang termasuk kejadian penting, HP itu juga mengirim satu kabar singkat. Server meneruskannya ke anggota yang perannya cocok dan menyalakan jenis kabar itu. Pembuat kejadian tidak ikut menerima.

### Yang diterima tiap peran

Pemilik:
- Struk dibatalkan: siapa, nota mana, dan alasannya.
- Shift ditutup dengan selisih uang laci di atas batas yang diatur pemilik.
- Stok opname dengan selisih besar.
- Uang keluar di atas batas yang diatur pemilik, bila dicatat orang lain.
- Anggota baru bergabung, atau akunnya masuk di HP baru.
- Ringkasan harian semua tempat, pada jam pilihan sendiri.

Manajer:
- Permintaan persetujuan, misalnya membatalkan struk dari shift yang sudah ditutup.
- Shift kasir yang belum ditutup lewat jam yang diatur.
- Pesanan besok dan yang terlambat, dari semua kasir.
- Stok menipis.

Kasir:
- Pesanan yang dia catat, untuk hari ini dan besok.
- Shift miliknya yang belum ditutup.
- Jadwal pesanannya diubah atau dibatalkan orang lain.

Petugas stok:
- Stok menipis dan batas simpan hasil produksi.
- Rekap yang perlu dibuat untuk pesanan besok, dan bahan yang kurang.

Pembukuan:
- Utang ke pemasok yang mendekati jatuh tempo.
- Piutang yang belum dibayar lebih dari 30 hari.
- Ringkasan piutang dan utang setiap Senin.

Pengamat:
- Ringkasan mingguan saja.

### Aturan

- Setiap anggota memilih sendiri jenis yang ingin diterima. Bawaannya mengikuti daftar di atas.
- Batas angka, seperti selisih laci dan uang keluar besar, diisi pemilik. Tidak ada angka bawaan.
- Jam tenang: kabar yang tidak mendesak ditahan sampai jam tenang berakhir.
- Isi kabar dari server sesingkat mungkin. Angka rupiah hanya disertakan bila pemilik mengizinkan. Isinya tidak ditulis ke log server.
- Mengetuk kabar membuka layar yang tepat, misalnya daftar struk dibatalkan.
- Kabar dikirim lewat Firebase Cloud Messaging. Token HP didaftarkan saat masuk akun dan dihapus saat keluar.

## Rencana setelah akun: pelanggan dan member

Dicatat untuk dikerjakan setelah sinkron berjalan, karena hitungan member harus sama di semua HP:
1. **Daftar pelanggan:** nama dan nomor WhatsApp. Data ini milik usaha dan tidak ikut terkirim di Tiket Bantuan.
2. **Kartu member digital.** Pemilik mengatur aturannya, misalnya setiap 10 perawatan gratis 1. Kasir mendengar sisa kunjungan saat memilih pelanggan, dan kunjungan gratis tercatat sebagai potongan "Gratis Member".
3. **Paket bayar di muka.** Contohnya beli 10 kali dan bayar sekarang. Uangnya dicatat sebagai titipan pelanggan, lalu menjadi penjualan setiap kali dipakai.

Sementara itu, diskon persen, promo tersimpan, dan pilihan bagi hasil saat diskon sudah tersedia. Kunjungan gratis bisa dicatat dengan promo 100 persen.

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
8. Notifikasi per peran, kabar kejadian dari server.
9. Pelanggan dan member: daftar pelanggan, kartu member, dan paket bayar di muka.
10. Setelah itu baru diputuskan: fitur tanpa internet, masuk lewat nomor HP, sinkron foto, dan harga versi berbayar.

## Pertanyaan yang masih terbuka

1. Berapa ukuran disk server, dan berapa yang boleh dipakai PeKa?
2. Nama domain yang akan dipakai.
3. Akun Google Cloud atas nama siapa: InfiArtt atau Aswar?
4. Apakah satu akun boleh menjadi anggota beberapa usaha? Usulan: boleh, dengan pilihan usaha saat membuka PeKa.
5. Apakah manajer boleh mengundang kasir? Usulan: tidak di tahap pertama, hanya pemilik.
