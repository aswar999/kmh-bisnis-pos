/**
 * Membuat suara antarmuka PeKa (WAV mono 16-bit 22050 Hz) dari nada sintetis.
 * Jalankan: node tools/sounds/generate-sounds.js
 * Semua suara pendek dan pelan, supaya tidak menutupi suara TalkBack.
 */
const fs = require('fs');
const path = require('path');

const RATE = 22050;
const PEAK = 0.42;

/** Nada lonceng: nada dasar + harmoni, naik cepat lalu meluruh. */
function bell(freq, ms, { harmonics = [1, 0.35, 0.12], decay = 6 } = {}) {
  const n = Math.round((RATE * ms) / 1000);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const attack = Math.min(1, i / (RATE * 0.004));
    const env = attack * Math.exp((-decay * i) / n);
    let v = 0;
    harmonics.forEach((a, h) => (v += a * Math.sin(2 * Math.PI * freq * (h + 1) * t)));
    out[i] = v * env;
  }
  return out;
}

/** Nada geser dari f1 ke f2. */
function sweep(f1, f2, ms) {
  const n = Math.round((RATE * ms) / 1000);
  const out = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const p = i / n;
    const f = f1 + (f2 - f1) * p;
    phase += (2 * Math.PI * f) / RATE;
    const env = Math.min(1, i / (RATE * 0.005)) * Math.sin(Math.PI * Math.min(1, p * 1.05));
    out[i] = Math.sin(phase) * env;
  }
  return out;
}

const silence = (ms) => new Float32Array(Math.round((RATE * ms) / 1000));

function join(...parts) {
  const total = parts.reduce((a, p) => a + p.length, 0);
  const out = new Float32Array(total);
  let o = 0;
  parts.forEach((p) => {
    out.set(p, o);
    o += p.length;
  });
  return out;
}

/** Tumpuk beberapa bagian dengan jeda mulai (ms), untuk nada yang saling menyambung. */
function layer(items) {
  const len = Math.max(...items.map(([at, p]) => Math.round((RATE * at) / 1000) + p.length));
  const out = new Float32Array(len);
  items.forEach(([at, p]) => {
    const o = Math.round((RATE * at) / 1000);
    p.forEach((v, i) => (out[o + i] += v));
  });
  return out;
}

function writeWav(name, samples) {
  let max = 0;
  samples.forEach((v) => (max = Math.max(max, Math.abs(v))));
  const gain = max > 0 ? PEAK / max : 0;
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((v, i) => data.writeInt16LE(Math.round(v * gain * 32767), i * 2));
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(RATE * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(data.length, 40);
  const file = path.join(__dirname, '..', '..', 'assets', 'sounds', `${name}.wav`);
  fs.writeFileSync(file, Buffer.concat([h, data]));
  console.log(name, Math.round((samples.length / RATE) * 1000) + ' ms');
}

// Barang masuk keranjang: letupan kecil
writeWav('add', bell(1320, 70, { decay: 9, harmonics: [1, 0.2] }));
// Barang dikurangi atau dihapus dari keranjang: geser turun
writeWav('remove', sweep(900, 480, 110));
// Berhasil: dua nada naik
writeWav('success', layer([[0, bell(1047, 160)], [85, bell(1568, 220)]]));
// Tersimpan: satu lonceng lembut
writeWav('saved', bell(1319, 220, { decay: 7 }));
// Terkirim (struk, laporan): geser naik
writeWav('sent', sweep(620, 1400, 130));
// Transaksi lunas: tiga nada naik seperti mesin kasir
writeWav(
  'paid',
  layer([
    [0, bell(1047, 180)],
    [80, bell(1319, 180)],
    [160, bell(1568, 200)],
    [240, bell(2093, 360, { decay: 5, harmonics: [1, 0.25] })],
  ])
);
// Peringatan: nada tengah dua kali
writeWav('warning', join(bell(660, 110, { decay: 4 }), silence(50), bell(660, 140, { decay: 4 })));
// Gagal: dua nada rendah turun
writeWav(
  'error',
  join(
    bell(392, 150, { decay: 3, harmonics: [1, 0, 0.3] }),
    silence(30),
    bell(294, 220, { decay: 3, harmonics: [1, 0, 0.3] })
  )
);
// Kabar baru (misalnya balasan Tiket Bantuan): lonceng dua nada turun
writeWav('notify', layer([[0, bell(1568, 200)], [110, bell(1175, 300)]]));
