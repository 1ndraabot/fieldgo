import { MAKS_HARI_MUKA, tambahHari, wibSekarang } from '../format.ts';
import { getHalamanLapangan } from '../lapangan-data.ts';
import type { StatusPesanan } from '../slots.ts';
import {
  bisaAjukanJadwalUlang, bisaAjukanRefund, validasiAjuan, validasiJadwalUlang,
  type AjuanInput, type GalatAjuan, type GalatJadwalUlang, type JadwalUlangInput,
} from './rules.ts';

export type PesananAjuan = {
  id: number; penggunaId: number; status: StatusPesanan; tanggal: string;
  lapanganId: number; jamMulai: number; jamSelesai: number; jumlahJam: number; totalHarga: number;
  /** Sudah pernah ada pengajuan refund untuk pesanan ini (FR-CAN-04: satu pengajuan per pesanan). */
  sudahDiajukan: boolean;
  /** Sudah pernah dijadwalkan ulang (hanya sekali per pesanan). */
  sudahDijadwalkan: boolean;
};

export interface RiwayatStore {
  /** Hanya pesanan milik `penggunaId`; pesanan orang lain sama dengan tidak ada. */
  cariPesananMilik(kode: string, penggunaId: number): Promise<PesananAjuan | null>;
  /** Satu transaksi: PengajuanPembatalan + status → pengajuan_pembatalan + RiwayatStatus. Slot tetap aktif (FR-CAN-03). */
  ajukan(d: {
    pesananId: number; penggunaId: number; namaPemesan: string; kontak: string;
    alasan: string; namaBank: string; nomorRekening: string; atasNama: string; now: Date;
  }): Promise<boolean>;
  /** Satu transaksi: lepas slot lama, isi slot baru, catat JadwalUlang + RiwayatStatus. */
  pindahkanJadwal(d: {
    pesananId: number; penggunaId: number; now: Date; lapanganId: number;
    tanggalLama: string; jamMulaiLama: number; jamSelesaiLama: number;
    tanggalBaru: string; jamMulaiBaru: number; jamSelesaiBaru: number;
    hargaPerJam: number[]; alasan: string;
  }): Promise<'ok' | 'status' | 'slot'>;
}

/** Hasil pemeriksaan slot di tanggal tujuan. */
export type SlotTarget = { tersedia: boolean; hargaPerJam: number[] };

export type RiwayatDeps = {
  store: RiwayatStore;
  sekarang: () => Date;
  /** Bisa diganti di tes; default membaca slot dari basis data. */
  slotTersedia?: (lapanganId: number, tanggal: string, jamMulai: number, jamSelesai: number, now: Date) => Promise<SlotTarget>;
};

export type HasilAjuan =
  | { ok: true }
  | { ok: false; kode: 'TIDAK_DITEMUKAN' | 'STATUS_BERUBAH' | 'LEWAT_BATAS' | 'SUDAH_DIAJUKAN' }
  | { ok: false; kode: 'VALIDASI'; galat: GalatAjuan };

/** Ajukan refund pesanan Terkonfirmasi (FR-CAN-01…04). Semua syarat diperiksa ulang di server. */
export async function ajukanPembatalan(
  d: RiwayatDeps,
  i: { penggunaId: number; kode: string; namaPemesan: string; kontak: string; ajuan: AjuanInput },
): Promise<HasilAjuan> {
  const p = await d.store.cariPesananMilik(i.kode, i.penggunaId);
  if (!p) return { ok: false, kode: 'TIDAK_DITEMUKAN' };

  // FR-CAN-04: pengajuan yang sudah ada (menunggu atau pernah ditolak) tidak boleh digandakan.
  if (p.status === 'pengajuan_pembatalan' || p.sudahDiajukan) return { ok: false, kode: 'SUDAH_DIAJUKAN' };
  if (p.status !== 'terkonfirmasi') return { ok: false, kode: 'STATUS_BERUBAH' }; // hanya pesanan Terkonfirmasi (BR-12)

  const now = d.sekarang();
  if (!bisaAjukanRefund(p.status, p.tanggal, now)) return { ok: false, kode: 'LEWAT_BATAS' }; // H-7 pukul 23.59 WIB

  const galat = validasiAjuan(i.ajuan);
  if (Object.keys(galat).length) return { ok: false, kode: 'VALIDASI', galat };

  const berhasil = await d.store.ajukan({
    pesananId: p.id, penggunaId: i.penggunaId, namaPemesan: i.namaPemesan, kontak: i.kontak,
    alasan: i.ajuan.alasan.trim(), namaBank: i.ajuan.namaBank.trim(),
    nomorRekening: i.ajuan.nomorRekening.trim(), atasNama: i.ajuan.atasNama.trim(), now,
  });
  return berhasil ? { ok: true } : { ok: false, kode: 'STATUS_BERUBAH' };
}

