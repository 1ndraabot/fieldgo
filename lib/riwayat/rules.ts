// Aturan riwayat, refund, dan jadwal ulang: fungsi murni, bisa diuji tanpa database.
import { tambahHari, wibSekarang } from '../format.ts';
import type { StatusPesanan } from '../slots.ts';

/** Refund paling lambat H-7 sebelum tanggal main. */
export const BATAS_REFUND_HARI = 7;
/** Jadwal ulang paling lambat H-1 sebelum tanggal main. */
export const BATAS_JADWAL_ULANG_HARI = 1;
/** Jadwal ulang hanya untuk rentang jam wajar, sama dengan batas pemesanan. */
export const MAKS_JAM_JADWAL_ULANG = 4;

/**
 * Menunggu pembayaran yang sudah lewat batas ditampilkan sebagai Kedaluwarsa (BR-09)
 * tanpa menunggu worker mengubah statusnya di basis data.
 */
export function statusTampil(status: StatusPesanan, batasBayarPada: Date | null, now: Date): StatusPesanan {
  return status === 'menunggu_pembayaran' && batasBayarPada !== null && batasBayarPada <= now ? 'kedaluwarsa' : status;
}

/**
 * Refund pesanan Terkonfirmasi hanya lewat form, paling lambat H-7 sebelum tanggal main.
 * Artinya tanggal main minimal hari ini + 7 hari (WIB).
 */
export function bisaAjukanRefund(status: StatusPesanan, tanggal: string, now: Date): boolean {
  return status === 'terkonfirmasi' && tambahHari(wibSekarang(now).tanggal, BATAS_REFUND_HARI) <= tanggal;
}

/**
 * Bila refund sudah tidak bisa (H-6 s/d H-1), penyewa masih boleh menjadwalkan ulang
 * lapangan yang sama paling lambat H-1. H-0 atau lewat tidak mendapat keduanya.
 */
export function bisaAjukanJadwalUlang(status: StatusPesanan, tanggal: string, now: Date): boolean {
  return status === 'terkonfirmasi'
    && tambahHari(wibSekarang(now).tanggal, BATAS_JADWAL_ULANG_HARI) <= tanggal
    && !bisaAjukanRefund(status, tanggal, now);
}

export type AjuanInput = { alasan: string; namaBank: string; nomorRekening: string; atasNama: string };
export type GalatAjuan = Record<string, string>;

/** Validasi form pengajuan refund (FR-CAN-02). Nama & kontak diambil dari sesi, bukan dari klien. */
export function validasiAjuan(i: AjuanInput): GalatAjuan {
  const g: GalatAjuan = {};
  if (i.alasan.trim().length < 10) g.alasan = 'Tuliskan alasan minimal 10 karakter agar admin dapat menilai.';
  if (!i.namaBank.trim()) g.namaBank = 'Nama bank wajib diisi.';
  if (!i.nomorRekening.trim()) g.nomorRekening = 'Nomor rekening wajib diisi untuk pengembalian dana.';
  else if (!/^[0-9 .-]{5,30}$/.test(i.nomorRekening.trim())) g.nomorRekening = 'Nomor rekening hanya boleh angka, spasi, titik, atau tanda hubung.';
  if (!i.atasNama.trim()) g.atasNama = 'Nama pemilik rekening wajib diisi.';
  return g;
}

export type JadwalUlangInput = { tanggal: string; jamMulai: number; jamSelesai: number; alasan: string };
export type GalatJadwalUlang = Record<string, string>;

const TANGGAL = /^\d{4}-\d{2}-\d{2}$/;

/** Validasi bentuk form jadwal ulang. Ketersediaan slot & batas tanggal diperiksa service. */
export function validasiJadwalUlang(i: JadwalUlangInput, durasiWajib?: number): GalatJadwalUlang {
  const g: GalatJadwalUlang = {};
  if (!TANGGAL.test(i.tanggal)) g.tanggal = 'Pilih tanggal jadwal baru.';
  if (!Number.isInteger(i.jamMulai) || !Number.isInteger(i.jamSelesai)) {
    g.jam = 'Pilih jam mulai dan jam selesai.';
  } else if (i.jamMulai < 6 || i.jamSelesai > 24 || i.jamMulai >= i.jamSelesai) {
    g.jam = 'Rentang jam tidak valid.';
  } else if (i.jamSelesai - i.jamMulai > MAKS_JAM_JADWAL_ULANG) {
    g.jam = `Maksimal ${MAKS_JAM_JADWAL_ULANG} jam per jadwal ulang.`;
  } else if (durasiWajib !== undefined && i.jamSelesai - i.jamMulai !== durasiWajib) {
    g.jam = `Durasi reschedule harus sama dengan pesanan awal (${durasiWajib} jam).`;
  }
  if (i.alasan.trim().length < 10) g.alasan = 'Tuliskan alasan minimal 10 karakter.';
  return g;
}
