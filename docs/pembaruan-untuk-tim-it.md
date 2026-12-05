# Pembaruan untuk Tim IT InfiArtt

Ringkasan perubahan sejak dokumen pengantar, kebutuhan API, dan rancangan sistem akun dikirim pada 4 Desember 2026. Rinciannya ada di kedua dokumen itu, versi terbaru.

## 5 Desember 2026

### Jadwal pindah ke InfiArtt
- PeKa 1.5.1 terbit lebih dulu dari repo lama, dengan identitas aplikasi lama, sebagai pembaruan biasa.
- Pindah ke InfiArtt, bersama keystore dan identitas aplikasi baru, dijadwalkan untuk 1.5.2.
- Usulan identitas baru: com.infiartt.peka, mengikuti pola infiApp. Mohon dikonfirmasi.

### Kebutuhan build
Rinciannya di rancangan-sistem-akun.md, bagian Kebutuhan build di server InfiArtt.
- Satu kali build menghasilkan empat APK: universal, arm64-v8a, armeabi-v7a, dan Dev Client.
- APK rilis dirakit dengan -PreactNativeArchitectures=armeabi-v7a,arm64-v8a dan -PpekaAbiSplits.
- Sebelum merakit, typecheck, lint, dan semua tes otomatis dijalankan.
- Build rilis dan Dev Client bisa lebih dari 45 menit. Cache Gradle sebaiknya disimpan antar-build.
- Nama berkas di repo rilis publik wajib tetap, karena pembaruan di dalam aplikasi memilih APK dari namanya. APK universal diunggah paling awal.
- Keystore baru disimpan di luar GitHub, dengan cadangan.

### Kebutuhan API
Rinciannya di kebutuhan-api.md, bagian 5 dan 6.
- Bentuk sinkron tidak berubah. Semua isi baru masuk kolom data (JSON) pada collection yang sudah ada.
- Harga di catalog kini juga mencakup harga pilihan produk, harga grosir, dan harga per kemasan. Kasir dan petugas stok tidak boleh mengubah semuanya.
- Saldo awal kini punya uang muka pelanggan, yang hanya boleh diubah pemilik.
- Kasir bisa mencatat penjualan dengan tanggal kemarin. Batasannya per peran masih akan diputuskan; untuk tahap pertama, server cukup menolak tanggal di masa depan.
- Nota lama bisa dilunasi dari uang muka lama tanpa uang masuk. Ini termasuk perubahan yang diizinkan, seperti pelunasan piutang.

### Pertanyaan yang masih menunggu jawaban
1. Siapa yang membuat API.
2. Domain yang dipakai.
3. Ruang disk server, termasuk untuk build.
4. Akun Google Cloud untuk masuk dengan Google dan cadangan Spreadsheet.
5. Nama identitas aplikasi.
6. Tempat menyimpan keystore baru.
