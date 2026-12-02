// Unit test foto lapangan: matematika crop 16:9 (lib/foto-rasio.ts) dan validasi server (lib/foto.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  batasiGeser, batasiTransform, geserSetelahZoom, hitungPotong16x9, rasio16x9Valid, sumberCrop, transformAwal,
  ukuranMuat, MAKS_PIKSEL_SUMBER,
} from '../lib/foto-rasio.ts';
import { dimensiGambar, kunciFoto, urlFoto, validasiFoto } from '../lib/foto.ts';
import { tipeGambarDariIsi } from '../lib/dimensi-gambar.ts';

const dekat = (a: number, b: number, eps = 0.001) => Math.abs(a - b) <= eps;

// ─── hitungPotong16x9 ───────────────────────────────────────────────────────

test('hitungPotong16x9: gambar 16:9 terpotong penuh', () => {
  assert.deepEqual(hitungPotong16x9(1920, 1080), { sx: 0, sy: 0, cw: 1920, ch: 1080 });
  assert.deepEqual(hitungPotong16x9(1600, 900), { sx: 0, sy: 0, cw: 1600, ch: 900 });
});

test('hitungPotong16x9: gambar persegi dipotong vertikal di tengah', () => {
  const a = hitungPotong16x9(1000, 1000);
  assert.ok(dekat(a.cw, 1000));
  assert.ok(dekat(a.ch, 562.5));
  assert.ok(dekat(a.sx, 0));
  assert.ok(dekat(a.sy, 218.75));
});

test('hitungPotong16x9: gambar lebar dipotong horizontal di tengah', () => {
  const a = hitungPotong16x9(1000, 500);
  assert.ok(dekat(a.cw, 888.888));
  assert.ok(dekat(a.ch, 500));
  assert.ok(dekat(a.sx, 55.555));
  assert.ok(dekat(a.sy, 0));
});

// ─── ukuranMuat (auto-downscale foto besar) ─────────────────────────────────

test('ukuranMuat: foto ≤20 MP tidak diubah', () => {
  assert.deepEqual(ukuranMuat(1600, 900), { lebar: 1600, tinggi: 900, diskalakan: false });
  assert.deepEqual(ukuranMuat(4000, 3000), { lebar: 4000, tinggi: 3000, diskalakan: false });
  assert.deepEqual(ukuranMuat(20000, 1000), { lebar: 20000, tinggi: 1000, diskalakan: false }); // tepat 20 MP
});

test('ukuranMuat: foto >20 MP diperkecil, rasio dan area crop tetap aman', () => {
  const a = ukuranMuat(8000, 6000); // 48 MP
  assert.equal(a.diskalakan, true);
  assert.ok(a.lebar * a.tinggi <= MAKS_PIKSEL_SUMBER);
  assert.ok(dekat(a.lebar / a.tinggi, 8000 / 6000, 0.01));
  const areaA = hitungPotong16x9(a.lebar, a.tinggi);
  assert.ok(areaA.cw >= 800 && areaA.ch >= 450);

  const b = ukuranMuat(12000, 9000); // 108 MP
  assert.equal(b.diskalakan, true);
  assert.ok(b.lebar * b.tinggi <= MAKS_PIKSEL_SUMBER);
  assert.ok(dekat(b.lebar / b.tinggi, 12000 / 9000, 0.01));
});

test('ukuranMuat: panorama ekstrem tidak diperkecil sampai area crop <800×450', () => {
  const a = ukuranMuat(100000, 500);
  assert.equal(a.diskalakan, true);
  const area = hitungPotong16x9(a.lebar, a.tinggi);
  assert.ok(area.cw >= 800 - 0.001 && area.ch >= 450 - 0.001);
});

// ─── rasio16x9Valid ─────────────────────────────────────────────────────────

test('rasio16x9Valid: menerima 16:9, menolak rasio lain', () => {
  assert.equal(rasio16x9Valid(1600, 900), true);
  assert.equal(rasio16x9Valid(1920, 1080), true);
  assert.equal(rasio16x9Valid(1024, 768), false);
  assert.equal(rasio16x9Valid(1000, 1000), false);
  assert.equal(rasio16x9Valid(0, 100), false);
  assert.equal(rasio16x9Valid(1600, 0), false);
});

// ─── transformAwal & batasiGeser ────────────────────────────────────────────

test('transformAwal: gambar menutup bingkai dan terpusat', () => {
  // Bingkai 640×360, gambar 1000×1000 → cover 640×640, geserY = (360−640)/2 = −140.
  const t = transformAwal(1000, 1000, 640, 360);
  assert.equal(t.skala, 1);
  assert.ok(dekat(t.geserX, 0));
  assert.ok(dekat(t.geserY, -140));
});

