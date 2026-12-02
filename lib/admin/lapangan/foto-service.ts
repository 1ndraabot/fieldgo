/**
 * Layanan foto lapangan untuk admin (FR-ADM-02 foto).
 * Urutan kerja selalu: validasi server dulu → simpan storage → catat DB;
 * bila DB gagal, berkas yatim di storage dibersihkan.
 */
import { Prisma } from '@prisma/client';
import { db } from '../../db.ts';
import { DEMO } from '../../demo.ts';
import { StorageBelumDikonfigurasi, buatStoragePublik } from '../../storage.ts';
import { PESAN_FOTO, kunciFoto, validasiFoto, type HasilValidasiFoto } from '../../foto.ts';

export const MAKS_FOTO = 6;

export type KodeFoto =
  | 'MODE_DEMO'
  | 'TIDAK_DITEMUKAN'
  | 'VALIDASI'
  | 'TERLALU_BESAR'
  | 'TIPE_TIDAK_DIDUKUNG'
  | 'KONFLIK'
  | 'STORAGE_BELUM_DIKONFIGURASI';

export type HasilFoto<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; kode: KodeFoto; pesan: string };

const gagal = <T>(kode: KodeFoto, pesan: string): HasilFoto<T> => ({ ok: false, kode, pesan });

const modeDemo = <T>(): HasilFoto<T> =>
  gagal('MODE_DEMO', 'Mode demo tanpa basis data: perubahan tidak dapat disimpan.');

/** Terjemahkan hasil validasi berkas menjadi kode HTTP yang tepat. */
function dariValidasi<T>(v: Extract<HasilValidasiFoto, { ok: false }>): HasilFoto<T> {
  if (v.kode === 'TERLALU_BESAR') return gagal('TERLALU_BESAR', PESAN_FOTO.TERLALU_BESAR);
  if (v.kode === 'TIPE_TIDAK_DIDUKUNG') return gagal('TIPE_TIDAK_DIDUKUNG', PESAN_FOTO.TIPE_TIDAK_DIDUKUNG);
  return gagal('VALIDASI', PESAN_FOTO[v.kode]);
}

const idValid = (id: number): boolean => Number.isInteger(id) && id > 0 && id <= 999_999_999;

/** Pastikan lapangan ada; pesan seragam untuk id yang tidak dikenal. */
async function lapanganAda(lapanganId: number): Promise<boolean> {
  return (await db.lapangan.findUnique({ where: { id: lapanganId }, select: { id: true } })) !== null;
}

/** Simpan foto baru: validasi → storage publik → baris foto_lapangan (urutan & utama otomatis). */
export async function simpanFoto(lapanganId: number, isi: Uint8Array): Promise<HasilFoto<{ id: number; berkas: string; fotoUtama: boolean }>> {
  if (DEMO) return modeDemo();
  if (!idValid(lapanganId)) return gagal('TIDAK_DITEMUKAN', 'Lapangan tidak ditemukan.');

  const v = validasiFoto(isi);
  if (!v.ok) return dariValidasi(v);

  if (!(await lapanganAda(lapanganId))) return gagal('TIDAK_DITEMUKAN', 'Lapangan tidak ditemukan.');
  if ((await db.fotoLapangan.count({ where: { lapanganId } })) >= MAKS_FOTO) {
    return gagal('KONFLIK', `Maksimal ${MAKS_FOTO} foto per lapangan.`);
  }

  let storage: ReturnType<typeof buatStoragePublik>;
  try {
    storage = buatStoragePublik(); // lazy: konfigurasi env diperiksa hanya saat benar-benar unggah
  } catch (e) {
    if (e instanceof StorageBelumDikonfigurasi) return gagal('STORAGE_BELUM_DIKONFIGURASI', e.message);
    throw e;
  }

  const kunci = kunciFoto(lapanganId, v.ekstensi);
  await storage.simpan(kunci, isi, v.tipe);
  const bersihkan = () => storage.hapus(kunci).catch((e) => console.error('[foto] gagal membersihkan berkas yatim', kunci, e));

  try {
    const foto = await db.$transaction(async (tx) => {
      const jumlah = await tx.fotoLapangan.count({ where: { lapanganId } });
      // Foto pertama otomatis menjadi utama; berikutnya menumpuk di urutan akhir.
      return tx.fotoLapangan.create({
        data: {
          lapanganId, berkas: kunci, tipeBerkas: v.tipe, ukuranBerkas: isi.length,
          urutan: jumlah, fotoUtama: jumlah === 0,
        },
        select: { id: true, berkas: true, fotoUtama: true },
      });
    });
    return { ok: true, data: { id: foto.id, berkas: foto.berkas, fotoUtama: foto.fotoUtama } };
  } catch (e) {
    await bersihkan();
    throw e;
  }
}

