'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { AdminShell } from '@/components/admin/AdminShell';
import { Catatan, Tabel, Td } from '@/components/admin/ui';
import EksporCsvButton from '@/components/admin/EksporCsvButton';
import type { BarisTransaksiRekap, OpsiBaris, RekapBulanan } from '@/lib/admin/rekap/data';
import { formatRupiah, geserBulan, labelDibuat } from '@/lib/format';

/** Rekap penyewaan per bulan (FR-ADM-09): pemilih bulan, batas baris 10/50/100, pagination kanan-bawah, ekspor CSV. */
export function RekapView({ data, bulan, bulanKini, perHalaman }: {
  data: RekapBulanan; bulan: string; bulanKini: string; perHalaman: OpsiBaris;
}) {
  const router = useRouter();
  const [halaman, setHalaman] = useState(1);
  const bulanRef = useRef<HTMLInputElement>(null);

  /** Klik di mana pun pada kotak bulan membuka pemilih; fallback fokus untuk browser tanpa showPicker. */
  const bukaPemilihBulan = (input: HTMLInputElement) => {
    try { input.showPicker(); } catch { input.focus(); }
  };

  const { transaksi, totalUang, terlaris, periodeLabel } = data;
  const totalJam = transaksi.reduce((a, t) => a + t.jumlahJam, 0);
  const totalHalaman = Math.max(1, Math.ceil(transaksi.length / perHalaman));
  const hal = Math.min(halaman, totalHalaman);
  const mulai = (hal - 1) * perHalaman;
  const baris = transaksi.slice(mulai, mulai + perHalaman);

  const navigasi = (b: string, n: OpsiBaris) => router.push(`/admin/rekap?bulan=${b}&baris=${n}`);

  return (
    <AdminShell aktif="Rekap" judul="Rekap pesanan"
      keterangan="Laporan penyewaan per bulan: satu baris per pesanan. Ganti bulan, atur jumlah baris, lalu ekspor ke CSV bila perlu."
      aksi={<EksporCsvButton bulan={bulan} periodeLabel={periodeLabel} transaksi={transaksi} totalUang={totalUang} />}>

      {/* Pemilih bulan + jumlah baris */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <button type="button" aria-label="Bulan sebelumnya" onClick={() => navigasi(geserBulan(bulan, -1), perHalaman)}
            className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border-[1.5px] border-line bg-mist text-[15px] font-bold text-ink transition-colors hover:border-brand hover:text-brand">
            ‹
          </button>
          <input
            ref={bulanRef}
            type="month"
            aria-label="Pilih bulan"
            value={bulan}
            max={bulanKini}
            onClick={(e) => bukaPemilihBulan(e.currentTarget)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                bukaPemilihBulan(e.currentTarget);
              }
            }}
            onChange={(e) => e.target.value && navigasi(e.target.value, perHalaman)}
            className="h-11 cursor-pointer rounded-full border-[1.5px] border-line bg-white px-4 text-[14px] font-bold text-ink transition-colors hover:border-brand focus:border-brand focus:outline-none"
          />
          <button type="button" aria-label="Bulan berikutnya" disabled={bulan >= bulanKini}
            onClick={() => navigasi(geserBulan(bulan, 1), perHalaman)}
            className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border-[1.5px] border-line bg-mist text-[15px] font-bold text-ink transition-colors hover:border-brand hover:text-brand disabled:cursor-not-allowed disabled:opacity-40">
            ›
          </button>
        </div>

        <div className="flex items-center gap-2.5">
          <span className="flex h-11 items-center text-[12px] font-bold uppercase tracking-wider text-muted">Baris</span>
          {[10, 50, 100].map((n) => (
            <button key={n} type="button" onClick={() => navigasi(bulan, n as OpsiBaris)} aria-current={n === perHalaman ? 'true' : undefined}
              className={`flex h-11 items-center rounded-full border-[1.5px] px-5 text-[14px] font-bold transition-colors hover:shadow-sm ${n === perHalaman ? 'border-ink bg-ink text-white hover:bg-forest' : 'border-line bg-mist text-ink hover:border-brand hover:text-brand'}`}>
              {n}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-3 text-[15px] font-bold text-muted">Periode: {periodeLabel}</p>

      {/* Kartu total bulan terpilih */}
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        <div className="rounded-[28px] border-[1.5px] border-line bg-mist p-6">
          <div className="text-[13px] font-bold uppercase tracking-wider text-muted">Total pesanan</div>
          <div className="mt-1.5 font-display text-[40px] font-bold leading-none tracking-[-0.03em]">{transaksi.length}</div>
        </div>
        <div className="rounded-[28px] border-[1.5px] border-line bg-mist p-6">
          <div className="text-[13px] font-bold uppercase tracking-wider text-muted">Total jam sewa</div>
          <div className="mt-1.5 font-display text-[40px] font-bold leading-none tracking-[-0.03em]">{totalJam} <span className="text-lg">jam</span></div>
        </div>
        <div className="rounded-[28px] border-[1.5px] border-line bg-mint p-6">
          <div className="text-[13px] font-bold uppercase tracking-wider text-[#0A6B3A]">Total pendapatan</div>
          <div className="mt-1.5 font-display text-[40px] font-bold leading-none tracking-[-0.03em] text-[#0A6B3A]">{formatRupiah(totalUang)}</div>
        </div>
      </div>

      {/* Laporan per transaksi */}
      <div className="mt-6">
        <Tabel ariaLabel={`Rekap penyewaan ${periodeLabel}`} head={['No', 'Timestamp', 'Nama lapangan', 'Jumlah pesan (jam)', 'Harga satuan', 'Harga total']}
          kosong={baris.length === 0 ? `Tidak ada pesanan pada ${periodeLabel}.` : undefined}>
          {baris.map((t: BarisTransaksiRekap) => (
            <tr key={t.no} className="border-b border-line last:border-b-0 hover:bg-mist/60">
              <Td strong>{t.no}</Td>
              <Td>{labelDibuat(t.timestamp)}</Td>
              <Td strong>{t.lapanganNama}</Td>
              <Td>{t.jumlahJam} jam</Td>
              <Td>{formatRupiah(t.hargaSatuan)}</Td>
              <Td strong>{formatRupiah(t.hargaTotal)}</Td>
            </tr>
          ))}
        </Tabel>
      </div>

      {/* Pagination: pojok bawah kanan, hanya bila baris melebihi batas */}
      {transaksi.length > perHalaman && (
        <nav aria-label="Navigasi halaman rekap" className="mt-4 flex flex-wrap items-center justify-end gap-3">
          <span className="text-[13px] font-semibold text-muted">
            Menampilkan {mulai + 1}–{Math.min(mulai + perHalaman, transaksi.length)} dari {transaksi.length}
          </span>
          <button type="button" disabled={hal <= 1} onClick={() => setHalaman(hal - 1)}
            className="flex h-10 cursor-pointer items-center rounded-full border-[1.5px] border-line bg-mist px-4 text-[13px] font-bold text-ink disabled:cursor-not-allowed disabled:opacity-40">
            ‹ Sebelumnya
          </button>
          <span className="text-[13px] font-bold text-ink">Halaman {hal} dari {totalHalaman}</span>
          <button type="button" disabled={hal >= totalHalaman} onClick={() => setHalaman(hal + 1)}
            className="flex h-10 cursor-pointer items-center rounded-full border-[1.5px] border-line bg-mist px-4 text-[13px] font-bold text-ink disabled:cursor-not-allowed disabled:opacity-40">
            Berikutnya ›
          </button>
        </nav>
      )}

      {terlaris && (
        <Catatan>
          Lapangan dengan pendapatan tertinggi: <strong>{terlaris.lapangan}</strong> ({formatRupiah(terlaris.pendapatan)}).
          Pesanan yang dibatalkan tidak dihitung; hanya pesanan terkonfirmasi dan selesai.
        </Catatan>
      )}
    </AdminShell>
  );
}
