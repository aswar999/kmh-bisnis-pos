"""
Memotong suara transaksi PeKa dari rekaman sungguhan berlisensi CC0 (Freesound).

Rekaman asli tidak disimpan di repo. Unduh pratinjau MP3 berikut ke satu folder dengan nama ini:
  pencil-taps.mp3   https://freesound.org/people/JelloApocalypse/sounds/802604/  (CC0)
  pencil2.mp3       https://freesound.org/people/NoisyRedFox/sounds/742353/      (CC0)
  paper-scrawl.mp3  https://freesound.org/people/jackyyang09/sounds/476840/      (CC0)
  coins.mp3         https://freesound.org/people/Eatyourburger/sounds/640622/    (CC0)

Jalankan (butuh: pip install miniaudio numpy):
  python tools/sounds/cut-recordings.py <folder-rekaman> [folder-tujuan] [--taps]
Tanpa --taps: menulis add.wav, remove.wav, saved.wav, paid.wav ke assets/sounds.
Dengan --taps: menulis calon suara "tambah barang" (tap-*.wav) untuk dipilih.
"""
import os
import sys
import wave

import miniaudio
import numpy as np

RATE = 44100


def load(raw, name):
    d = miniaudio.decode_file(os.path.join(raw, name + '.mp3'), output_format=miniaudio.SampleFormat.FLOAT32, nchannels=1, sample_rate=RATE)
    return np.frombuffer(d.samples, dtype=np.float32).astype(np.float64)


def highpass(x, fc=90):
    """Buang dengung rendah (meja, ruangan)."""
    a = np.exp(-2 * np.pi * fc / RATE)
    y = np.zeros_like(x)
    px = py = 0.0
    for i, v in enumerate(x):
        py = a * (py + v - px)
        px = v
        y[i] = py
    return y


def onset(x, a, b, frac=0.12):
    """Awal benturan di rentang a..b detik, mundur 4 ms supaya serangannya utuh."""
    seg = x[int(a * RATE):int(b * RATE)]
    i = int(np.argmax(np.abs(seg) > np.abs(seg).max() * frac))
    return a + max(0, i - int(0.004 * RATE)) / RATE


def shape(seg, fade_in=0.003, fade_out=0.04):
    seg = seg.copy()
    n = len(seg)
    fi = int(fade_in * RATE)
    fo = min(int(fade_out * RATE), n // 2)
    seg[:fi] *= np.linspace(0, 1, fi)
    seg[n - fo:] *= np.cos(np.linspace(0, np.pi / 2, fo)) ** 2
    return seg


def cut(x, start, length):
    return x[int(start * RATE):int((start + length) * RATE)]


def write(out, name, seg, peak):
    seg = seg / (np.abs(seg).max() + 1e-12) * peak
    with wave.open(os.path.join(out, name + '.wav'), 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes((np.clip(seg, -1, 1) * 32767).astype('<i2').tobytes())
    print(name, '%d ms' % (len(seg) * 1000 / RATE))


def best_windows(x, a, b, length, k=2):
    """Jendela paling hidup (keras dan bergerak) di rentang a..b, untuk coretan dan tulisan."""
    n = int(0.01 * RATE)
    seg = x[int(a * RATE):int(b * RATE)]
    f = len(seg) // n
    e = np.sqrt(np.mean(seg[:f * n].reshape(f, n) ** 2, axis=1))
    w = int(length / 0.01)
    score = np.array([e[i:i + w].mean() * (e[i:i + w].std() + 1e-6) for i in range(max(1, f - w))])
    picks = []
    for i in np.argsort(-score):
        if all(abs(i - p) > w for p in picks):
            picks.append(i)
        if len(picks) == k:
            break
    return [a + p * 0.01 for p in picks]


def main():
    raw = sys.argv[1]
    args = [a for a in sys.argv[2:] if not a.startswith('--')]
    out = args[0] if args else os.path.join(os.path.dirname(__file__), '..', '..', 'assets', 'sounds')
    taps = highpass(load(raw, 'pencil-taps'))

    if '--taps' in sys.argv:
        # Calon "tambah barang": ketukan lain dari rekaman, ketukan akhir coretan, versi lebih ringan
        for i, (a, b) in enumerate([(4.11, 4.42), (34.25, 35.01)]):
            s = onset(taps, a, b)
            write(out, 'tap-%d' % (i + 4), shape(cut(taps, s, 0.15), fade_out=0.06), 0.32)
        sc = highpass(load(raw, 'paper-scrawl'))
        # Ketukan di ujung coretan: cari benturan terakhir
        env = np.abs(sc)
        last = len(sc) - int(np.argmax(env[::-1] > env.max() * 0.5)) - int(0.006 * RATE)
        write(out, 'tap-6', shape(sc[max(0, last):last + int(0.14 * RATE)], fade_out=0.06), 0.32)
        s = onset(taps, 3.11, 3.39)
        light = highpass(cut(taps, s, 0.08), 400)
        write(out, 'tap-7', shape(light, fade_out=0.04), 0.26)
        one = shape(cut(taps, s, 0.09), fade_out=0.04)
        double = np.zeros(int(0.17 * RATE))
        double[:len(one)] += one
        o2 = int(0.075 * RATE)
        double[o2:o2 + len(one)] += one * 0.6
        write(out, 'tap-8', double, 0.3)
        p2 = highpass(load(raw, 'pencil2'), 200)
        s = onset(p2, 0, 0.39)
        write(out, 'tap-9', shape(cut(p2, s, 0.12), fade_out=0.05), 0.3)
        return

    # Pilihan pemilik (3 Desember 2026): Tambah I, Kurangi C, Tersimpan B, Lunas B
    p2 = highpass(load(raw, 'pencil2'), 200)
    s = onset(p2, 0, 0.39)
    write(out, 'add', shape(cut(p2, s, 0.12), fade_out=0.05), 0.3)
    s = best_windows(taps, 44.09, 53.69, 0.35, 1)[0]
    write(out, 'remove', shape(cut(taps, s, 0.35), fade_in=0.01, fade_out=0.08), 0.33)
    s = best_windows(taps, 5.28, 21.38, 0.45, 1)[0]
    write(out, 'saved', shape(cut(taps, s, 0.45), fade_in=0.01, fade_out=0.08), 0.38)
    co = highpass(load(raw, 'coins'), 120)
    s = onset(co, 28.92, 29.47)
    write(out, 'paid', shape(cut(co, s, 0.65), fade_out=0.18), 0.5)


if __name__ == '__main__':
    main()
