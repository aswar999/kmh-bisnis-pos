/**
 * Suara antarmuka PeKa, dibuat dari nada sintetis. Jalankan: node tools/sounds/generate-sounds.js
 *
 * Gaya PeKa (berbeda dari infiApp, tapi mengikuti aturan yang sama):
 * - Satu keluarga: warna bunyi kayu seperti marimba, hangat dan tidak menusuk.
 * - Satu kunci nada: G mayor (G, B, D). Naik berarti berhasil, turun berarti gagal atau berkurang.
 * - Makin sering diputar, makin pendek dan pelan (tambah dan kurangi barang hampir tak terasa).
 * - Hanya "lunas" yang istimewa: arpeggio naik dengan satu denting kecil sebagai isyarat uang.
 * - Pendek, supaya tidak menutupi suara TalkBack. WAV mono 16-bit 44,1 kHz.
 */
const fs = require('fs');
const path = require('path');

const RATE = 44100;
const NYQUIST = RATE / 2;

// Nada G mayor
const N = {
  G4: 392.0,
  A4: 440.0,
  B4: 493.88,
  D5: 587.33,
  E5: 659.25,
  G5: 783.99,
  B5: 987.77,
  D6: 1174.66,
  G6: 1567.98,
  B6: 1975.53,
};

let seed = 11;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * 2 - 1;

/**
 * Satu pukulan marimba: nada dasar dan dua nada atas khas bilah kayu (sekitar 4x dan 10x),
 * nada atas meluruh jauh lebih cepat, ditambah ketukan pemukul yang sangat singkat.
 * soft: 0..1, makin besar makin lembut (nada atas makin redup).
 */
function marimba(freq, ms, { soft = 0.3, ring = 1 } = {}) {
  const n = Math.round((RATE * ms) / 1000);
  const out = new Float32Array(n);
  // Nada tinggi berbunyi lebih singkat, seperti bilah kayu sungguhan
  const base = (6 + freq / 260) / ring;
  const partials = [
    [1, 1, base],
    [3.93, 0.32 * (1 - soft), base * 3.2],
    [9.2, 0.1 * (1 - soft), base * 6],
  ];
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const attack = Math.min(1, i / (RATE * 0.0025));
    let v = 0;
    for (const [ratio, amp, decay] of partials) {
      const f = freq * ratio;
      if (f >= NYQUIST * 0.9) continue;
      v += amp * Math.exp(-decay * t) * Math.sin(2 * Math.PI * f * t);
    }
    // Ketukan pemukul: derau lembut 4 ms
    if (t < 0.004) {
      lp += 0.25 * (rand() - lp);
      v += lp * 0.25 * (1 - t / 0.004) * (1 - soft);
    }
    // Ujung dihaluskan supaya tidak klik
    const tail = Math.min(1, (n - i) / (RATE * 0.01));
    out[i] = v * attack * tail;
  }
  return out;
}

/** Denting kecil seperti gelas atau koin halus, untuk isyarat uang di "lunas". */
function chime(freq, ms) {
  const n = Math.round((RATE * ms) / 1000);
  const out = new Float32Array(n);
  const partials = [
    [1, 1, 9],
    [2.4, 0.35, 16],
    [4.1, 0.12, 26],
  ];
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const attack = Math.min(1, i / (RATE * 0.002));
    let v = 0;
    for (const [ratio, amp, decay] of partials) {
      const f = freq * ratio;
      if (f >= NYQUIST * 0.9) continue;
      v += amp * Math.exp(-decay * t) * Math.sin(2 * Math.PI * f * t);
    }
    out[i] = v * attack * Math.min(1, (n - i) / (RATE * 0.01));
  }
  return out;
}

/** Tumpuk beberapa bunyi dengan waktu mulai (ms) dan kekerasan masing-masing. */
function layer(items) {
  const len = Math.max(...items.map(([at, p]) => Math.round((RATE * at) / 1000) + p.length));
  const out = new Float32Array(len);
  items.forEach(([at, p, gain = 1]) => {
    const o = Math.round((RATE * at) / 1000);
    p.forEach((v, i) => (out[o + i] += v * gain));
  });
  return out;
}

/** Gema ruangan tipis supaya tidak terdengar kering seperti mesin. */
function room(samples) {
  const taps = [
    [0.019, 0.16],
    [0.031, 0.11],
    [0.047, 0.07],
  ];
  const extra = Math.round(RATE * 0.06);
  const out = new Float32Array(samples.length + extra);
  out.set(samples);
  for (const [sec, g] of taps) {
    const d = Math.round(RATE * sec);
    let lp = 0;
    for (let i = 0; i < samples.length; i++) {
      lp += 0.35 * (samples[i] - lp);
      out[i + d] += lp * g;
    }
  }
  return out;
}

/**
 * Simpan WAV. peak menentukan kekerasan (0..1). Suara yang sering diputar dibuat lebih pelan.
 */
function writeWav(name, samples, peak) {
  const s = room(samples);
  let max = 0;
  s.forEach((v) => (max = Math.max(max, Math.abs(v))));
  const gain = max > 0 ? peak / max : 0;
  const data = Buffer.alloc(s.length * 2);
  s.forEach((v, i) => data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v * gain * 32767))), i * 2));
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
  console.log(name, Math.round((s.length / RATE) * 1000) + ' ms');
}

// Tambah barang ke keranjang (paling sering): satu ketukan kayu lembut
writeWav('add', marimba(N.D6, 120, { soft: 0.6 }), 0.2);
// Kurangi barang: ketukan yang sama, satu nada lebih rendah
writeWav('remove', marimba(N.B5, 120, { soft: 0.6 }), 0.18);
// Tersimpan: dua nada naik (G lalu D)
writeWav('saved', layer([[0, marimba(N.G5, 220)], [80, marimba(N.D6, 280)]]), 0.34);
// Terkirim (struk, laporan, tiket): dua nada cepat dan ringan, naik tinggi
writeWav('sent', layer([[0, marimba(N.B5, 160, { soft: 0.5 })], [55, marimba(N.G6, 220, { soft: 0.5 })]]), 0.3);
// Berhasil: tiga nada naik G-B-D
writeWav(
  'success',
  layer([
    [0, marimba(N.G5, 220)],
    [70, marimba(N.B5, 220)],
    [140, marimba(N.D6, 320)],
  ]),
  0.36
);
// Lunas (momen istimewa, sekali per transaksi): G-B-D-G naik, ditutup denting kecil
writeWav(
  'paid',
  layer([
    [0, marimba(N.G5, 240, { ring: 1.2 })],
    [70, marimba(N.B5, 240, { ring: 1.2 })],
    [140, marimba(N.D6, 260, { ring: 1.2 })],
    [210, marimba(N.G6, 330, { ring: 1.4 })],
    [290, chime(N.B6 * 2, 230), 0.22],
  ]),
  0.42
);
// Peringatan: dua nada tengah yang sama, netral
writeWav('warning', layer([[0, marimba(N.B5, 160, { soft: 0.2 })], [170, marimba(N.B5, 220, { soft: 0.2 })]]), 0.34);
// Gagal: dua nada turun yang lembut (D lalu A rendah), tidak menakutkan
writeWav('error', layer([[0, marimba(N.D5, 220, { soft: 0.5 })], [150, marimba(N.A4, 360, { soft: 0.5, ring: 1.2 })]]), 0.4);
// Kabar baru (balasan Tiket Bantuan): dua nada tinggi turun, seperti panggilan halus
writeWav('notify', layer([[0, marimba(N.G6, 220, { soft: 0.3 })], [110, marimba(N.D6, 320, { soft: 0.3 })]]), 0.32);
