/**
 * "Apa yang Baru": catatan rilis dari GitHub (Markdown) diubah menjadi bagian dan butir biasa,
 * supaya dibaca rapi oleh TalkBack tanpa tanda bintang atau pagar.
 */

export interface WhatsNewSection {
  heading?: string;
  items: string[];
}

/** Hapus tanda Markdown yang dibacakan satu per satu oleh pembaca layar. */
function plain(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_`]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Baris petunjuk unduhan untuk pengembang tidak perlu ditampilkan di aplikasi. */
function isDownloadNote(line: string): boolean {
  return /\.apk|dev[- ]client|Rilis otomatis/i.test(line);
}

export function parseWhatsNew(body: string | undefined): WhatsNewSection[] {
  if (!body) return [];
  const out: WhatsNewSection[] = [];
  let current: WhatsNewSection = { items: [] };
  const flush = () => {
    if (current.items.length) out.push(current);
  };
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || isDownloadNote(line) || /^-{3,}$/.test(line)) continue;
    const heading = line.match(/^#{1,6}\s+(.*)$/);
    if (heading) {
      // Judul versi ("Versi 1.5.0") sudah disebut di judul lembar, jadi dilewati.
      if (/^Versi\s+\d/i.test(plain(heading[1]))) continue;
      flush();
      current = { heading: plain(heading[1]), items: [] };
      continue;
    }
    const bullet = line.match(/^(?:[-*+]|\d+[.)])\s+(.*)$/);
    const text = plain(bullet ? bullet[1] : line);
    if (text) current.items.push(text);
  }
  flush();
  return out;
}
