import type { BarisTransaksiRekap } from './data.ts';

/** Stempel waktu WIB untuk CSV: '2026-11-03 19:30' (angka polos agar terbaca numerik Excel). */
export const stempelCsv = (d: Date): string => {
  const w = new Date(d.getTime() + 7 * 3600_000).toISOString();
  return `${w.slice(0, 10)} ${w.slice(11, 16)}`;
};

/**
 * CSV rekap bulanan (FR-ADM-09): header tetap, satu baris per transaksi,
 * lalu baris terakhir berisi TOTAL seluruh uang. Pemisah ';' untuk Excel locale Indonesia.
 */
export function buatCsvRekap(transaksi: BarisTransaksiRekap[], totalUang: number): string {
  return [
    'No;Timestamp;Nama Lapangan;Jumlah Pesan (Jam);Harga Satuan;Harga Total',
    ...transaksi.map((t) => [t.no, stempelCsv(t.timestamp), t.lapanganNama, t.jumlahJam, t.hargaSatuan, t.hargaTotal].join(';')),
    `;;TOTAL;;;${totalUang}`,
  ].join('\n') + '\n';
}
