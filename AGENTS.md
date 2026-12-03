This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md

## Tampilan (inklusif, mengikuti infiApp)

PeKa dipakai pengguna pembaca layar, pengguna low vision, lansia, orang yang kurang lancar memakai HP, dan pengguna awas. Pedoman ini diambil dari repo InfiArtt/infiapp supaya kedua aplikasi terasa sama bagi anggota komunitas. Yang paling penting adalah mudah dibaca dan mudah dipakai dengan TalkBack, bukan hiasan.

**Warna**
- Ambil warna hanya dari palet tema (`src/theme/themeTokens.ts`). Jangan menulis kode warna di layar atau komponen, kecuali gambar struk yang memang hitam di atas putih.
- Kontras teks minimal 7:1 di setiap tema. Tepi kontrol dan ikon minimal 3:1. Periksa kontras setiap mengubah token (`tests/contrast.test.ts`).
- Merah tua (`primary`) untuk brand dan tindakan utama. Hijau, amber, dan merah status hanya untuk status. Status selalu juga ditulis dengan kata, bukan hanya warna.

**Huruf**
- Atkinson Hyperlegible Next lewat `FONT.regular` / `FONT.semibold` / `FONT.bold`. Di Android tiap ketebalan adalah keluarga huruf sendiri, jadi pakai `fontFamily`, bukan `fontWeight`.
- Ukuran (sebelum dikali skala pilihan pengguna): judul 26, judul bagian 22, subjudul 19, isi 19, isi kecil 17, keterangan 15. Jangan lebih kecil dari 15.
- Jangan mematikan pembesaran huruf sistem. Teks boleh turun baris; jangan beri tinggi tetap pada teks.

**Bentuk dan kontrol**
- Datar: tanpa bayangan, gradien, atau animasi hiasan. Sudut kecil, tepi 2.
- Tombol dan kolom isian tinggi minimal 52. Semua yang bisa ditekan minimal 48x48.
- Ikon dari `lucide-react-native`, selalu bersama teks. Ikon hiasan disembunyikan dari TalkBack.
- Label tombol memakai Huruf Besar di Awal Kata, kecuali kata sambung (dan, atau, di, ke, dari, untuk, via), mis. "Pilih dari Galeri". Pilihan di dalam lembar Pilihan memakai huruf kecil biasa seperti kalimat.

**Susunan layar**
- Navigasi utama: bilah bawah berisi tab dengan ikon dan teks, selalu terlihat. TalkBack membacakan posisinya ("Kasir, tab 1 dari 5").
- Satu kolom. Urutan baca TalkBack sama dengan urutan di layar. Setiap layar dibuka dengan judul yang menjelaskan tujuannya.
- Tindakan untuk item: mengetuk baris menjalankan tindakan yang paling sering atau membuka lembar Pilihan. Tindakan lainnya lewat satu tombol "Pilihan" yang terlihat (`OptionsButton`), bukan deretan tombol. Menu Tindakan pembaca layar dan tekan lama hanya jalan pintas tambahan (`actionProps`) berisi tindakan yang sama; jangan ada tindakan yang hanya bisa lewat jalan pintas. Tombol yang sama persis dengan mengetuk barisnya disembunyikan hanya saat pembaca layar aktif (`useDuplicateHidden`).
- Hasil tindakan ditampilkan di layar dan diumumkan sekaligus (`notify` di `src/services/a11yFeedback.ts`). Pesan gagal tetap tampil sampai ditutup.
- Bahasa sehari-hari dan kalimat pendek. Istilah resmi (SAK EMKM, HPP, stok opname) dijelaskan di Glosarium, bukan dipakai sebagai judul.
- Tindakan yang tidak bisa dibatalkan minta konfirmasi dulu.

**Uji tiap layar baru**: TalkBack, semua tema, dan ukuran huruf HP paling besar.
