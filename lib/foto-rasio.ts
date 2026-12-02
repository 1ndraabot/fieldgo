/**
 * Matematika murni foto lapangan 16:9.
 * Dipakai bersama oleh editor crop (client) dan uji unit; tanpa API Node/DOM.
 */

export const RASIO_FOTO = 16 / 9;
export const LEBAR_FOTO = 1600;
export const TINGGI_FOTO = 900;
export const ZOOM_MIN = 1;
export const ZOOM_MAKS = 3;

/** Area 16:9 terkecil yang masih boleh diunggah. */
export const MIN_LEBAR = 800;
export const MIN_TINGGI = 450;

export type TransformFoto = { skala: number; geserX: number; geserY: number };
export type AreaPotong = { sx: number; sy: number; cw: number; ch: number };

const clamp = (v: number, min: number, maks: number): number => Math.min(maks, Math.max(min, v));

export function rasio16x9Valid(lebar: number, tinggi: number, toleransi = 0.01): boolean {
  if (!Number.isFinite(lebar) || !Number.isFinite(tinggi) || lebar <= 0 || tinggi <= 0) return false;
  return Math.abs(lebar / tinggi - RASIO_FOTO) <= toleransi;
}

/** Crop otomatis di tengah: area 16:9 terbesar yang muat di dalam gambar. */
export function hitungPotong16x9(lebar: number, tinggi: number): AreaPotong {
  let cw = lebar;
  let ch = lebar / RASIO_FOTO;
  if (ch > tinggi) {
    ch = tinggi;
    cw = tinggi * RASIO_FOTO;
  }
  return { sx: (lebar - cw) / 2, sy: (tinggi - ch) / 2, cw, ch };
}

/** Batas piksel sumber yang dipegang editor; foto lebih besar diperkecil lebih dulu. */
export const MAKS_PIKSEL_SUMBER = 20_000_000;

/**
 * Ukuran muat yang mempertahankan rasio dan menurunkan total piksel ke ≤ `maksPiksel`.
 * Pengecilan tidak pernah membuat area crop 16:9 turun di bawah 800×450: untuk panorama
 * ekstrem, gambar bisa tetap sedikit di atas batas demi menjaga area crop yang sah.
 */
export function ukuranMuat(
  lebar: number, tinggi: number, maksPiksel = MAKS_PIKSEL_SUMBER,
): { lebar: number; tinggi: number; diskalakan: boolean } {
  if (!Number.isFinite(lebar) || !Number.isFinite(tinggi) || lebar <= 0 || tinggi <= 0) {
    return { lebar: 1, tinggi: 1, diskalakan: false };
  }
  const total = lebar * tinggi;
  if (!Number.isFinite(total) || total <= maksPiksel) {
    return { lebar, tinggi, diskalakan: false };
  }

  const area = hitungPotong16x9(lebar, tinggi);
  const faktorMin = Math.max(MIN_LEBAR / area.cw, MIN_TINGGI / area.ch);
  const faktor = Math.min(1, Math.max(Math.sqrt(maksPiksel / total), faktorMin));
  if (faktor >= 1) return { lebar, tinggi, diskalakan: false };

  return {
    lebar: Math.max(1, Math.floor(lebar * faktor)),
    tinggi: Math.max(1, Math.floor(tinggi * faktor)),
    diskalakan: true,
  };
}

/**
 * Ukuran gambar yang tampil di bingkai.
 * `skalaDasar` = skala minimum agar gambar menutup seluruh bingkai (cover);
 * `skalaEfektif` = skalaDasar × zoom admin.
 */
export function ukuranTampil(
  imgW: number, imgH: number, bingkaiW: number, bingkaiH: number, skala: number,
): { skalaDasar: number; skalaEfektif: number; lebar: number; tinggi: number } {
  const skalaDasar = Math.max(bingkaiW / imgW, bingkaiH / imgH);
  const skalaEfektif = skalaDasar * skala;
  return { skalaDasar, skalaEfektif, lebar: imgW * skalaEfektif, tinggi: imgH * skalaEfektif };
}

/** Batasi geser agar bingkai tidak pernah menampilkan area kosong. */
export function batasiGeser(
  geserX: number, geserY: number,
  tampilW: number, tampilH: number,
  bingkaiW: number, bingkaiH: number,
): { geserX: number; geserY: number } {
  const minX = Math.min(0, bingkaiW - tampilW);
  const minY = Math.min(0, bingkaiH - tampilH);
  return { geserX: clamp(geserX, minX, 0), geserY: clamp(geserY, minY, 0) };
}

/** Terapkan ulang batas geser untuk transform lama (mis. setelah bingkai berubah ukuran). */
export function batasiTransform(
  t: TransformFoto, imgW: number, imgH: number, bingkaiW: number, bingkaiH: number,
): TransformFoto {
  const { lebar, tinggi } = ukuranTampil(imgW, imgH, bingkaiW, bingkaiH, t.skala);
  const g = batasiGeser(t.geserX, t.geserY, lebar, tinggi, bingkaiW, bingkaiH);
  return { skala: t.skala, ...g };
}

/** Posisi awal: gambar menutup bingkai dan terpusat. */
export function transformAwal(
  imgW: number, imgH: number, bingkaiW: number, bingkaiH: number,
): TransformFoto {
  const { lebar, tinggi } = ukuranTampil(imgW, imgH, bingkaiW, bingkaiH, 1);
  const g = batasiGeser((bingkaiW - lebar) / 2, (bingkaiH - tinggi) / 2, lebar, tinggi, bingkaiW, bingkaiH);
  return { skala: 1, ...g };
}

/** Ubah zoom dengan tetap mempertahankan titik tengah bingkai. */
export function geserSetelahZoom(
  t: TransformFoto, imgW: number, imgH: number,
  bingkaiW: number, bingkaiH: number, skalaBaru: number,
): TransformFoto {
  const lama = ukuranTampil(imgW, imgH, bingkaiW, bingkaiH, t.skala);
  const titikTengahX = (bingkaiW / 2 - t.geserX) / lama.skalaEfektif;
  const titikTengahY = (bingkaiH / 2 - t.geserY) / lama.skalaEfektif;

  const baru = ukuranTampil(imgW, imgH, bingkaiW, bingkaiH, skalaBaru);
  const g = batasiGeser(
    bingkaiW / 2 - titikTengahX * baru.skalaEfektif,
    bingkaiH / 2 - titikTengahY * baru.skalaEfektif,
    baru.lebar, baru.tinggi, bingkaiW, bingkaiH,
  );
  return { skala: skalaBaru, ...g };
}

/** Kotak sumber di gambar asli yang akan digambar ke canvas 1600×900. */
export function sumberCrop(
  imgW: number, imgH: number, bingkaiW: number, bingkaiH: number, t: TransformFoto,
): { sx: number; sy: number; sw: number; sh: number } {
  const { skalaEfektif } = ukuranTampil(imgW, imgH, bingkaiW, bingkaiH, t.skala);
  const sw = bingkaiW / skalaEfektif;
  const sh = bingkaiH / skalaEfektif;
  const sx = clamp(-t.geserX / skalaEfektif, 0, Math.max(0, imgW - sw));
  const sy = clamp(-t.geserY / skalaEfektif, 0, Math.max(0, imgH - sh));
  return { sx, sy, sw, sh };
}
