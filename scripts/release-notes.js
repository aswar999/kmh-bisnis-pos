// Mencetak isi rilis GitHub untuk satu versi: bagian "## Versi X" dari docs/catatan-rilis.md,
// ditambah petunjuk unduhan. Isi inilah yang tampil di "Apa yang Baru" di dalam aplikasi.
// Pemakaian: node scripts/release-notes.js 1.5.0 > release-notes.md
const fs = require('fs');
const path = require('path');

const ver = process.argv[2];
if (!ver) {
  console.error('Tulis nomor versi, mis. node scripts/release-notes.js 1.5.0');
  process.exit(1);
}

const md = fs.readFileSync(path.join(__dirname, '..', 'docs', 'catatan-rilis.md'), 'utf8').split(/\r?\n/);
const start = md.findIndex((l) => l.trim() === `## Versi ${ver}`);
let notes = '';
if (start >= 0) {
  const rest = md.slice(start + 1);
  const end = rest.findIndex((l) => /^## /.test(l));
  notes = (end >= 0 ? rest.slice(0, end) : rest).join('\n').trim();
} else {
  console.error(`::warning::Catatan untuk versi ${ver} tidak ada di docs/catatan-rilis.md`);
}

const download = [
  '---',
  `- Untuk pemilik usaha dan kasir: tekan Cek Pembaruan di dalam aplikasi, yang otomatis memilih APK yang cocok dengan HP. Untuk unduh manual, pilih peka-release-v${ver}.apk, yang bisa dipasang di semua HP.`,
  `- APK lebih kecil, sekitar 30 MB: peka-release-v${ver}-arm64-v8a.apk untuk kebanyakan HP, atau -armeabi-v7a.apk untuk HP lama 32-bit.`,
  '- Untuk pengembang: peka-dev-client.apk dipakai bersama npx expo start --dev-client.',
].join('\n');

process.stdout.write(`${notes ? `${notes}\n\n` : ''}${download}\n`);
