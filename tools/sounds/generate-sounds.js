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

/**
 * Satu benturan koin logam: beberapa nada tinggi yang tidak selaras (khas logam pipih),
 * meluruh cepat, diawali ketukan tajam yang sangat singkat. f0 sekitar 2,5 sampai 4,5 kHz.
 */
function coinHit(f0, ms, { gain = 1, dull = 0 } = {}) {
  const n = Math.round((RATE * ms) / 1000);
  const out = new Float32Array(n);
  const modes = [
    [1, 1, 30],
    [1.42, 0.7, 38],
    [1.91, 0.5, 46],
    [2.63, 0.32, 58],
    [3.37, 0.18, 70],
  ];
  const phase = modes.map(() => (rand() + 1) * Math.PI);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    let v = 0;
    modes.forEach(([ratio, amp, decay], k) => {
      const f = f0 * ratio;
      if (f >= NYQUIST * 0.9) return;
      const a = amp * (k > 1 ? 1 - dull : 1);
      v += a * Math.exp(-decay * (1 + dull) * t) * Math.sin(2 * Math.PI * f * t + phase[k]);
    });
    if (t < 0.0025) {
      lp += 0.5 * (rand() - lp);
      v += lp * 0.6 * (1 - t / 0.0025);
    }
    out[i] = v * gain * Math.min(1, (n - i) / (RATE * 0.008));
  }
  return out;
}

/**
 * Krincing: beberapa koin jatuh ke laci dan saling bersentuhan. Benturan makin rapat dan
 * makin pelan, seperti koin yang mengendap. Acak tetap supaya hasilnya sama setiap dibuat.
 */
function jingle(coins, { gain = 1 } = {}) {
  let s = 7;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const items = [];
  // Tiap koin punya "suara" sendiri, dan dipakai ulang untuk semua pantulannya
  const voices = Array.from({ length: coins }, () => ({ f0: 4200 + r() * 2600, seed: Math.floor(r() * 1e6) }));
  voices.forEach((v, c) => {
    const drop = c * (55 + r() * 35);
    // Pantulan: jeda makin pendek, makin pelan
    let t = drop;
    let gap = 38 + r() * 14;
    for (let b = 0; b < 4; b++) {
      items.push([t, realCoin(v.f0, v.seed + b, 180), gain * Math.pow(0.55, b) * (0.8 + r() * 0.2)]);
      // Koin bersenggolan dengan koin lain: "cring" ganda yang sangat rapat
      if (b === 0 && c > 0) items.push([t + 2 + r() * 3, realCoin(voices[c - 1].f0, v.seed + 99, 120), gain * 0.45]);
      t += gap;
      gap *= 0.62;
    }
  });
  // Koin terakhir berputar lalu diam: getar makin cepat dan makin pelan
  const last = voices[coins - 1];
  let t = coins * 70 + 120;
  let gap = 34;
  for (let k = 0; k < 14; k++) {
    items.push([t, realCoin(last.f0, last.seed + 200 + k, 70), gain * 0.32 * (1 - k / 16)]);
    t += gap;
    gap = Math.max(4, gap * 0.8);
  }
  return layer(items);
}

/**
 * Bunyi koin sungguhan: nada logam tinggi (4 sampai 7 kHz dan nada atasnya) yang tidak selaras
 * dan sedikit berbeda tiap benturan, didahului "tik" tajam dari derau bernada tinggi.
 */
function realCoin(f0, seed, ms) {
  let s = (seed % 2147483646) + 1;
  const r = () => ((s = (s * 48271) % 2147483647) / 2147483647);
  const n = Math.round((RATE * ms) / 1000);
  const out = new Float32Array(n);
  const base = [
    [1, 1, 16],
    [1.52, 0.75, 30],
    [2.08, 0.55, 42],
    [2.79, 0.4, 60],
    [3.46, 0.28, 80],
  ];
  const modes = base.map(([ratio, amp, decay]) => [ratio * (0.96 + r() * 0.08), amp * (0.7 + r() * 0.6), decay * (0.8 + r() * 0.4), r() * Math.PI * 2]);
  let prev = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    let v = 0;
    for (const [ratio, amp, decay, ph] of modes) {
      const f = f0 * ratio;
      if (f >= NYQUIST * 0.92) continue;
      v += amp * Math.exp(-decay * t) * Math.sin(2 * Math.PI * f * t + ph);
    }
    // "Tik" benturan: derau 1,5 ms yang disaring tinggi (selisih dua sampel)
    if (t < 0.0015) {
      const w = r() * 2 - 1;
      v += (w - prev) * 0.9 * (1 - t / 0.0015);
      prev = w;
    }
    out[i] = v * Math.min(1, (n - i) / (RATE * 0.006));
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

// Tambah barang ke keranjang (paling sering): satu ketukan koin kecil berpadu ketukan kayu, pelan
writeWav('add', layer([[0, coinHit(3300, 120, { dull: 0.3 })], [0, marimba(N.D6, 110, { soft: 0.7 }), 0.6]]), 0.2);
// Kurangi barang: ketukan koin yang lebih rendah dan redup
writeWav('remove', layer([[0, coinHit(2450, 100, { dull: 0.6 })], [0, marimba(N.B5, 110, { soft: 0.7 }), 0.6]]), 0.17);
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
// Lunas (momen istimewa, sekali per transaksi): dua nada kayu naik, lalu krincing koin masuk laci
writeWav(
  'paid',
  layer([
    [0, marimba(N.G5, 220, { ring: 1.2 }), 0.6],
    [70, marimba(N.D6, 320, { ring: 1.2 }), 0.6],
    [80, jingle(3), 1],
  ]),
  0.42
);
// Peringatan: dua nada tengah yang sama, netral
writeWav('warning', layer([[0, marimba(N.B5, 160, { soft: 0.2 })], [170, marimba(N.B5, 220, { soft: 0.2 })]]), 0.34);
// Gagal: dua nada turun yang lembut (D lalu A rendah), tidak menakutkan
writeWav('error', layer([[0, marimba(N.D5, 220, { soft: 0.5 })], [150, marimba(N.A4, 360, { soft: 0.5, ring: 1.2 })]]), 0.4);
// Kabar baru (balasan Tiket Bantuan): dua nada tinggi turun, seperti panggilan halus
writeWav('notify', layer([[0, marimba(N.G6, 220, { soft: 0.3 })], [110, marimba(N.D6, 320, { soft: 0.3 })]]), 0.32);