export type HasilJadwalUlang =
  | { ok: true }
  | { ok: false; kode: 'TIDAK_DITEMUKAN' | 'STATUS_BERUBAH' | 'LEWAT_BATAS' | 'SUDAH_DIJADWALKAN' | 'JADWAL_SAMA' | 'SLOT_TERISI' | 'TANGGAL_TIDAK_SAH' }
  | { ok: false; kode: 'VALIDASI'; galat: GalatJadwalUlang };

/** Slot dari basis data: semua jam harus tersedia dan punya harga. */
async function slotDariBasisData(lapanganId: number, tanggal: string, jamMulai: number, jamSelesai: number, now: Date): Promise<SlotTarget> {
  const halaman = await getHalamanLapangan(lapanganId, tanggal, now);
  if (!halaman) return { tersedia: false, hargaPerJam: [] };
  const dipilih = halaman.slot.filter((s) => s.jam >= jamMulai && s.jam < jamSelesai);
  const hargaPerJam = dipilih.map((s) => s.harga ?? 0);
  return {
    tersedia: dipilih.length === jamSelesai - jamMulai && dipilih.every((s) => s.status === 'tersedia' && s.harga !== null),
    hargaPerJam,
  };
}

/**
 * Jadwal ulang langsung (tanpa antrean admin): pindahkan slot pesanan Terkonfirmasi ke tanggal/jam
 * baru yang kosong, paling lambat H-1 dan hanya bila refund H-7 sudah tidak bisa.
 */
export async function ajukanJadwalUlang(
  d: RiwayatDeps,
  i: { penggunaId: number; kode: string } & JadwalUlangInput,
): Promise<HasilJadwalUlang> {
  const p = await d.store.cariPesananMilik(i.kode, i.penggunaId);
  if (!p) return { ok: false, kode: 'TIDAK_DITEMUKAN' };
  if (p.sudahDijadwalkan) return { ok: false, kode: 'SUDAH_DIJADWALKAN' };
  if (p.status !== 'terkonfirmasi') return { ok: false, kode: 'STATUS_BERUBAH' };

  const now = d.sekarang();
  if (!bisaAjukanJadwalUlang(p.status, p.tanggal, now)) return { ok: false, kode: 'LEWAT_BATAS' };

  const galat = validasiJadwalUlang(
    { tanggal: i.tanggal, jamMulai: i.jamMulai, jamSelesai: i.jamSelesai, alasan: i.alasan },
    p.jumlahJam,
  );
  if (Object.keys(galat).length) return { ok: false, kode: 'VALIDASI', galat };

  const hariIni = wibSekarang(now).tanggal;
  if (i.tanggal <= hariIni || i.tanggal > tambahHari(hariIni, MAKS_HARI_MUKA)) {
    return { ok: false, kode: 'TANGGAL_TIDAK_SAH' };
  }
  if (i.tanggal === p.tanggal && i.jamMulai === p.jamMulai && i.jamSelesai === p.jamSelesai) {
    return { ok: false, kode: 'JADWAL_SAMA' };
  }

  const slot = await (d.slotTersedia ?? slotDariBasisData)(p.lapanganId, i.tanggal, i.jamMulai, i.jamSelesai, now);
  if (!slot.tersedia) return { ok: false, kode: 'SLOT_TERISI' };

  const berhasil = await d.store.pindahkanJadwal({
    pesananId: p.id, penggunaId: i.penggunaId, now, lapanganId: p.lapanganId,
    tanggalLama: p.tanggal, jamMulaiLama: p.jamMulai, jamSelesaiLama: p.jamSelesai,
    tanggalBaru: i.tanggal, jamMulaiBaru: i.jamMulai, jamSelesaiBaru: i.jamSelesai,
    hargaPerJam: slot.hargaPerJam, alasan: i.alasan.trim(),
  });
  if (berhasil === 'ok') return { ok: true };
  return { ok: false, kode: berhasil === 'slot' ? 'SLOT_TERISI' : 'STATUS_BERUBAH' };
}
