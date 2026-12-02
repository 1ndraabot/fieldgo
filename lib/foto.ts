/**
 * Validasi & URL foto lapangan (sisi server).
 * Klien mengirim JPEG hasil canvas 1600×900, tetapi server tidak mempercayainya:
 * tipe, ukuran, dimensi, dan rasio diperiksa dari isi berkas.
 */
import { randomBytes } from 'node:crypto';
import { validasiBerkas } from './berkas.ts';
import { dimensiGambar } from './dimensi-gambar.ts';

export { dimensiGambar } from './dimensi-gambar.ts';

export const BUCKET_FOTO = process.env.FOTO_BUCKET ?? 'foto-lapangan';

type KodeGalatFoto =
  | 'KOSONG'
  | 'TERLALU_BESAR'
  | 'TIPE_TIDAK_DIDUKUNG'
  | 'GAMBAR_RUSAK'
  | 'TERLALU_KECIL'
  | 'RASIO_TIDAK_SESUAI';

export type HasilValidasiFoto =
  | { ok: true; tipe: string; ekstensi: string; lebar: number; tinggi: number }
  | { ok: false; kode: KodeGalatFoto };

export type FotoInfo = {
  id: number;
  berkas: string;
  tipe: string;
  ukuran: number;
  urutan: number;
  fotoUtama: boolean;
};

/** Kunci objek di bucket publik; nama berkas acak agar tidak bisa ditebak. */
export function kunciFoto(lapanganId: number, ekstensi: string): string {
  return `lapangan/${lapanganId}/${randomBytes(16).toString('hex')}.${ekstensi}`;
}

/** Pesan siap tampil untuk admin. */
export const PESAN_FOTO: Record<KodeGalatFoto, string> = {
  KOSONG: 'Pilih berkas foto.',
  TERLALU_BESAR: 'Ukuran foto maksimal 5 MB.',
  TIPE_TIDAK_DIDUKUNG: 'Format foto harus JPG atau PNG.',
  GAMBAR_RUSAK: 'Foto tidak bisa dibaca. Coba file lain.',
  TERLALU_KECIL: 'Foto minimal 800×450 piksel.',
  RASIO_TIDAK_SESUAI: 'Foto harus rasio 16:9.',
};

/** Validasi server: kosong, ukuran, tipe gambar, dimensi terbaca, minimal, dan rasio 16:9. */
export function validasiFoto(isi: Uint8Array): HasilValidasiFoto {
  const dasar = validasiBerkas(isi);
  if (!dasar.ok) return dasar;
  if (dasar.tipe !== 'image/jpeg' && dasar.tipe !== 'image/png') {
    return { ok: false, kode: 'TIPE_TIDAK_DIDUKUNG' };
  }

  const d = dimensiGambar(isi, dasar.tipe);
  if (!d) return { ok: false, kode: 'GAMBAR_RUSAK' };
  if (d.lebar < 800 || d.tinggi < 450) return { ok: false, kode: 'TERLALU_KECIL' };
  if (Math.abs(d.lebar / d.tinggi - 16 / 9) > 0.01) return { ok: false, kode: 'RASIO_TIDAK_SESUAI' };

  return { ok: true, tipe: dasar.tipe, ekstensi: dasar.ekstensi, lebar: d.lebar, tinggi: d.tinggi };
}

/**
 * URL publik foto:
 * - Dengan Supabase → `STORAGE_PUBLIC_BASE_URL/<kunci>`.
 * - Pengembangan tanpa Supabase → berkas di `.data`, disajikan route `/api/foto/...`.
 * - Produksi tanpa konfigurasi → null (UI jatuh ke ilustrasi, bukan gambar rusak).
 */
export function urlFoto(berkas: string | null | undefined): string | null {
  if (!berkas) return null;
  const path = berkas.split('/').map(encodeURIComponent).join('/');
  const pakaiSupabase = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
  if (!pakaiSupabase && process.env.NODE_ENV !== 'production') return `/api/foto/${path}`;
  const base = process.env.STORAGE_PUBLIC_BASE_URL;
  if (!base) return null;
  return `${base.replace(/\/$/, '')}/${path}`;
}
