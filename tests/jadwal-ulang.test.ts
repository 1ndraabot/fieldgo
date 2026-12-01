import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword } from '../lib/auth/crypto.ts';
import { buatLimiter } from '../lib/auth/ratelimit.ts';
import { masuk, type AuthDeps } from '../lib/auth/service.ts';
import { buatHandlersRiwayat } from '../lib/riwayat/handlers.ts';
import { validasiJadwalUlang } from '../lib/riwayat/rules.ts';
import { AjuanSchema, JadwalUlangSchema } from '../lib/riwayat/schema.ts';
import {
  ajukanJadwalUlang, type PesananAjuan, type RiwayatStore, type SlotTarget,
} from '../lib/riwayat/service.ts';
import { buatMemoryStore as buatAuthMemoryStore } from './helpers/memory-store.ts';

// 18 Nov 2026 = Rabu, 09.00 WIB.
const NOW = new Date('2026-11-18T02:00:00Z');
const HARI_INI = '2026-11-18';
const BESOK = '2026-11-19';
const ENAM_HARI = '2026-11-24'; // H-6: reschedule masih boleh
const TUJUH_HARI = '2026-11-25'; // H-7: refund masih bisa, reschedule tidak
const TANGGAL_BARU = '2026-11-21';

const PESANAN: PesananAjuan = {
  id: 10, penggunaId: 7, status: 'terkonfirmasi', tanggal: ENAM_HARI,
  lapanganId: 3, jamMulai: 9, jamSelesai: 11, jumlahJam: 2, totalHarga: 200_000,
  sudahDiajukan: false, sudahDijadwalkan: false,
};

// Pesanan 1 jam: 09.00–10.00 pada tanggal yang sama (uji kasus "harus tepat 1 jam").
const PESANAN_SATU_JAM: PesananAjuan = { ...PESANAN, jumlahJam: 1, jamMulai: 9, jamSelesai: 10 };

const INPUT = { tanggal: TANGGAL_BARU, jamMulai: 10, jamSelesai: 12, alasan: 'Ada acara keluarga pada jadwal sebelumnya.' };

// ─── Aturan murni ───────────────────────────────────────────────────────────

test('validasiJadwalUlang: tanggal, rentang jam, maksimal 4 jam, alasan', () => {
  assert.deepEqual(validasiJadwalUlang(INPUT), {});
  assert.ok(validasiJadwalUlang({ ...INPUT, tanggal: '21-11-2026' }).tanggal);
  assert.ok(validasiJadwalUlang({ ...INPUT, jamMulai: 12, jamSelesai: 12 }).jam);
  assert.ok(validasiJadwalUlang({ ...INPUT, jamMulai: 5 }).jam);
  assert.ok(validasiJadwalUlang({ ...INPUT, jamSelesai: 25 }).jam);
  assert.ok(validasiJadwalUlang({ ...INPUT, jamMulai: 10, jamSelesai: 15 }).jam); // 5 jam
  assert.ok(validasiJadwalUlang({ ...INPUT, alasan: 'pendek' }).alasan);
});

test('validasiJadwalUlang: durasi wajib sama dengan pesanan awal', () => {
  assert.deepEqual(validasiJadwalUlang(INPUT, 2), {});
  assert.ok(validasiJadwalUlang(INPUT, 1).jam); // 2 jam ≠ 1 jam
  assert.ok(validasiJadwalUlang({ ...INPUT, jamSelesai: 11 }, 2).jam); // 1 jam ≠ 2 jam
  assert.ok(validasiJadwalUlang({ ...INPUT, jamSelesai: 13 }, 2).jam); // 3 jam ≠ 2 jam
  // Tanpa durasiWajib, bentuk tetap valid (kompatibel dengan pemanggil lama).
  assert.deepEqual(validasiJadwalUlang(INPUT), {});
});

// ─── Service ────────────────────────────────────────────────────────────────

type OpsiStore = { hasilPindah?: 'ok' | 'status' | 'slot' };

