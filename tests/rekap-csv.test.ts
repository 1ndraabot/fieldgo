import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buatCsvRekap, stempelCsv } from '../lib/admin/rekap/csv.ts';
import { geserBulan } from '../lib/format.ts';
import type { BarisTransaksiRekap } from '../lib/admin/rekap/data.ts';

const transaksi: BarisTransaksiRekap[] = [
  { no: 1, timestamp: new Date('2026-11-03T12:30:00Z'), lapanganNama: 'Futsal Arena A', jumlahJam: 2, hargaSatuan: 95000, hargaTotal: 190000 },
  { no: 2, timestamp: new Date('2026-11-04T01:05:00Z'), lapanganNama: 'Badminton Court 1', jumlahJam: 1, hargaSatuan: 60000, hargaTotal: 60000 },
];

test('CSV rekap: header tetap sesuai permintaan', () => {
  const baris = buatCsvRekap(transaksi, 250000).split('\n');
  assert.equal(baris[0], 'No;Timestamp;Nama Lapangan;Jumlah Pesan (Jam);Harga Satuan;Harga Total');
});

test('CSV rekap: satu baris per transaksi dengan kolom berurutan', () => {
  const baris = buatCsvRekap(transaksi, 250000).split('\n');
  assert.equal(baris[1], '1;2026-11-03 19:30;Futsal Arena A;2;95000;190000');
  assert.equal(baris[2], '2;2026-11-04 08:05;Badminton Court 1;1;60000;60000');
});

test('CSV rekap: baris terakhir berisi TOTAL seluruh uang', () => {
  const baris = buatCsvRekap(transaksi, 250000).split('\n');
  assert.equal(baris[3], ';;TOTAL;;;250000');
  assert.equal(baris.at(-1), ''); // diakhiri newline
});

test('stempelCsv memakai WIB (UTC+7)', () => {
  assert.equal(stempelCsv(new Date('2026-11-03T17:00:00Z')), '2026-11-04 00:00');
});

test('geserBulan melintasi pergantian tahun', () => {
  assert.equal(geserBulan('2026-11', -1), '2026-10');
  assert.equal(geserBulan('2026-01', -1), '2025-12');
  assert.equal(geserBulan('2026-12', 1), '2027-01');
});
