// Seed akun demo untuk review/demo: penyewa@contoh.id / Penyewa123! (kredensial di README).
// Idempoten: aman dijalankan berulang — akun yang sudah ada diperbaiki (verifikasi diisi,
// nonaktif dibersihkan, sandi di-reset ke nilai terdokumentasi). Jalankan: npm run db:seed-demo
// CATATAN: kredensial demo/pengembangan, bukan untuk produksi nyata.
// Pencarian akun manual (findFirst + update/create) karena DB memakai indeks unik lower(email),
// sehingga upsert Prisma pada kolom email tidak dapat dipakai.
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../lib/auth/crypto.ts';

const db = new PrismaClient();

const DEMO = { nama: 'Rani Putri', email: 'penyewa@contoh.id', sandi: 'Penyewa123!', peran: 'penyewa' } as const;

async function main() {
  const sekarang = new Date();
  const data = {
    nama: DEMO.nama, nomorKontak: '081200000000', peran: DEMO.peran,
    kataSandi: await hashPassword(DEMO.sandi), // reset agar selalu cocok dengan kredensial terdokumentasi
    emailTerverifikasiPada: sekarang,
    dinonaktifkanPada: null,
  };
  const ada = await db.pengguna.findFirst({ where: { email: { equals: DEMO.email, mode: 'insensitive' } }, select: { id: true } });
  const akun = ada
    ? await db.pengguna.update({ where: { id: ada.id }, data, select: { id: true, email: true, emailTerverifikasiPada: true, dinonaktifkanPada: true } })
    : await db.pengguna.create({ data: { ...data, email: DEMO.email }, select: { id: true, email: true, emailTerverifikasiPada: true, dinonaktifkanPada: true } });
  console.log(`Seed akun demo: ${akun.email} (terverifikasi: ${akun.emailTerverifikasiPada !== null}, nonaktif: ${akun.dinonaktifkanPada !== null}).`);
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(async () => { await db.$disconnect(); });