function buatStore(awal: PesananAjuan | null, opsi: OpsiStore = {}) {
  let pesanan = awal;
  const dipindah: Parameters<RiwayatStore['pindahkanJadwal']>[0][] = [];
  const store: RiwayatStore = {
    async cariPesananMilik(_kode, penggunaId) {
      return pesanan && pesanan.penggunaId === penggunaId ? pesanan : null;
    },
    async ajukan() { return false; },
    async pindahkanJadwal(d) {
      dipindah.push(d);
      const hasil = opsi.hasilPindah ?? 'ok';
      if (hasil === 'ok' && pesanan) {
        pesanan = {
          ...pesanan, tanggal: d.tanggalBaru, jamMulai: d.jamMulaiBaru, jamSelesai: d.jamSelesaiBaru,
          jumlahJam: d.jamSelesaiBaru - d.jamMulaiBaru, sudahDijadwalkan: true,
        };
      }
      return hasil;
    },
  };
  return { store, dipindah };
}

const ajukanDengan = async (
  pesanan: PesananAjuan | null,
  input = INPUT,
  opsi: OpsiStore & { slot?: SlotTarget } = {},
) => {
  const s = buatStore(pesanan, opsi);
  const hasil = await ajukanJadwalUlang({
    store: s.store, sekarang: () => NOW,
    slotTersedia: async () => opsi.slot ?? { tersedia: true, hargaPerJam: [100_000, 100_000] },
  }, { penggunaId: 7, kode: 'FGO-UJI01', ...input });
  return { ...s, hasil };
};

test('ajukanJadwalUlang: kepemilikan, status, sekali per pesanan, dan H-1', async () => {
  assert.deepEqual((await ajukanDengan(null)).hasil, { ok: false, kode: 'TIDAK_DITEMUKAN' });
  assert.deepEqual((await ajukanDengan({ ...PESANAN, penggunaId: 99 })).hasil, { ok: false, kode: 'TIDAK_DITEMUKAN' });
  assert.deepEqual((await ajukanDengan({ ...PESANAN, sudahDijadwalkan: true })).hasil, { ok: false, kode: 'SUDAH_DIJADWALKAN' });
  assert.deepEqual((await ajukanDengan({ ...PESANAN, status: 'menunggu_verifikasi' })).hasil, { ok: false, kode: 'STATUS_BERUBAH' });
  assert.deepEqual((await ajukanDengan({ ...PESANAN, status: 'pengajuan_pembatalan' })).hasil, { ok: false, kode: 'STATUS_BERUBAH' });

  // H-7 masih bisa refund, jadi reschedule ditolak; H-0 juga ditolak.
  assert.deepEqual((await ajukanDengan({ ...PESANAN, tanggal: TUJUH_HARI })).hasil, { ok: false, kode: 'LEWAT_BATAS' });
  assert.deepEqual((await ajukanDengan({ ...PESANAN, tanggal: HARI_INI })).hasil, { ok: false, kode: 'LEWAT_BATAS' });
});

test('ajukanJadwalUlang: validasi bentuk dan tanggal di luar horizon', async () => {
  const pendek = await ajukanDengan(PESANAN, { ...INPUT, alasan: 'pendek' });
  assert.equal(pendek.hasil.ok, false);
  if (!pendek.hasil.ok && pendek.hasil.kode === 'VALIDASI') assert.ok(pendek.hasil.galat.alasan);
  else assert.fail('harus VALIDASI');
  assert.equal(pendek.dipindah.length, 0);

  assert.deepEqual((await ajukanDengan(PESANAN, { ...INPUT, tanggal: HARI_INI })).hasil, { ok: false, kode: 'TANGGAL_TIDAK_SAH' });
  assert.deepEqual((await ajukanDengan(PESANAN, { ...INPUT, tanggal: '2026-12-19' })).hasil, { ok: false, kode: 'TANGGAL_TIDAK_SAH' });
  assert.deepEqual((await ajukanDengan(PESANAN, { ...INPUT, tanggal: PESANAN.tanggal, jamMulai: 9, jamSelesai: 11 })).hasil, { ok: false, kode: 'JADWAL_SAMA' });
});

