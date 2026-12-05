# Kebutuhan API PeKa

Status: draf untuk ditinjau tim IT InfiArtt.

Dokumen ini berisi apa yang dibutuhkan aplikasi PeKa dari server InfiArtt. Cara membuatnya di sistem InfiArtt (MySQL, kerangka kerja, struktur kode) diserahkan ke tim IT. Nama alamat dan kolom di bawah hanya usulan, boleh diganti asal fungsinya sama.

Latar belakang, tujuan, dan logika PeKa ada di pengantar-untuk-tim-it.md. Gambaran besarnya ada di rancangan-sistem-akun.md.

## Gambaran singkat PeKa

- PeKa adalah aplikasi Android untuk pembukuan dan kasir usaha kecil.
- Semua data disimpan dulu di HP, di SQLite, satu baris per catatan. Setiap catatan punya id unik berupa teks.
- Server dipakai untuk tiga hal: akun, tim dalam satu usaha, dan sinkron catatan antar-HP.
- Laporan dihitung di HP, bukan di server. Server cukup menyimpan dan menyalurkan catatan.
- Penggunanya masyarakat umum: pemilik usaha dan stafnya, bukan hanya anggota InfiArtt.

## Ketentuan umum

1. Semua alamat lewat HTTPS dan memakai JSON.
2. Setiap permintaan, selain masuk, membawa tanda akses di header Authorization.
3. Kalau gagal, balasan berbentuk:
   - error.code: kode singkat untuk aplikasi, misalnya FORBIDDEN, NOT_FOUND, INVALID, CONFLICT;
   - error.message: kalimat bahasa Indonesia sederhana yang bisa langsung ditampilkan ke pengguna.
4. Waktu ditulis dalam format ISO 8601 dengan zona waktu.
5. Uang selalu bilangan bulat rupiah, tanpa desimal.
6. Hak akses diperiksa di server untuk setiap permintaan. Pemeriksaan di aplikasi hanya untuk tampilan, karena aplikasi bisa diakali.

## 1. Akun dan masuk

### Masuk dengan Google

POST /auth/google

- Dikirim: idToken dari Google Sign-In di Android.
- Server memeriksa idToken ke Google, lalu membuat atau mencari akun InfiArtt dengan email itu.
- Dibalas: accessToken (berlaku pendek, misalnya 1 jam), refreshToken (berlaku panjang, misalnya 60 hari), dan data akun: id, nama, email.

Catatan untuk tim IT: aplikasi Android memakai client ID Android dan client ID web dari Google Cloud. Server memeriksa idToken terhadap client ID web.

### Memperpanjang tanda akses

POST /auth/refresh

- Dikirim: refreshToken.
- Dibalas: accessToken baru. Boleh juga refreshToken baru.

### Keluar

POST /auth/logout

- Mencabut refreshToken HP ini.

### Data akun sendiri

GET /me

- Dibalas: data akun dan daftar usaha yang diikuti, beserta peran di masing-masing usaha.

## 2. Usaha

### Membuat usaha

POST /businesses

- Dikirim: nama usaha.
- Pembuat otomatis menjadi Pemilik.
- Dibalas: id usaha.

### Melihat dan mengubah usaha

- GET /businesses/{id}: semua anggota boleh.
- PATCH /businesses/{id}: hanya Pemilik. Isinya nama usaha.

### Mengunduh semua data

GET /businesses/{id}/export

- Hanya Pemilik.
- Dibalas: semua catatan usaha dalam satu file JSON.

### Menghapus usaha

DELETE /businesses/{id}

- Hanya Pemilik, dan wajib mengirim ulang nama usaha sebagai konfirmasi.
- Semua catatan usaha dihapus dari server.

## 3. Anggota tim dan undangan

### Daftar anggota

GET /businesses/{id}/members

- Dibalas: untuk setiap anggota, id akun, nama, peran, status aktif atau keluar, dan tanggal bergabung.
- Anggota yang sudah keluar tetap ada di daftar dengan status keluar, karena namanya masih dipakai di catatan lama.

