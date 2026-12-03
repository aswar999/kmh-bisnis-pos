/**
 * Membuat suara antarmuka PeKa (WAV mono 16-bit 22050 Hz) dari nada sintetis.
 * Jalankan: node tools/sounds/generate-sounds.js
 * Tema: alat pindai, kalkulator, koin, laci dan bel kasir, stempel buku, kertas.
 * Semua suara pendek dan pelan, supaya tidak menutupi suara TalkBack.
 */
const fs = require('fs');
const path = require('path');

const RATE = 22050;
const PEAK = 0.42;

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

// ---------- Bahan suara bertema usaha dan keuangan ----------

/** Pembangkit acak tetap, supaya hasil sama setiap dijalankan. */
let seed = 7;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * 2 - 1;

/** Logam (koin, bel toko): beberapa nada tidak selaras, nada tinggi meluruh lebih cepat. */
function metal(freq, ms, partials) {
  const n = Math.round((RATE * ms) / 1000);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const attack = Math.min(1, i / (RATE * 0.0015));
    let v = 0;
    partials.forEach(([ratio, amp, decay]) => (v += amp * Math.exp(-decay * t) * Math.sin(2 * Math.PI * freq * ratio * t)));
    out[i] = v * attack;
  }
  return out;
}

/** Satu koin jatuh di meja. */
const coin = (freq = 2200, ms = 260) =>
  metal(freq, ms, [
    [1, 1, 14],
    [1.58, 0.6, 20],
    [2.37, 0.35, 28],
    [3.1, 0.2, 36],
  ]);

/** Bel kasir atau bel meja layanan. */
const shopBell = (freq, ms) =>
  metal(freq, ms, [
    [1, 1, 5],
    [2.32, 0.45, 9],
    [4.25, 0.2, 16],
  ]);

/** Desis berwarna (kertas, laci): derau disaring, kecerahan bergeser dari b1 ke b2 (0..1). */
function hiss(ms, b1, b2, shape = (p) => Math.sin(Math.PI * p)) {
  const n = Math.round((RATE * ms) / 1000);
  const out = new Float32Array(n);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const p = i / n;
    const k = 0.02 + 0.6 * (b1 + (b2 - b1) * p);
    lp += k * (rand() - lp);
    out[i] = lp * shape(p);
  }
  return out;
}

/** Hentakan rendah (cap stempel, laci tertutup). */
function thud(freq, ms) {
  const n = Math.round((RATE * ms) / 1000);
  const out = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const f = freq * (1 + 0.6 * Math.exp(-t * 60));
    phase += (2 * Math.PI * f) / RATE;
    out[i] = Math.sin(phase) * Math.exp(-t * 28) * Math.min(1, i / (RATE * 0.001));
  }
  return out;
}

/** Bunyi bip alat pindai: nada rata, ujung dihaluskan supaya tidak klik. */
function beep(freq, ms, { square = 0.15 } = {}) {
  const n = Math.round((RATE * ms) / 1000);
  const out = new Float32Array(n);
  const edge = RATE * 0.006;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const env = Math.min(1, i / edge, (n - i) / edge);
    out[i] = (Math.sin(2 * Math.PI * freq * t) + square * Math.sin(2 * Math.PI * freq * 3 * t)) * env;
  }
  return out;
}

const scale = (p, g) => p.map((v) => v * g);

// Barang masuk keranjang: bip alat pindai barcode
writeWav('add', beep(1760, 70));
// Barang dikurangi: dua ketukan tombol kalkulator, turun
writeWav('remove', join(beep(1175, 35, { square: 0.3 }), silence(35), beep(784, 45, { square: 0.3 })));
// Berhasil: satu koin jatuh dan memantul
writeWav('success', layer([[0, coin(2200, 260)], [95, scale(coin(2350, 200), 0.45)]]));
// Tersimpan di buku: cap stempel lalu ketukan pena
writeWav('saved', layer([[0, thud(150, 130)], [0, scale(hiss(30, 0.5, 0.1), 0.5)], [120, scale(beep(1568, 40, { square: 0 }), 0.35)]]));
// Terkirim (struk, laporan): kertas digeser, lalu nada naik kecil
writeWav('sent', layer([[0, hiss(200, 0.15, 0.85)], [170, scale(sweep(900, 1500, 90), 0.5)]]));
// Lunas: laci kasir terbuka, bel kasir, lalu koin
writeWav(
  'paid',
  layer([
    [0, scale(hiss(70, 0.3, 0.05, (p) => Math.exp(-p * 4)), 0.9)],
    [0, scale(thud(110, 90), 0.6)],
    [60, shopBell(2637, 520)],
    [260, scale(coin(2250, 220), 0.5)],
    [340, scale(coin(2450, 200), 0.4)],
    [420, scale(coin(2100, 220), 0.35)],
  ])
);
// Peringatan: dua bip kalkulator nada tengah
writeWav('warning', join(beep(880, 110, { square: 0.25 }), silence(70), beep(880, 140, { square: 0.25 })));
// Gagal: dengung rendah seperti kartu ditolak mesin EDC
writeWav('error', join(beep(330, 160, { square: 0.5 }), silence(50), beep(247, 230, { square: 0.5 })));
// Kabar baru (balasan Tiket Bantuan): bel meja layanan
writeWav('notify', shopBell(2093, 650));