test('ajukanJadwalUlang: slot terisi ditolak tanpa transaksi', async () => {
  const kosong = await ajukanDengan(PESANAN, INPUT, { slot: { tersedia: false, hargaPerJam: [] } });
  assert.deepEqual(kosong.hasil, { ok: false, kode: 'SLOT_TERISI' });
  assert.equal(kosong.dipindah.length, 0);

  const bentrok = await ajukanDengan(PESANAN, INPUT, { hasilPindah: 'slot' });
  assert.deepEqual(bentrok.hasil, { ok: false, kode: 'SLOT_TERISI' });
});

test('ajukanJadwalUlang: sukses memindahkan slot dengan harga per jam dari basis data', async () => {
  const s = await ajukanDengan(PESANAN);
  assert.deepEqual(s.hasil, { ok: true });
  assert.equal(s.dipindah.length, 1);
  assert.deepEqual(s.dipindah[0], {
    pesananId: 10, penggunaId: 7, now: NOW, lapanganId: 3,
    tanggalLama: ENAM_HARI, jamMulaiLama: 9, jamSelesaiLama: 11,
    tanggalBaru: TANGGAL_BARU, jamMulaiBaru: 10, jamSelesaiBaru: 12,
    hargaPerJam: [100_000, 100_000], alasan: INPUT.alasan,
  });
});

test('ajukanJadwalUlang: durasi baru harus sama dengan durasi pesanan awal', async () => {
  const kurang = await ajukanDengan(PESANAN, { ...INPUT, jamMulai: 10, jamSelesai: 11 });
  assert.equal(kurang.hasil.ok, false);
  if (!kurang.hasil.ok && kurang.hasil.kode === 'VALIDASI') assert.ok(kurang.hasil.galat.jam);
  else assert.fail('harus VALIDASI');
  assert.equal(kurang.dipindah.length, 0);

  const lebih = await ajukanDengan(PESANAN, { ...INPUT, jamMulai: 10, jamSelesai: 13 });
  assert.equal(lebih.hasil.ok, false);
  if (!lebih.hasil.ok && lebih.hasil.kode === 'VALIDASI') assert.ok(lebih.hasil.galat.jam);
  else assert.fail('harus VALIDASI');
  assert.equal(lebih.dipindah.length, 0);

  const satuKeDua = await ajukanDengan(PESANAN_SATU_JAM, { ...INPUT, jamMulai: 10, jamSelesai: 12 });
  assert.equal(satuKeDua.hasil.ok, false);
  if (!satuKeDua.hasil.ok && satuKeDua.hasil.kode === 'VALIDASI') assert.ok(satuKeDua.hasil.galat.jam);
  else assert.fail('harus VALIDASI');
  assert.equal(satuKeDua.dipindah.length, 0);
});

test('ajukanJadwalUlang: pesanan 1 jam dipindah dengan durasi 1 jam', async () => {
  const s = await ajukanDengan(PESANAN_SATU_JAM,
    { ...INPUT, jamMulai: 10, jamSelesai: 11 },
    { slot: { tersedia: true, hargaPerJam: [100_000] } });
  assert.deepEqual(s.hasil, { ok: true });
  assert.equal(s.dipindah.length, 1);
  assert.deepEqual(s.dipindah[0], {
    pesananId: 10, penggunaId: 7, now: NOW, lapanganId: 3,
    tanggalLama: ENAM_HARI, jamMulaiLama: 9, jamSelesaiLama: 10,
    tanggalBaru: TANGGAL_BARU, jamMulaiBaru: 10, jamSelesaiBaru: 11,
    hargaPerJam: [100_000], alasan: INPUT.alasan,
  });
});

// ─── Handler HTTP ───────────────────────────────────────────────────────────