### Membuat undangan

POST /businesses/{id}/invites

- Hanya Pemilik.
- Dikirim: peran.
- Dibalas: kode enam huruf, tanggal kedaluwarsa (7 hari), dan tautan undangan.
- Satu kode hanya untuk satu orang.

### Membatalkan undangan

DELETE /businesses/{id}/invites/{kode}

### Bergabung dengan kode

POST /invites/{kode}/accept

- Akun yang sedang masuk menjadi anggota usaha dengan peran dari undangan.
- Ditolak kalau kode salah, sudah dipakai, atau kedaluwarsa.

### Mengubah peran dan mengeluarkan anggota

- PATCH /businesses/{id}/members/{akun}: hanya Pemilik. Isinya peran baru.
- DELETE /businesses/{id}/members/{akun}: hanya Pemilik. Statusnya menjadi keluar, bukan dihapus.
- Pemilik tidak bisa mengeluarkan dirinya sendiri.

### PIN untuk HP bersama

PUT /businesses/{id}/members/me/pin

- Dikirim: PIN 4 sampai 6 angka.
- Server menyimpan PIN dalam bentuk acak satu arah, misalnya bcrypt, bukan angka aslinya.
- Bentuk acak itu ikut dikirim saat sinkron, supaya pergantian kasir tetap bisa diperiksa di HP walau internet sedang putus.

## 4. HP

POST /businesses/{id}/devices

- Dipanggil sekali saat HP pertama kali dipakai di usaha itu.
- Dikirim: nama HP, misalnya Samsung A15.
- Dibalas: id HP dan satu huruf awalan, misalnya A, B, atau C.
- Huruf itu dipakai di nomor struk, misalnya INV-20261204-A001, supaya dua HP tidak pernah membuat nomor yang sama. Aplikasi sudah siap memakai kode ini.

## 5. Sinkron catatan

Ini bagian terpenting.

### Bentuk penyimpanan yang diusulkan

Satu tabel catatan untuk semua jenis data, dengan kolom:

- business_id;
- collection: jenis catatan, misalnya sales, cashLedger, atau stockMutations;
- record_id: id catatan dari HP;
- data: isi catatan, kolom JSON;
- server_seq: nomor urut yang naik terus per usaha, diberi oleh server;
- updated_by: id akun pengubah terakhir;
- device_id;
- updated_at;
- deleted: tanda hapus.

Kunci unik: business_id, collection, dan record_id.

Tambahan: tabel riwayat yang menyimpan isi lama setiap kali catatan diubah, beserta siapa dan kapan.

### Jenis catatan

Daftar collection yang ada sekarang: units, operators, suppliers, materials, stockMutations, recipes, catalog, wallets, shifts, sales, cashLedger, payables, fixedAssets.

Ditambah collection meta untuk pengaturan usaha dan data yang bukan daftar. Kunci catatannya nama bagiannya, misalnya settings, events, atau openingBalances.

### Mengirim perubahan

POST /businesses/{id}/sync/push

- Dikirim: deviceId dan daftar catatan. Setiap catatan berisi collection, record_id, data, updated_at, dan deleted.
- Paling banyak 500 catatan atau 1 MB per permintaan.
- Server memeriksa hak akses setiap catatan menurut peran pengirim, sesuai bagian 6.
- Catatan yang lolos disimpan dan diberi server_seq baru. Catatan yang ditolak tidak disimpan.
- Dibalas: daftar record_id yang diterima, dan daftar yang ditolak beserta alasannya.
- Satu catatan yang ditolak tidak boleh menggagalkan catatan lain di permintaan yang sama.
- Kalau record_id yang sama dikirim dua kali dengan isi sama, misalnya karena jaringan putus lalu dikirim ulang, server tidak membuat salinan ganda.

### Menarik perubahan

GET /businesses/{id}/sync/pull?since={server_seq}&limit=500