/** Hapus satu foto; bila yang dihapus foto utama, foto berurutan berikutnya promosi menjadi utama. */
export async function hapusFoto(lapanganId: number, fotoId: number): Promise<HasilFoto> {
  if (DEMO) return modeDemo();
  if (!idValid(lapanganId) || !idValid(fotoId)) return gagal('TIDAK_DITEMUKAN', 'Foto tidak ditemukan.');

  let kunciHapus: string | null = null;
  try {
    kunciHapus = await db.$transaction(async (tx) => {
      const f = await tx.fotoLapangan.findFirst({
        where: { id: fotoId, lapanganId },
        select: { id: true, berkas: true, fotoUtama: true },
      });
      if (!f) return null;
      await tx.fotoLapangan.delete({ where: { id: f.id } });
      if (f.fotoUtama) {
        const pengganti = await tx.fotoLapangan.findFirst({
          where: { lapanganId }, orderBy: [{ urutan: 'asc' }, { id: 'asc' }], select: { id: true },
        });
        if (pengganti) await tx.fotoLapangan.update({ where: { id: pengganti.id }, data: { fotoUtama: true } });
      }
      return f.berkas;
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2025') {
      return gagal('TIDAK_DITEMUKAN', 'Foto tidak ditemukan.');
    }
    throw e; // galat lain bukan "tidak ditemukan"; biarkan menjadi 500 di handler
  }
  if (kunciHapus === null) return gagal('TIDAK_DITEMUKAN', 'Foto tidak ditemukan.');

  // Berkas storage dihapus setelah DB pasti tercatat; kegagalan hanya dicatat di log.
  try {
    await buatStoragePublik().hapus(kunciHapus);
  } catch (e) {
    if (!(e instanceof StorageBelumDikonfigurasi)) console.error('[foto] gagal menghapus berkas storage', kunciHapus, e);
  }
  return { ok: true, data: undefined };
}

/** Ganti foto utama: kosongkan penanda lama, lalu tandai target (aman untuk indeks unik parsial). */
export async function jadikanUtama(lapanganId: number, fotoId: number): Promise<HasilFoto> {
  if (DEMO) return modeDemo();
  if (!idValid(lapanganId) || !idValid(fotoId)) return gagal('TIDAK_DITEMUKAN', 'Foto tidak ditemukan.');

  try {
    const target = await db.$transaction(async (tx) => {
      const f = await tx.fotoLapangan.findFirst({ where: { id: fotoId, lapanganId }, select: { id: true } });
      if (!f) return null;
      await tx.fotoLapangan.updateMany({ where: { lapanganId, fotoUtama: true }, data: { fotoUtama: false } });
      await tx.fotoLapangan.update({ where: { id: f.id }, data: { fotoUtama: true } });
      return f.id;
    });
    if (target === null) return gagal('TIDAK_DITEMUKAN', 'Foto tidak ditemukan.');
    return { ok: true, data: undefined };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2025') {
      return gagal('TIDAK_DITEMUKAN', 'Foto tidak ditemukan.');
    }
    throw e;
  }
}
