import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  METODE_PEMBAYARAN, normalisasiPengaturan, validasiPengaturan, type InputPengaturan,
} from '../lib/admin/pengaturan/rules.ts';

const VALID: InputPengaturan = {
  rekening: { bank: 'Bank BCA', nomor: '1234 567 890', atasNama: 'FieldGo Sport' },
  batasBayarJam: 24,
  gatewayAktif: true,
  metodeAktif: ['qris', 'dana'],
};

test('validasiPengaturan: batas bayar 1–72 jam diterima', () => {
  assert.deepEqual(validasiPengaturan(VALID), []);
  assert.deepEqual(validasiPengaturan({ ...VALID, rekening: null, metodeAktif: [] }), []);
  assert.deepEqual(validasiPengaturan({ ...VALID, batasBayarJam: 1 }), []);
  assert.deepEqual(validasiPengaturan({ ...VALID, batasBayarJam: 72 }), []);
});

test('validasiPengaturan: batas bayar di luar rentang ditolak', () => {
  for (const jam of [0, 73, 1.5, -1]) assert.ok(validasiPengaturan({ ...VALID, batasBayarJam: jam }).length, `jam ${jam}`);
});

test('validasiPengaturan: field batas pembatalan lama diabaikan (kebijakan tetap H-7/H-1)', () => {
  const lama = { ...VALID, batasPembatalanHari: 0 } as unknown as InputPengaturan;
  assert.deepEqual(validasiPengaturan(lama), []);
});

test('validasiPengaturan: rekening separuh/rusak dan metode asing ditolak', () => {
  const galat = validasiPengaturan({
    ...VALID,
    rekening: { bank: '', nomor: '12ab', atasNama: '' },
    metodeAktif: ['qris', 'bitcoin'],
  });
  assert.ok(galat.some((g) => g.includes('bank')));
  assert.ok(galat.some((g) => g.includes('Nomor rekening')));
  assert.ok(galat.some((g) => g.includes('pemilik rekening')));
  assert.ok(galat.some((g) => g.includes('bitcoin')));
});

test('normalisasiPengaturan: angka string, metode unik, dan rekening dirapikan', () => {
  const n = normalisasiPengaturan({
    rekening: { bank: ' Bank BCA ', nomor: ' 1234 567 890 ', atasNama: ' FieldGo ' },
    batasBayarJam: '12',
    batasPembatalanHari: '3',
    gatewayAktif: true,
    metodeAktif: ['qris', 'qris', ' dana ', 5, ''],
  });

  assert.equal(n.batasBayarJam, 12);
  assert.equal(n.gatewayAktif, true);
  assert.deepEqual(n.metodeAktif, ['qris', 'dana']);
  assert.deepEqual(n.rekening, { bank: 'Bank BCA', nomor: '1234 567 890', atasNama: 'FieldGo' });
  assert.equal('batasPembatalanHari' in n, false);
});

test('normalisasiPengaturan: rekening kosong menjadi null dan gateway hanya true bila boolean true', () => {
  const kosong = normalisasiPengaturan({
    rekening: { bank: '', nomor: '', atasNama: '' },
    batasBayarJam: 24, gatewayAktif: 'ya',
  });
  assert.equal(kosong.rekening, null);
  assert.equal(kosong.gatewayAktif, false);
  assert.deepEqual(kosong.metodeAktif, []);
});

test('METODE_PEMBAYARAN: kode unik dan seluruhnya dikenal validasi', () => {
  const kode = METODE_PEMBAYARAN.map((m) => m.kode);
  assert.equal(new Set(kode).size, kode.length);
  assert.deepEqual(validasiPengaturan({ ...VALID, metodeAktif: kode }), []);
});