async function siapkanHandler(pesanan: PesananAjuan | null = PESANAN) {
  const authStore = buatAuthMemoryStore();
  const authDeps: AuthDeps = { store: authStore.store, baseUrl: 'http://app.test', sekarang: () => NOW, mailer: { kirim: async () => {} } };
  authStore.users.push(
    { id: 7, nama: 'Rani Putri', email: 'rani@email.com', kataSandi: await hashPassword('Lapangan24!'), nomorKontak: '081200000000', peran: 'penyewa', emailTerverifikasiPada: NOW, dinonaktifkanPada: null },
    { id: 8, nama: 'Bima', email: 'bima@email.com', kataSandi: await hashPassword('Lapangan24!'), nomorKontak: '081298765432', peran: 'penyewa', emailTerverifikasiPada: NOW, dinonaktifkanPada: null },
  );
  const token = async (email: string) => {
    const r = await masuk(authDeps, { email, kataSandi: 'Lapangan24!', peran: 'penyewa' });
    assert.ok(r.ok);
    return (r as { token: string }).token;
  };
  const s = buatStore(pesanan);
  const h = buatHandlersRiwayat({
    store: s.store, sekarang: () => NOW, auth: authDeps,
    skema: AjuanSchema, skemaJadwalUlang: JadwalUlangSchema,
    limiter: {
      ajuan: buatLimiter({ maks: 100, jendelaMs: 60_000, sekarang: () => NOW.getTime() }),
      jadwalUlang: buatLimiter({ maks: 100, jendelaMs: 60_000, sekarang: () => NOW.getTime() }),
    },
  });
  return { h, token, dipindah: s.dipindah };
}

const KODE = 'FGO-UJI01';
const req = (body: unknown, token?: string, tipe = 'application/json') => new Request('http://app.test/api/pesanan/FGO-UJI01/jadwal-ulang-ajuan', {
  method: 'POST',
  headers: { 'content-type': tipe, ...(token ? { cookie: `sesi=${token}` } : {}) },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});

test('handler jadwal-ulang: 401 tamu, 415 non-JSON, 404 kode salah, 400 validasi, 404 bukan pemilik', async () => {
  const s = await siapkanHandler();
  const token = await s.token('rani@email.com');
  assert.equal((await s.h.jadwalUlang(req(INPUT), KODE)).status, 401);
  assert.equal((await s.h.jadwalUlang(req(INPUT, token, 'text/plain'), KODE)).status, 415);
  assert.equal((await s.h.jadwalUlang(req(INPUT, token), 'bukan kode!')).status, 404);

  const salah = await s.h.jadwalUlang(req({ ...INPUT, alasan: 'pendek' }, token), KODE);
  assert.equal(salah.status, 400);
  assert.equal((await salah.json()).kode, 'VALIDASI');

  const orangLain = await s.h.jadwalUlang(req(INPUT, await s.token('bima@email.com')), KODE);
  assert.equal(orangLain.status, 404);
  assert.equal(s.dipindah.length, 0);
});

test('handler jadwal-ulang: 200 sekali, lalu 409 untuk pengajuan kedua', async () => {
  const s = await siapkanHandler();
  const token = await s.token('rani@email.com');
  const a = await s.h.jadwalUlang(req(INPUT, token), KODE);
  assert.equal(a.status, 200);
  assert.deepEqual(await a.json(), { ok: true });
  assert.equal(s.dipindah.length, 1);

  const b = await s.h.jadwalUlang(req({ ...INPUT, tanggal: BESOK }, token), KODE);
  assert.equal(b.status, 409);
  assert.equal((await b.json()).kode, 'SUDAH_DIJADWALKAN');
});

test('handler jadwal-ulang: durasi tidak sesuai pesanan awal ditolak 400', async () => {
  const s = await siapkanHandler(PESANAN_SATU_JAM);
  const res = await s.h.jadwalUlang(req(INPUT, await s.token('rani@email.com')), KODE);
  assert.equal(res.status, 400);
  const b = await res.json();
  assert.equal(b.kode, 'VALIDASI');
  assert.ok(b.galat.jam);
  assert.equal(s.dipindah.length, 0);
});

test('handler jadwal-ulang: 409 saat refund masih berlaku atau tanggal tidak sah', async () => {
  const refund = await siapkanHandler({ ...PESANAN, tanggal: TUJUH_HARI });
  const r1 = await refund.h.jadwalUlang(req(INPUT, await refund.token('rani@email.com')), KODE);
  assert.equal(r1.status, 409);
  assert.equal((await r1.json()).kode, 'LEWAT_BATAS');

  const lewat = await siapkanHandler();
  const r2 = await lewat.h.jadwalUlang(req({ ...INPUT, tanggal: '2026-12-19' }, await lewat.token('rani@email.com')), KODE);
  assert.equal(r2.status, 400);
  assert.equal((await r2.json()).kode, 'TANGGAL_TIDAK_SAH');
});