test('batasiGeser: geser berlebihan selalu di-clamp tanpa menyisakan area kosong', () => {
  // tampil 640×640 di bingkai 640×360 → geserX ∈ [0,0], geserY ∈ [−280,0].
  assert.deepEqual(batasiGeser(100, 0, 640, 640, 640, 360), { geserX: 0, geserY: 0 });
  assert.deepEqual(batasiGeser(-50, 0, 640, 640, 640, 360), { geserX: 0, geserY: 0 });
  assert.deepEqual(batasiGeser(0, 50, 640, 640, 640, 360), { geserX: 0, geserY: 0 });
  assert.deepEqual(batasiGeser(0, -500, 640, 640, 640, 360), { geserX: 0, geserY: -280 });
  assert.deepEqual(batasiGeser(0, -140, 640, 640, 640, 360), { geserX: 0, geserY: -140 });
});

test('batasiTransform: bingkai berubah ukuran, posisi tetap di dalam batas', () => {
  // Bingkai 640×480: batas Y = [−160, 0]; −140 masih sah.
  const t = batasiTransform({ skala: 1, geserX: 0, geserY: -140 }, 1000, 1000, 640, 480);
  assert.equal(t.skala, 1);
  assert.ok(dekat(t.geserX, 0));
  assert.ok(dekat(t.geserY, -140));
  // Bingkai 640×200: batas Y = [−440, 0]; −500 di-clamp ke −440.
  const t2 = batasiTransform({ skala: 1, geserX: 0, geserY: -500 }, 1000, 1000, 640, 200);
  assert.ok(dekat(t2.geserY, -440));
});

// ─── geserSetelahZoom ───────────────────────────────────────────────────────

test('geserSetelahZoom: titik tengah bingkai tetap dan hasil tetap menutup bingkai', () => {
  const awal = transformAwal(1000, 1000, 640, 360);
  const t = geserSetelahZoom(awal, 1000, 1000, 640, 360, 2);
  assert.equal(t.skala, 2);
  assert.ok(dekat(t.geserX, -320));
  assert.ok(dekat(t.geserY, -460));

  // Titik tengah bingkai tetap menunjuk piksel gambar yang sama (500,500 dalam koordinat gambar).
  const efektif = (skala: number) => Math.max(640 / 1000, 360 / 1000) * skala;
  const tengahLama = { x: (320 - awal.geserX) / efektif(awal.skala), y: (180 - awal.geserY) / efektif(awal.skala) };
  const tengahBaru = { x: (320 - t.geserX) / efektif(t.skala), y: (180 - t.geserY) / efektif(t.skala) };
  assert.ok(dekat(tengahLama.x, tengahBaru.x));
  assert.ok(dekat(tengahLama.y, tengahBaru.y));
});

// ─── sumberCrop ─────────────────────────────────────────────────────────────

test('sumberCrop: transform awal menghasilkan crop vertikal tengah', () => {
  const t = transformAwal(1000, 1000, 640, 360);
  const a = sumberCrop(1000, 1000, 640, 360, t);
  assert.ok(dekat(a.sw, 1000));
  assert.ok(dekat(a.sh, 562.5));
  assert.ok(dekat(a.sx, 0));
  assert.ok(dekat(a.sy, 218.75));
});

test('sumberCrop: hasil tetap di dalam batas gambar setelah geser dan zoom', () => {
  const t = geserSetelahZoom(transformAwal(1000, 1000, 640, 360), 1000, 1000, 640, 360, 2);
  const a = sumberCrop(1000, 1000, 640, 360, t);
  assert.ok(a.sx >= 0 && a.sy >= 0);
  assert.ok(a.sx + a.sw <= 1000 + 0.001);
  assert.ok(a.sy + a.sh <= 1000 + 0.001);
  assert.ok(dekat(a.sx, 250));
  assert.ok(dekat(a.sy, 359.375));
});

// ─── dimensiGambar ──────────────────────────────────────────────────────────