- Dibalas: catatan dengan server_seq lebih besar dari since, urut naik, dan server_seq terakhir.
- Kalau masih ada sisa, balasan memberi tanda hasMore. HP lalu memanggil lagi.
- Isi yang dibalas disaring menurut peran penarik, sesuai bagian 6.
- HP yang terbuka akan menarik setiap 10 sampai 30 detik. Pembaruan langsung lewat websocket tidak wajib di tahap awal.

### Aturan bentrok

- Data induk, yaitu units, operators, suppliers, materials, recipes, catalog, wallets, dan meta: perubahan terakhir yang tiba di server yang dipakai. Isi lama masuk tabel riwayat.
- Catatan uang dan barang, yaitu sales, cashLedger, stockMutations, shifts, payables, dan fixedAssets:
  - tidak boleh dihapus lewat sinkron;
  - catatan baru selalu diterima kalau pengirimnya berhak;
  - catatan lama hanya boleh diubah pada kolom tertentu: pembatalan struk, yaitu voidedAt, voidedBy, dan alasan; penutupan shift; pelunasan utang dan piutang; dan pelunasan nota dari uang muka lama (lihat di bawah). Perubahan kolom lain ditolak dengan kode CONFLICT.
  - Pelunasan nota dari uang muka lama: nota (sales) bertambah amountPaid dan installments serta berkurang remainingDebt, tanpa catatan uang masuk baru, dan meta bagian openingDeposits bertambah usedAmount sebesar yang sama. Keduanya dikirim bersama dan diperlakukan sebagai satu pelunasan.

## 6. Hak akses per peran

Server memeriksa dua hal: siapa yang boleh mengirim catatan, dan siapa yang boleh menerima catatan.

### Yang boleh mengirim

- **Pemilik:** semua.
- **Manajer:** semua kecuali meta bagian saldo awal dan pengaturan usaha, perubahan harga dan harga pokok di catalog, serta stockMutations jenis stok opname.
  - Saldo awal termasuk uang muka pelanggan dari sebelum memakai PeKa (openingDeposits) dan piutang lama (openingReceivables).
  - Harga di catalog mencakup harga jual (sellingPrice), harga pilihan produk (optionGroups, kolom priceDelta), harga grosir (tierPrices), dan harga per kemasan (sellPacks). Kemasan bahan (packUnits di materials) tidak mengubah harga, jadi boleh diubah.
- **Kasir:** sales, shifts, dan stockMutations yang berasal dari penjualan. Pembatalan struk hanya untuk shift miliknya yang masih buka.
  - Penjualan yang lupa dicatat (sales dengan recordedAt lebih lambat dari createdAt) boleh dikirim kasir. Batas mundurnya, misalnya hanya kemarin atau hanya pada periode yang belum ditutup, akan diputuskan bersama aturan pembatalan nota bulan lalu. Untuk tahap pertama, server cukup menolak createdAt yang lebih lambat dari waktu server.
  - Kasir boleh menambah catalog jenis biaya lain (feeItem), misalnya ongkos jalan, dari Kasir. Ini catalog baru, bukan perubahan harga produk yang ada.
- **Petugas stok:** stockMutations, kecuali stok opname, serta materials tanpa mengubah harga.
- **Pembukuan:** cashLedger dan payables.
- **Pengamat:** tidak boleh mengirim apa pun.

### Yang boleh menerima

- **Pemilik, Manajer, Pembukuan, dan Pengamat:** semua catatan.
- **Kasir dan Petugas stok:** semua catatan kecuali cashLedger, payables, fixedAssets, dan meta bagian saldo awal. Kolom harga pokok di catalog dan recipes dikosongkan sebelum dikirim.

Aturan detail per kolom boleh menyusul. Untuk tahap pertama, cukup aturan per collection di atas.

### Isi baru di 1.5.1

