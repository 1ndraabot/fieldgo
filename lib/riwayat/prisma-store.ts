import { db } from '../db.ts';
import { tanggalKeDate } from '../pesan/rules.ts';
import type { RiwayatStore } from './service.ts';

/** Sinyal internal: status/ kepemilikan berubah di tengah transaksi → rollback, bukan commit. */
class StatusBerubah extends Error {}

export const prismaRiwayatStore: RiwayatStore = {
  async cariPesananMilik(kode, penggunaId) {
    const p = await db.pesanan.findFirst({
      where: { kodePesanan: kode, penggunaId }, // kepemilikan di kueri: pesanan orang lain = tidak ada
      select: {
        id: true, penggunaId: true, status: true, tanggalMain: true,
        lapanganId: true, jamMulai: true, jamSelesai: true, jumlahJam: true, totalHarga: true,
        pengajuanPembatalan: { select: { id: true } },
        jadwalUlang: { select: { id: true } },
      },
    });
    return p && {
      id: p.id, penggunaId: p.penggunaId, status: p.status,
      tanggal: p.tanggalMain.toISOString().slice(0, 10),
      lapanganId: p.lapanganId, jamMulai: p.jamMulai, jamSelesai: p.jamSelesai,
      jumlahJam: p.jumlahJam, totalHarga: p.totalHarga,
      sudahDiajukan: p.pengajuanPembatalan !== null,
      sudahDijadwalkan: p.jadwalUlang !== null,
    };
  },

  async ajukan(d) {
    try {
      return await db.$transaction(async (tx) => {
        // UPDATE bersyarat: bila status berubah bersamaan (mis. admin menolak bukti), hanya satu yang menang.
        const r = await tx.pesanan.updateMany({
          where: { id: d.pesananId, penggunaId: d.penggunaId, status: 'terkonfirmasi' },
          data: { status: 'pengajuan_pembatalan' },
        });
        if (r.count !== 1) return false;

        await tx.pengajuanPembatalan.create({
          data: {
            pesananId: d.pesananId, namaPemesan: d.namaPemesan, kontak: d.kontak, alasan: d.alasan,
            namaBank: d.namaBank, nomorRekening: d.nomorRekening, atasNama: d.atasNama,
            diajukanPada: d.now, status: 'menunggu',
          },
        });
        // Slot sengaja TIDAK dilepas: tetap terisi sampai admin memutuskan (FR-CAN-03).
        await tx.riwayatStatus.create({
          data: {
            pesananId: d.pesananId, statusLama: 'terkonfirmasi', statusBaru: 'pengajuan_pembatalan',
            diubahOleh: d.penggunaId, waktu: d.now,
            catatan: 'Pengajuan refund dikirim; slot tetap terisi sampai keputusan admin.',
          },
        });
        return true;
      });
    } catch (e) {
      // UNIQUE(pesanan_id): pengajuan baru saja dibuat oleh permintaan lain (FR-CAN-04).
      if ((e as { code?: string }).code === 'P2002') return false;
      throw e;
    }
  },

  async pindahkanJadwal(d) {
    try {
      return await db.$transaction(async (tx) => {
        // FK komposit slot_pesanan(pesanan_id, lapangan_id, tanggal) → pesanan(id, lapangan_id, tanggal_main)
        // menolak perubahan tanggal_main selama slot lama masih menunjuk tanggal lama. Karena itu slot
        // lama dilepas lebih dulu; bila status ternyata berubah, transaksi di-rollback di bawah.
        // Baris lama dihapus (bukan nonaktif) karena UNIQUE(pesanan_id, jam) bentrok bila jam baru beririsan;
        // jadwal lama tetap tercatat di JadwalUlang.
        await tx.slotPesanan.deleteMany({ where: { pesananId: d.pesananId } });

        // Kunci optimistis: hanya pesanan yang masih Terkonfirmasi yang boleh dipindahkan.
        const r = await tx.pesanan.updateMany({
          where: { id: d.pesananId, penggunaId: d.penggunaId, status: 'terkonfirmasi' },
          data: {
            tanggalMain: tanggalKeDate(d.tanggalBaru),
            jamMulai: d.jamMulaiBaru,
            jamSelesai: d.jamSelesaiBaru,
            jumlahJam: d.jamSelesaiBaru - d.jamMulaiBaru,
          },
        });
        if (r.count !== 1) throw new StatusBerubah();

        // Index unik parsial slot aktif menjaga bentrok antarpermintaan.
        await tx.slotPesanan.createMany({
          data: d.hargaPerJam.map((hargaPerJam, idx) => ({
            pesananId: d.pesananId,
            lapanganId: d.lapanganId,
            tanggal: tanggalKeDate(d.tanggalBaru),
            jam: d.jamMulaiBaru + idx,
            hargaPerJam,
            aktif: true,
          })),
        });

        await tx.jadwalUlang.create({
          data: {
            pesananId: d.pesananId,
            tanggalLama: tanggalKeDate(d.tanggalLama),
            jamMulaiLama: d.jamMulaiLama,
            jamSelesaiLama: d.jamSelesaiLama,
            tanggalBaru: tanggalKeDate(d.tanggalBaru),
            jamMulaiBaru: d.jamMulaiBaru,
            jamSelesaiBaru: d.jamSelesaiBaru,
            jumlahJamBaru: d.jamSelesaiBaru - d.jamMulaiBaru,
            alasan: d.alasan,
            dibuatPada: d.now,
          },
        });
        // Linimasa tidak ditulis ke riwayat_status: constraint riwayat_status_berubah menolak
        // transisi status yang sama (terkonfirmasi → terkonfirmasi). Entri "jadwal diubah"
        // disintesis dari JadwalUlang saat detail dibaca (lib/riwayat/data.ts).
        return 'ok' as const;
      });
    } catch (e) {
      if (e instanceof StatusBerubah) return 'status';
      // Bentrok slot aktif (unique parsial) atau jadwal ulang ganda (unique pesanan_id).
      if ((e as { code?: string }).code === 'P2002') return 'slot';
      throw e;
    }
  },
};