function pngSintetis(lebar: number, tinggi: number): Uint8Array {
  const b = new Uint8Array(33);
  [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].forEach((v, i) => { b[i] = v; });
  // Panjang chunk IHDR = 13.
  b[8] = 0; b[9] = 0; b[10] = 0; b[11] = 13;
  b[12] = 0x49; b[13] = 0x48; b[14] = 0x44; b[15] = 0x52; // "IHDR"
  b[16] = (lebar >>> 24) & 0xff; b[17] = (lebar >>> 16) & 0xff; b[18] = (lebar >>> 8) & 0xff; b[19] = lebar & 0xff;
  b[20] = (tinggi >>> 24) & 0xff; b[21] = (tinggi >>> 16) & 0xff; b[22] = (tinggi >>> 8) & 0xff; b[23] = tinggi & 0xff;
  b[24] = 8; b[25] = 2; // bit depth 8, warna truecolor
  return b;
}

function jpegSintetis(lebar: number, tinggi: number): Uint8Array {
  const b = new Uint8Array(24);
  b[0] = 0xff; b[1] = 0xd8; // SOI
  b[2] = 0xff; b[3] = 0xc0; // SOF0
  b[4] = 0; b[5] = 17; // panjang segmen
  b[6] = 8; // presisi
  b[7] = (tinggi >>> 8) & 0xff; b[8] = tinggi & 0xff;
  b[9] = (lebar >>> 8) & 0xff; b[10] = lebar & 0xff;
  b[11] = 3; // 3 komponen
  return b;
}

function webpVp8x(lebar: number, tinggi: number): Uint8Array {
  const b = new Uint8Array(30);
  [0x52, 0x49, 0x46, 0x46].forEach((v, i) => { b[i] = v; }); // "RIFF"
  [0x57, 0x45, 0x42, 0x50].forEach((v, i) => { b[8 + i] = v; }); // "WEBP"
  [0x56, 0x50, 0x38, 0x58].forEach((v, i) => { b[12 + i] = v; }); // "VP8X"
  b[16] = 0x0a; // ukuran chunk
  const w = lebar - 1, h = tinggi - 1;
  b[24] = w & 0xff; b[25] = (w >>> 8) & 0xff; b[26] = (w >>> 16) & 0xff;
  b[27] = h & 0xff; b[28] = (h >>> 8) & 0xff; b[29] = (h >>> 16) & 0xff;
  return b;
}

function webpVp8l(lebar: number, tinggi: number): Uint8Array {
  const b = new Uint8Array(30);
  [0x52, 0x49, 0x46, 0x46].forEach((v, i) => { b[i] = v; }); // "RIFF"
  [0x57, 0x45, 0x42, 0x50].forEach((v, i) => { b[8 + i] = v; }); // "WEBP"
  [0x56, 0x50, 0x38, 0x4c].forEach((v, i) => { b[12 + i] = v; }); // "VP8L"
  b[16] = 0x05; // ukuran chunk
  b[20] = 0x2f; // signature lossless
  const bit = (((tinggi - 1) & 0x3fff) << 14) | ((lebar - 1) & 0x3fff);
  b[21] = bit & 0xff; b[22] = (bit >>> 8) & 0xff; b[23] = (bit >>> 16) & 0xff; b[24] = (bit >>> 24) & 0xff;
  return b;
}

test('dimensiGambar: membaca PNG dan JPEG sintetis', () => {
  assert.deepEqual(dimensiGambar(pngSintetis(1600, 900), 'image/png'), { lebar: 1600, tinggi: 900 });
  assert.deepEqual(dimensiGambar(jpegSintetis(1920, 1080), 'image/jpeg'), { lebar: 1920, tinggi: 1080 });
  assert.equal(dimensiGambar(pngSintetis(1600, 900), 'image/jpeg'), null); // tipe salah
  assert.equal(dimensiGambar(new Uint8Array([1, 2, 3]), 'image/png'), null); // terlalu pendek
});

test('dimensiGambar: membaca WebP VP8X dan VP8L, serta tipe dari magic bytes', () => {
  assert.deepEqual(dimensiGambar(webpVp8x(1600, 900), 'image/webp'), { lebar: 1600, tinggi: 900 });
  assert.deepEqual(dimensiGambar(webpVp8l(800, 450), 'image/webp'), { lebar: 800, tinggi: 450 });
  assert.equal(dimensiGambar(webpVp8x(1600, 900), 'image/png'), null); // tipe salah

  assert.equal(tipeGambarDariIsi(webpVp8x(1600, 900)), 'image/webp');
  assert.equal(tipeGambarDariIsi(pngSintetis(1600, 900)), 'image/png');
  assert.equal(tipeGambarDariIsi(jpegSintetis(1920, 1080)), 'image/jpeg');
  assert.equal(tipeGambarDariIsi(new Uint8Array([1, 2, 3])), null);
});

// ─── validasiFoto ───────────────────────────────────────────────────────────

