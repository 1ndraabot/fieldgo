/**
 * Parser dimensi gambar murni (tanpa API Node/DOM).
 * Dipakai server (validasi foto) dan klien (memutuskan perlu downscale sebelum crop).
 */

export type Dimensi = { lebar: number; tinggi: number };

const PNG_TANDA = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Tipe gambar dari magic bytes; nama/Content-Type dari klien tidak dipercaya. */
export function tipeGambarDariIsi(isi: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (isi.length >= 3 && isi[0] === 0xff && isi[1] === 0xd8 && isi[2] === 0xff) return 'image/jpeg';
  if (isi.length >= PNG_TANDA.length && PNG_TANDA.every((v, i) => isi[i] === v)) return 'image/png';
  if (
    isi.length >= 12
    && isi[0] === 0x52 && isi[1] === 0x49 && isi[2] === 0x46 && isi[3] === 0x46 // "RIFF"
    && isi[8] === 0x57 && isi[9] === 0x45 && isi[10] === 0x42 && isi[11] === 0x50 // "WEBP"
  ) return 'image/webp';
  return null;
}

function dimensiPng(b: Uint8Array): Dimensi | null {
  if (b.length < 24) return null;
  if (!PNG_TANDA.every((v, i) => b[i] === v)) return null;
  // Chunk pertama wajib IHDR; lebar & tinggi ada di offset 16–23.
  if (b[12] !== 0x49 || b[13] !== 0x48 || b[14] !== 0x44 || b[15] !== 0x52) return null;
  const lebar = (b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19];
  const tinggi = (b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23];
  return lebar > 0 && tinggi > 0 ? { lebar, tinggi } : null;
}

function dimensiJpeg(b: Uint8Array): Dimensi | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const marker = b[i + 1];
    // Marker tanpa payload (SOI, RSTn, TEM).
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    if (marker === 0xd9) return null; // EOI sebelum menemukan SOF = gambar tidak lengkap
    const panjang = (b[i + 2] << 8) | b[i + 3];
    if (panjang < 2) return null;
    const sof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (sof) {
      const tinggi = (b[i + 5] << 8) | b[i + 6];
      const lebar = (b[i + 7] << 8) | b[i + 8];
      return lebar > 0 && tinggi > 0 ? { lebar, tinggi } : null;
    }
    i += 2 + panjang;
  }
  return null;
}

function dimensiWebp(b: Uint8Array): Dimensi | null {
  if (b.length < 30) return null;
  const riff = b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46;
  const webp = b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;
  if (!riff || !webp) return null;

  const potongan = String.fromCharCode(b[12], b[13], b[14], b[15]);
  if (potongan === 'VP8 ') {
    // Frame tag 3 byte (20–22) lalu start code 0x9d 0x01 0x2a (23–25).
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
    const lebar = (b[26] | (b[27] << 8)) & 0x3fff;
    const tinggi = (b[28] | (b[29] << 8)) & 0x3fff;
    return lebar > 0 && tinggi > 0 ? { lebar, tinggi } : null;
  }
  if (potongan === 'VP8L') {
    if (b[20] !== 0x2f) return null; // signature lossless
    const bit = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
    const lebar = (bit & 0x3fff) + 1;
    const tinggi = ((bit >>> 14) & 0x3fff) + 1;
    return lebar > 0 && tinggi > 0 ? { lebar, tinggi } : null;
  }
  if (potongan === 'VP8X') {
    // Kanvas extended: lebar/tinggi 24-bit little-endian, disimpan sebagai nilai − 1.
    const lebar = (b[24] | (b[25] << 8) | (b[26] << 16)) + 1;
    const tinggi = (b[27] | (b[28] << 8) | (b[29] << 16)) + 1;
    return lebar > 0 && tinggi > 0 ? { lebar, tinggi } : null;
  }
  return null;
}

/** Baca lebar/tinggi dari header PNG, JPEG, atau WebP (tanpa decode piksel). */
export function dimensiGambar(isi: Uint8Array, tipe: string): Dimensi | null {
  if (tipe === 'image/png') return dimensiPng(isi);
  if (tipe === 'image/jpeg') return dimensiJpeg(isi);
  if (tipe === 'image/webp') return dimensiWebp(isi);
  return null;
}
