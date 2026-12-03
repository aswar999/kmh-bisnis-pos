import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

/** Lebar maksimal logo yang disimpan, cukup untuk struk gambar dan printer 80mm. */
const MAX_SIDE = 384;

/**
 * Pilih logo dari galeri, perkecil, lalu kembalikan PNG base64 (tanpa awalan data:).
 * Hasil null berarti pengguna membatalkan.
 */
export async function pickBusinessLogo(): Promise<string | null> {
  const picked = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    quality: 1,
  });
  if (picked.canceled || !picked.assets?.[0]) return null;
  const asset = picked.assets[0];
  const scale = Math.min(1, MAX_SIDE / Math.max(asset.width || MAX_SIDE, asset.height || MAX_SIDE));
  let ctx = ImageManipulator.manipulate(asset.uri);
  if (scale < 1) {
    ctx = asset.width >= asset.height
      ? ctx.resize({ width: Math.round(asset.width * scale), height: null })
      : ctx.resize({ width: null, height: Math.round(asset.height * scale) });
  }
  const ref = await ctx.renderAsync();
  const saved = await ref.saveAsync({ format: SaveFormat.PNG, base64: true });
  if (!saved.base64) throw new Error('Logo gagal diproses');
  return saved.base64;
}
