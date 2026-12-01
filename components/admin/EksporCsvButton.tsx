'use client';

import { Icon } from '@/components/icons';
import { buatCsvRekap } from '@/lib/admin/rekap/csv';
import type { BarisTransaksiRekap } from '@/lib/admin/rekap/data';

/** Unduh rekap bulanan sebagai CSV (FR-ADM-09): header tetap + baris TOTAL di akhir. */
export default function EksporCsvButton({ bulan, periodeLabel, transaksi, totalUang }: {
  bulan: string; periodeLabel: string; transaksi: BarisTransaksiRekap[]; totalUang: number;
}) {
  function unduh() {
    // BOM menjaga encoding UTF-8 saat dibuka Excel.
    const blob = new Blob(['\uFEFF' + buatCsvRekap(transaksi, totalUang)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rekap-fieldgo-${bulan}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <button type="button" onClick={unduh} disabled={transaksi.length === 0}
      title={`Ekspor ${transaksi.length} transaksi ${periodeLabel}`}
      aria-label="Unduh rekap sebagai CSV"
      className="btn inline-flex h-12 cursor-pointer items-center gap-2 rounded-full border-[1.5px] border-ink bg-white px-6 text-[14px] font-bold disabled:cursor-not-allowed disabled:opacity-45">
      <Icon name="upload" size={16} stroke="#0B2B1E" width={2.4} />Ekspor CSV
    </button>
  );
}
