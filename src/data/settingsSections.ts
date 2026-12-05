import type { SettingsSection } from '../screens/PrinterAndCloudScreen';

export interface SettingsEntry {
  id: SettingsSection | 'tentang' | 'glosarium' | 'biaya-lain' | 'bantu-hitung' | 'saldo-awal' | 'notifikasi' | 'promo';
  title: string;
  description: string;
}

/** Daftar kelompok Pengaturan, dikelompokkan seperti pengaturan aplikasi pada umumnya. */
export const SETTINGS_GROUPS: { heading: string; items: SettingsEntry[] }[] = [
  {
    heading: 'Usaha',
    items: [
      { id: 'usaha', title: 'Profil Usaha', description: 'Nama usaha dan unit usaha' },
      { id: 'saldo-awal', title: 'Saldo Awal', description: 'Uang, stok, alat, piutang, dan utang saat mulai memakai PeKa' },
      { id: 'promo', title: 'Diskon dan Promo', description: 'Simpan diskon yang sering dipakai di Kasir' },
      { id: 'bantu-hitung', title: 'Bantu Hitung', description: 'Harga jual, gaji karyawan, dan bagi hasil acara' },
      { id: 'biaya-lain', title: 'Biaya Lain dan Harga', description: 'Hitung modal penuh tiap produk dan titik impas usaha' },
      { id: 'struk', title: 'Struk dan Printer', description: 'Printer Bluetooth, logo, dan isi struk' },
    ],
  },
  {
    heading: 'Aplikasi',
    items: [
      { id: 'tampilan', title: 'Tampilan', description: 'Tema warna, ukuran teks, dan jenis huruf' },
      { id: 'suara', title: 'Suara dan Getar', description: 'Bunyi dan getar saat berhasil atau gagal' },
      { id: 'notifikasi', title: 'Notifikasi dan Pengingat', description: 'Pengingat pesanan, stok, shift, dan pembaruan aplikasi' },
      { id: 'sinkron', title: 'Cadangan Data', description: 'Simpan dan ambil data dari Google Sheets' },
      { id: 'pembaruan', title: 'Pembaruan Aplikasi', description: 'Periksa dan pasang versi terbaru' },
    ],
  },
  {
    heading: 'Data',
    items: [{ id: 'data', title: 'Simulasi dan Pengosongan', description: 'Muat contoh usaha atau kosongkan semua data' }],
  },
  {
    heading: 'Bantuan',
    items: [
      { id: 'bantuan', title: 'Tiket Bantuan', description: 'Laporkan masalah atau kirim saran ke tim' },
      { id: 'glosarium', title: 'Glosarium', description: 'Arti istilah pembukuan dengan bahasa sehari-hari' },
      { id: 'tentang', title: 'Tentang PeKa', description: 'Versi aplikasi dan pembuat' },
    ],
  },
];

export function settingsTitle(id: string): string {
  for (const g of SETTINGS_GROUPS) {
    const hit = g.items.find((i) => i.id === id);
    if (hit) return hit.title;
  }
  return 'Pengaturan';
}