test('validasiFoto: menerima PNG 1600×900', () => {
  const v = validasiFoto(pngSintetis(1600, 900));
  assert.equal(v.ok, true);
  if (v.ok) {
    assert.equal(v.tipe, 'image/png');
    assert.equal(v.ekstensi, 'png');
    assert.equal(v.lebar, 1600);
    assert.equal(v.tinggi, 900);
  }
});

test('validasiFoto: menolak rasio bukan 16:9', () => {
  const v = validasiFoto(pngSintetis(1024, 768));
  assert.equal(v.ok, false);
  assert.equal(v.ok ? '' : v.kode, 'RASIO_TIDAK_SESUAI');
});

test('validasiFoto: menolak foto di bawah 800×450', () => {
  const v = validasiFoto(pngSintetis(640, 360));
  assert.equal(v.ok, false);
  assert.equal(v.ok ? '' : v.kode, 'TERLALU_KECIL');
});

test('validasiFoto: menolak PDF', () => {
  const isi = new Uint8Array(64);
  [0x25, 0x50, 0x44, 0x46, 0x2d].forEach((v, i) => { isi[i] = v; }); // "%PDF-"
  const v = validasiFoto(isi);
  assert.equal(v.ok, false);
  assert.equal(v.ok ? '' : v.kode, 'TIPE_TIDAK_DIDUKUNG');
});

test('validasiFoto: menolak berkas kosong dan melebihi 5 MB', () => {
  const kosong = validasiFoto(new Uint8Array(0));
  assert.equal(kosong.ok, false);
  assert.equal(kosong.ok ? '' : kosong.kode, 'KOSONG');

  const besar = validasiFoto(new Uint8Array(5 * 1024 * 1024 + 1));
  assert.equal(besar.ok, false);
  assert.equal(besar.ok ? '' : besar.kode, 'TERLALU_BESAR');
});

test('validasiFoto: menolak gambar rusak (JPEG tanpa SOF)', () => {
  const rusak = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const v = validasiFoto(rusak);
  assert.equal(v.ok, false);
  assert.equal(v.ok ? '' : v.kode, 'GAMBAR_RUSAK');
});

// ─── kunciFoto & urlFoto ────────────────────────────────────────────────────

test('kunciFoto: pola lapangan/{id}/{hex32}.{ext}', () => {
  assert.match(kunciFoto(3, 'jpg'), /^lapangan\/3\/[a-f0-9]{32}\.jpg$/);
  assert.match(kunciFoto(12, 'png'), /^lapangan\/12\/[a-f0-9]{32}\.png$/);
});

function aturEnv(nilai: Record<string, string | undefined>) {
  const simpan: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(nilai)) {
    simpan[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  return () => {
    for (const [k, v] of Object.entries(simpan)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  };
}

test('urlFoto: Supabase memakai STORAGE_PUBLIC_BASE_URL', () => {
  const kembali = aturEnv({
    SUPABASE_URL: 'https://sb.example.com',
    SUPABASE_SERVICE_ROLE_KEY: 'kunci',
    STORAGE_PUBLIC_BASE_URL: 'https://cdn.example.com/storage/v1/object/public/foto-lapangan/',
    NODE_ENV: 'production',
  });
  try {
    assert.equal(urlFoto('lapangan/3/abc.jpg'), 'https://cdn.example.com/storage/v1/object/public/foto-lapangan/lapangan/3/abc.jpg');
    assert.equal(urlFoto(null), null);
    assert.equal(urlFoto(undefined), null);
  } finally {
    kembali();
  }
});

test('urlFoto: tanpa Supabase (non-produksi) memakai /api/foto', () => {
  const kembali = aturEnv({
    SUPABASE_URL: undefined,
    SUPABASE_SERVICE_ROLE_KEY: undefined,
    STORAGE_PUBLIC_BASE_URL: undefined,
    NODE_ENV: 'test',
  });
  try {
    assert.equal(urlFoto('lapangan/3/abc.jpg'), '/api/foto/lapangan/3/abc.jpg');
  } finally {
    kembali();
  }
});

test('urlFoto: produksi tanpa STORAGE_PUBLIC_BASE_URL → null (UI jatuh ke ilustrasi)', () => {
  const kembali = aturEnv({
    SUPABASE_URL: undefined,
    SUPABASE_SERVICE_ROLE_KEY: undefined,
    STORAGE_PUBLIC_BASE_URL: undefined,
    NODE_ENV: 'production',
  });
  try {
    assert.equal(urlFoto('lapangan/3/abc.jpg'), null);
  } finally {
    kembali();
  }
});
