/**
 * Angka BPS per provinsi untuk batas bawah upah usaha mikro dan kecil (PP 36 Tahun 2021 Pasal 36).
 * Diperbarui tiap tahun lewat versi aplikasi baru.
 *
 * - povertyCity / povertyRural: Garis Kemiskinan Maret 2026, rupiah per kapita per bulan,
 *   perkotaan dan perdesaan. DKI Jakarta tidak punya daerah perdesaan (0).
 *   Sumber: bps.go.id, tabel Garis Kemiskinan (Rupiah/Kapita/Bulan) Menurut Provinsi dan Daerah.
 * - consumption: Rata-rata pengeluaran per kapita sebulan 2025, perkotaan dan perdesaan, makanan dan bukan makanan.
 *   Sumber: bps.go.id, tabel Rata-rata Pengeluaran per Kapita Sebulan Makanan dan Bukan Makanan
 *   di Daerah Perkotaan dan Perdesaan Menurut Provinsi (rupiah), 2025.
 */
export interface ProvinceWageData {
  id: string;
  name: string;
  povertyCity: number;
  povertyRural: number;
  consumption: number;
}

export const BPS_DATA_PERIOD = 'Garis kemiskinan Maret 2026 dan rata-rata pengeluaran 2025';

export const PROVINCE_WAGE_DATA: ProvinceWageData[] = [
  { id: 'aceh', name: 'Aceh', povertyCity: 783774, povertyRural: 719868, consumption: 1299756 },
  { id: 'sumatera-utara', name: 'Sumatera Utara', povertyCity: 783980, povertyRural: 690747, consumption: 1397887 },
  { id: 'sumatera-barat', name: 'Sumatera Barat', povertyCity: 828548, povertyRural: 786275, consumption: 1542109 },
  { id: 'riau', name: 'Riau', povertyCity: 808860, povertyRural: 725444, consumption: 1610427 },
  { id: 'jambi', name: 'Jambi', povertyCity: 849779, povertyRural: 693544, consumption: 1477104 },
  { id: 'sumatera-selatan', name: 'Sumatera Selatan', povertyCity: 674243, povertyRural: 603188, consumption: 1283538 },
  { id: 'bengkulu', name: 'Bengkulu', povertyCity: 800966, povertyRural: 703893, consumption: 1498744 },
  { id: 'lampung', name: 'Lampung', povertyCity: 708693, povertyRural: 631717, consumption: 1239613 },
  { id: 'kepulauan-bangka-belitung', name: 'Kepulauan Bangka Belitung', povertyCity: 988041, povertyRural: 1044293, consumption: 1765551 },
  { id: 'kepulauan-riau', name: 'Kepulauan Riau', povertyCity: 892874, povertyRural: 872409, consumption: 2468319 },
  { id: 'dki-jakarta', name: 'DKI Jakarta', povertyCity: 925525, povertyRural: 0, consumption: 2962412 },
  { id: 'jawa-barat', name: 'Jawa Barat', povertyCity: 614642, povertyRural: 590122, consumption: 1724367 },
  { id: 'jawa-tengah', name: 'Jawa Tengah', povertyCity: 605775, povertyRural: 586235, consumption: 1337028 },
  { id: 'di-yogyakarta', name: 'DI Yogyakarta', povertyCity: 704034, povertyRural: 580455, consumption: 1843212 },
  { id: 'jawa-timur', name: 'Jawa Timur', povertyCity: 630615, povertyRural: 582791, consumption: 1419140 },
  { id: 'banten', name: 'Banten', povertyCity: 765739, povertyRural: 687893, consumption: 1750546 },
  { id: 'bali', name: 'Bali', povertyCity: 700088, povertyRural: 605443, consumption: 1964618 },
  { id: 'nusa-tenggara-barat', name: 'Nusa Tenggara Barat', povertyCity: 627931, povertyRural: 583338, consumption: 1402118 },
  { id: 'nusa-tenggara-timur', name: 'Nusa Tenggara Timur', povertyCity: 716239, povertyRural: 538242, consumption: 1028875 },
  { id: 'kalimantan-barat', name: 'Kalimantan Barat', povertyCity: 746739, povertyRural: 632955, consumption: 1469934 },
  { id: 'kalimantan-tengah', name: 'Kalimantan Tengah', povertyCity: 707784, povertyRural: 734090, consumption: 1596165 },
  { id: 'kalimantan-selatan', name: 'Kalimantan Selatan', povertyCity: 717299, povertyRural: 708876, consumption: 1603501 },
  { id: 'kalimantan-timur', name: 'Kalimantan Timur', povertyCity: 948193, povertyRural: 907115, consumption: 2117354 },
  { id: 'kalimantan-utara', name: 'Kalimantan Utara', povertyCity: 980036, povertyRural: 893065, consumption: 1726451 },
  { id: 'sulawesi-utara', name: 'Sulawesi Utara', povertyCity: 598607, povertyRural: 552951, consumption: 1410504 },
  { id: 'sulawesi-tengah', name: 'Sulawesi Tengah', povertyCity: 693745, povertyRural: 680675, consumption: 1256394 },
  { id: 'sulawesi-selatan', name: 'Sulawesi Selatan', povertyCity: 557744, povertyRural: 527001, consumption: 1358821 },
  { id: 'sulawesi-tenggara', name: 'Sulawesi Tenggara', povertyCity: 576666, povertyRural: 508813, consumption: 1325085 },
  { id: 'gorontalo', name: 'Gorontalo', povertyCity: 542685, povertyRural: 527985, consumption: 1315738 },
  { id: 'sulawesi-barat', name: 'Sulawesi Barat', povertyCity: 516088, povertyRural: 520285, consumption: 1069314 },
  { id: 'maluku', name: 'Maluku', povertyCity: 858681, povertyRural: 798733, consumption: 1398498 },
  { id: 'maluku-utara', name: 'Maluku Utara', povertyCity: 788191, povertyRural: 697031, consumption: 1492532 },
  { id: 'papua-barat', name: 'Papua Barat', povertyCity: 1038279, povertyRural: 844986, consumption: 1705338 },
  { id: 'papua-barat-daya', name: 'Papua Barat Daya', povertyCity: 898362, povertyRural: 831427, consumption: 1816875 },
  { id: 'papua', name: 'Papua', povertyCity: 857366, povertyRural: 639224, consumption: 1810767 },
  { id: 'papua-selatan', name: 'Papua Selatan', povertyCity: 782742, povertyRural: 521049, consumption: 1517419 },
  { id: 'papua-tengah', name: 'Papua Tengah', povertyCity: 1122713, povertyRural: 835883, consumption: 1459088 },
  { id: 'papua-pegunungan', name: 'Papua Pegunungan', povertyCity: 1602080, povertyRural: 1229735, consumption: 1941997 },
];
