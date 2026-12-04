/**
 * Suara sistem PeKa (berhasil, terkirim, kabar baru, peringatan, gagal) bergaya modern dan tenang.
 * Jalankan: node tools/sounds/system-sounds.js [folder tujuan]
 *
 * Mengikuti arah suara Windows 11 dan pedoman Material: gelombang bulat (hampir sinus murni),
 * serangan lembut 10 sampai 15 ms, nada agak rendah, singkat (di bawah 400 ms), gema tipis.
 * Tidak ada nada lonceng atau bip tajam. WAV mono 16-bit 44,1 kHz.
 */
const fs = require('fs');
const path = require('path');

const RATE = 44100;
const OUT = process.argv[2] || path.join(__dirname, '..', '..', 'assets', 'sounds');

let seed = 5;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * 2 - 1;

/**
 * Nada bulat: sinus dengan sedikit nada oktaf, serangan lembut, meluruh pelan.
 * glide: geser nada di awal (mis. 0.97 = mulai sedikit lebih rendah lalu naik), terasa "hidup".
 */
function round(freq, ms, { attack = 12, decay = 7, glide = 1, octave = 0.12 } = {}) {
  const n = Math.round((RATE * ms) / 1000);
  const out = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const f = freq * (glide + (1 - glide) * Math.min(1, t / 0.04));
    ph += (2 * Math.PI * f) / RATE;
    const env = Math.min(1, t / (attack / 1000)) * Math.exp(-decay * t);
    out[i] = (Math.sin(ph) + octave * Math.sin(2 * ph)) * env * Math.min(1, (n - i) / (RATE * 0.015));
  }
  return out;
}

/** Letupan lembut seperti gelembung: nada naik cepat lalu hilang. */
function bubble(freq, ms) {
  return round(freq, ms, { attack: 4, decay: 14, glide: 0.72, octave: 0.05 });
}

/** Desir udara: derau yang disaring, kecerahannya naik, untuk "terkirim". */
function whoosh(ms) {
  const n = Math.round((RATE * ms) / 1000);
  const out = new Float32Array(n);
  let lp1 = 0;
  let lp2 = 0;
  for (let i = 0; i < n; i++) {
    const p = i / n;
    const k = 0.02 + 0.25 * p * p;
    lp1 += k * (rand() - lp1);
    lp2 += k * (lp1 - lp2);
    out[i] = (lp1 - lp2) * Math.sin(Math.PI * Math.min(1, p * 1.1)) * 6;
  }
  return out;
}

function layer(items) {
  const len = Math.max(...items.map(([at, p]) => Math.round((RATE * at) / 1000) + p.length));
  const out = new Float32Array(len);
  items.forEach(([at, p, gain = 1]) => {
    const o = Math.round((RATE * at) / 1000);
    p.forEach((v, i) => (out[o + i] += v * gain));
  });
  return out;
}

/** Gema ruangan tipis dan lembut. */
function room(samples) {
  const taps = [
    [0.023, 0.14],
    [0.037, 0.1],
    [0.061, 0.07],
    [0.089, 0.045],
  ];
  const out = new Float32Array(samples.length + Math.round(RATE * 0.12));
  out.set(samples);
  for (const [sec, g] of taps) {
    const d = Math.round(RATE * sec);
    let lp = 0;
    for (let i = 0; i < samples.length; i++) {
      lp += 0.25 * (samples[i] - lp);
      out[i + d] += lp * g;
    }
  }
  return out;
}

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
  fs.writeFileSync(path.join(OUT, `${name}.wav`), Buffer.concat([h, data]));
  console.log(name, Math.round((s.length / RATE) * 1000) + ' ms');
}

// Nada dasar sekitar E5 dan A5: cerah tapi tidak menusuk
const E5 = 659.25;
const A5 = 880.0;
const B5 = 987.77;
const E6 = 1318.51;
const C5 = 523.25;
const A4 = 440.0;

// Berhasil: dua nada bulat naik (kuart), lembut
writeWav('success', layer([[0, round(E5, 260)], [95, round(A5, 320)]]), 0.3);
// Terkirim: desir udara naik, ditutup nada kecil
writeWav('sent', layer([[0, whoosh(240)], [190, round(E6, 160, { attack: 6, decay: 16 }), 0.35]]), 0.28);
// Kabar baru: dua letupan gelembung, naik
writeWav('notify', layer([[0, bubble(A5, 180)], [120, bubble(E6, 220)]]), 0.3);
// Peringatan: satu nada bulat di tengah yang sedikit menurun, diulang lebih pelan
writeWav('warning', layer([[0, round(B5, 220, { glide: 1.04, decay: 9 })], [200, round(B5, 220, { glide: 1.04, decay: 9 }), 0.7]]), 0.3);
// Gagal: dua nada rendah bulat yang turun, tidak mengagetkan
writeWav('error', layer([[0, round(C5, 220, { decay: 8 })], [150, round(A4, 320, { decay: 7 })]]), 0.34);
