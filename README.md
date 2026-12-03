# PeKa — Kasir dan Pembukuan Usaha

> *Kasir yang peka, usaha yang terbaca.*

**PeKa** (Kasir dan Pembukuan Usaha) adalah aplikasi khusus **kas usaha**, bukan pencatat keuangan pribadi atau rumah tangga. Isinya kasir, stok bahan, resep, dan pembukuan untuk **usaha apa pun** (produk maupun jasa), dirancang inklusif sejak awal: ramah **Android TalkBack**, *low vision*, lansia, dan pengguna yang belum lancar memakai HP. Tampilannya mengikuti pedoman infiApp: huruf Atkinson Hyperlegible, kontras teks minimal 7:1, tab bawah dengan ikon dan teks, serta pemberitahuan yang tampil, dibacakan, dan berbunyi. Dibuat oleh Aswar.


## Fitur Utama

1. **Kasir *Live* (POS) Ramah TalkBack:**
   - Komponen input & tombol **Android Native** (`>= 48 dp`) tanpa *drag-and-drop*.
   - **Pengumuman Suara Ringkas:** Saat mengetuk tambah/kurang menu hanya membacakan nama pendek & jumlah (mis. `"Kopi Susu, 2"`), sedangkan total belanja dibacakan utuh saat *swipe* ke bar bawah (`"Ringkasan transaksi: 3 item, sejumlah 48 ribu rupiah"`).
   - Mendukung **Tunai** (tombol pecahan uang cepat & hitung kembalian otomatis), **QRIS**, **Transfer**, **Pre-Order / Kasbon (DP)**, serta **Buka/Tutup Shift Laci Kasir**.
2. **Cetak Struk via Printer *Thermal* Bluetooth (ESC/POS 58mm & 80mm):**
   - Mendukung printer saku tanpa tinta bermerek umum (*Eppos, Panda, VSC, Iware, RPP02N*), cetak langsung lewat Bluetooth dari modul Kotlin sendiri (printer yang sudah di-pairing), saklar **Cetak Otomatis Saat Transaksi Lunas**, **Riwayat Nota** dengan cetak ulang dan **batalkan nota** (stok dan uang dikembalikan otomatis), jalur *RawBT ESC/POS Intent*, cetak PDF sistem, dan kirim nota WhatsApp.
3. **Daftar Resep & SOP Terbuka untuk Semua User + HPP Fleksibel 3-Mode:**
   - Semua anggota dapat membuka takaran bahan standar dan **Mode Panduan Langkah-demi-Langkah Bersuara**.
   - **3 Mode HPP Fleksibel (Tidak Mengunci Harga Jual):** *(1) Belum Diisi / Rp 0*, *(2) Taksiran Manual*, atau *(3) Otomatis dari Takaran Resep & Harga Bahan Supply Chain*.
4. **Manajemen Supply Chain UMKM:**
   - Konversi satuan beli grosir (`kg`, `liter`, `slop`) ke satuan pakai resep (`gram`, `ml`, `pcs`) dengan *Moving Average Cost*.
   - Pemisahan stok **Gudang Basecamp Rungkut** vs **Stan Bazar**, peringatan stok menipis (*Reorder Point*), FIFO, serta **Stok Opname / Catat Bahan Rusak (*Waste*)**.
5. **Keuangan UMKM Berstandar SAK EMKM:**
   - Pemisahan saldo dompet (*Laci Tunai*, *QRIS Usaha*, *Bank Usaha*) + pindah saldo antar-dompet.
   - Buku Uang Masuk & Keluar, Buku Piutang PO & Utang Supplier, Akumulasi Bagi Hasil Barista/Terapis, Laporan **Arus Kas 3 Aktivitas**, serta **Laporan Laba Rugi & Neraca**.
6. **Offline-First SQLite + Sinkronisasi Cepat Google Sheets REST API v4:**
   - Semua transaksi tersimpan instan (`0,01 detik`) di database **SQLite HP** walau sinyal bazar mati.
   - Sinkronisasi langsung ke `sheets.googleapis.com` (`values:batchUpdate`) tanpa *cold-start* Google Apps Script, otomatis mendeteksi hak akses Google Drive (*Editor* vs *Viewer*).

---

## Cara Menjalankan & Build APK Android

```bash
cd kmh-bisnis-pos
npm install

# Menjalankan server pengembangan Expo
npm run start

# Menjalankan di emulator / HP Android (Development Build untuk modul Bluetooth Native)
npx expo prebuild --platform android
npx expo run:android
```

## Cara Mengaktifkan Sinkronisasi Google Drive / Spreadsheet (OAuth 2.0)

1. Buka Google Cloud Console (gratis), aktifkan **Google Sheets API** dan **Google Drive API**.
2. Buat kredensial **OAuth 2.0 Client ID** bertipe Android (package: `org.komunitasmatahati.bisnispos`) / Web, lalu tempel Client ID ke tab **Printer & Cloud** di aplikasi.
3. Tekan **Login dengan Akun Google**, lalu tekan **Buat Spreadsheet Baru di Drive** (atau tempel link Spreadsheet yang sudah di-*share* ke anggota).