Semua isi baru ini ada di kolom data (JSON) pada collection yang sudah ada, jadi tidak perlu tabel atau collection baru. Dicatat di sini supaya penyaringan per peran tidak terlewat:
- catalog: optionGroups (pilihan produk dengan priceDelta, materials, dan durationMinutes), tierPrices, sellPacks, minQty, feeItem.
- materials: packUnits (kemasan bahan, mis. dus isi 12 liter).
- sales, di setiap baris (lines): lineKey, options (pilihan yang dibeli, termasuk salinan materials), packName dan packContains (dijual per kemasan). Di tingkat nota: recordedAt (penjualan yang lupa dicatat).
- cashLedger: kategori baru belanja_harian (belanja bahan tanpa catat stok).
- meta: openingDeposits (uang muka pelanggan dari saldo awal) dan blockSaleWhenOut (tolak penjualan bila bahan habis, pengaturan usaha).
- Harga pokok yang dikosongkan untuk Kasir dan Petugas stok juga mencakup bahan di optionGroups, karena jumlah bahan bisa dipakai menebak modal.

## 6a. Notifikasi

Pengingat terjadwal disusun di HP. Server hanya meneruskan kabar kejadian ke anggota lain.

### Mendaftarkan token notifikasi HP

- Dikirim: id HP, token Firebase Cloud Messaging, dan sistem operasi.
- Dipanggil saat masuk akun dan setiap token berganti. Token dihapus saat keluar atau saat HP dikeluarkan.

### Pilihan notifikasi anggota

- Membaca dan mengubah pilihan milik sendiri: jenis kabar yang diterima, dan jam tenang.
- Pemilik membaca dan mengubah batas usaha: batas selisih laci, batas uang keluar besar, dan izin menyertakan angka rupiah.

### Mengirim kabar kejadian

- Dikirim HP bersama, atau tepat setelah, catatan yang memicunya.
- Isi: jenis kabar, id catatan terkait, judul dan teks singkat yang sudah disusun HP, layar tujuan, dan angka rupiah bila diizinkan.
- Jenis kabar tahap pertama: struk_dibatalkan, selisih_laci, selisih_opname, uang_keluar_besar, minta_persetujuan, pesanan_diubah, anggota_baru, hp_baru.
- Server memeriksa bahwa pengirim memang boleh membuat catatan itu, lalu menentukan penerima: anggota yang perannya cocok, menyalakan jenis itu, dan bukan pengirimnya.
- Kabar di jam tenang ditahan, kecuali minta_persetujuan.
- Server tidak menyimpan isi kabar setelah terkirim, cukup jenis, waktu, dan jumlah penerima.

## 7. Keamanan dan privasi

1. Data PeKa disimpan terpisah dari data anggota InfiArtt, misalnya di database atau skema sendiri.
2. Batas permintaan per akun, untuk mencegah penyalahgunaan.
3. Isi catatan usaha tidak ditulis ke log server.
4. Cadangan database harian, disimpan di lokasi lain.
5. Pengguna PeKa boleh mendaftar walau bukan anggota InfiArtt.
6. Ada halaman kebijakan privasi yang bisa dibuka dari aplikasi. Ini diwajibkan Google untuk fitur masuk dengan Google.

## 8. Tahap pengerjaan

### Tahap 1: satu pemilik, beberapa HP

- Masuk dengan Google, perpanjang tanda akses, keluar, dan data akun sendiri.
- Membuat dan melihat usaha.
- Mendaftarkan HP.
- Kirim dan tarik catatan, tanpa pemeriksaan peran karena semua pengguna adalah Pemilik.

### Tahap 2: tim

- Anggota, undangan, peran, dan PIN.
- Pemeriksaan hak akses saat mengirim dan menerima.
- Token notifikasi, pilihan notifikasi, dan kabar kejadian.

### Tahap 3: pelengkap

- Unduh semua data dan hapus usaha.
- Riwayat perubahan bisa dilihat Pemilik.

## Pertanyaan untuk tim IT

1. Siapa yang membuat API-nya: tim IT, Aswar, atau bersama?
2. Apakah akun InfiArtt bisa dibuka untuk umum?
3. Domain apa yang akan dipakai?
4. Berapa ruang disk yang boleh dipakai PeKa?
5. Apakah sudah ada akun Google Cloud InfiArtt untuk masuk dengan Google?
