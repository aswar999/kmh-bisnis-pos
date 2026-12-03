import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

/** Sisi terpanjang foto bukti: cukup jelas dibaca, tetap hemat ruang HP. */
const MAX_SIDE = 1280;

export type PhotoSource = 'kamera' | 'galeri';

/**
 * Foto bukti transaksi (nota belanja, kuitansi). Foto diperkecil lalu disimpan di folder
 * aplikasi, supaya tidak hilang walau foto aslinya dihapus dari galeri.
 * Hasil: uri file tersimpan, atau null bila dibatalkan. Galat dilempar dengan pesan yang bisa ditampilkan.
 */
export async function pickReceiptPhoto(source: PhotoSource): Promise<string | null> {
  let picked: ImagePicker.ImagePickerResult;
  if (source === 'kamera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync().catch(() => null);
    if (!perm?.granted) {
      throw new Error('Izin kamera belum diberikan atau belum tersedia di versi ini. Pilih foto dari galeri.');
    }
    picked = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8 });
  } else {
    picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
  }
  if (picked.canceled || !picked.assets?.[0]) return null;
  const asset = picked.assets[0];

  const scale = Math.min(1, MAX_SIDE / Math.max(asset.width || MAX_SIDE, asset.height || MAX_SIDE));
  let ctx = ImageManipulator.manipulate(asset.uri);
  if (scale < 1) {
    ctx =
      asset.width >= asset.height
        ? ctx.resize({ width: Math.round(asset.width * scale), height: null })
        : ctx.resize({ width: null, height: Math.round(asset.height * scale) });
  }
  const ref = await ctx.renderAsync();
  const saved = await ref.saveAsync({ format: SaveFormat.JPEG, compress: 0.7 });

  const dir = new Directory(Paths.document, 'bukti');
  if (!dir.exists) dir.create();
  const dest = new File(dir, `bukti-${Date.now()}.jpg`);
  await new File(saved.uri).copy(dest);
  return dest.uri;
}

/** Hapus file foto bukti dari folder aplikasi. Diam bila file sudah tidak ada. */
export function deleteReceiptPhoto(uri: string): void {
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    // Abaikan: catatan tetap bisa dipakai tanpa fotonya
  }
}
