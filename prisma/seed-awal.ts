// Seed awal untuk FieldGo di Supabase: lapangan (dummy) + akun admin + akun demo penyewa.
// Idempoten: lapangan dilewati bila sudah ada; akun di-upsert. Jalankan: npm run db:seed-awal
// Pesanan dummy TIDAK dibuat (lihat prisma/seed.ts bila diperlukan untuk demo).
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../lib/auth/crypto.ts';

const db = new PrismaClient();

const LAPANGAN = [
  { nama: 'Futsal Arena A', olahraga: 'Futsal', harga: 90000, deskripsi: 'Indoor · lantai vinyl', lat: -6.90344, lng: 107.6498 },
  { nama: 'Badminton Court 1', olahraga: 'Badminton', harga: 60000, deskripsi: 'Indoor · 4 pemain', lat: -6.90351, lng: 107.64992 },
  { nama: 'Basket Outdoor', olahraga: 'Basket', harga: 75000, deskripsi: 'Outdoor · full court', lat: -6.9041, lng: 107.6503 },
  { nama: 'Tenis Lapangan 1', olahraga: 'Tenis', harga: 85000, deskripsi: 'Outdoor · hard court', lat: -6.90432, lng: 107.65055 },
  { nama: 'Mini Soccer', olahraga: 'Mini soccer', harga: 250000, deskripsi: 'Outdoor · rumput sintetis', lat: -6.9029, lng: 107.6512 },
  { nama: 'Badminton Court 2', olahraga: 'Badminton', harga: 60000, deskripsi: 'Indoor · 4 pemain', lat: -6.90281, lng: 107.65131 },
];

async function seedLapangan() {
  if ((await db.lapangan.count()) > 0) return console.log('Seed lapangan dilewati: sudah ada lapangan.');
  for (const l of LAPANGAN) {
    const jenis = await db.jenisOlahraga.upsert({ where: { nama: l.olahraga }, update: {}, create: { nama: l.olahraga } });
    await db.lapangan.create({
      data: {
        nama: l.nama, deskripsi: l.deskripsi, alamat: 'Jl. Sudirman No. 24', jenisOlahragaId: jenis.id,
        latitude: l.lat, longitude: l.lng,
        jamOperasional: { create: [1, 2, 3, 4, 5, 6, 7].map((hari) => ({ hari, jamBuka: 6, jamTutup: 24 })) },
        tarif: { create: [
          { tipeHari: 'weekday', jamMulai: 6, jamSelesai: 24, hargaPerJam: l.harga },
          { tipeHari: 'weekend', jamMulai: 6, jamSelesai: 24, hargaPerJam: Math.round((l.harga * 1.2) / 5000) * 5000 },
        ] },
      },
    });
  }
  console.log(`Seed selesai: ${LAPANGAN.length} lapangan.`);
}

// Akun admin pengembangan (FR-ADM-01). Sandi dummy, ganti untuk produksi.
const ADMIN = { nama: 'Admin FieldGo', email: 'admin@contoh.id', sandi: 'Admin123!' };

async function seedAdmin() {
  const data = {
    nama: ADMIN.nama, nomorKontak: '081200000000', peran: 'admin' as const,
    kataSandi: await hashPassword(ADMIN.sandi),
    emailTerverifikasiPada: new Date(),
  };
  // find-then-update/create: DB memakai indeks unik lower(email), upsert Prisma tidak dapat dipakai.
  const ada = await db.pengguna.findFirst({ where: { email: { equals: ADMIN.email, mode: 'insensitive' } }, select: { id: true } });
  const ada2 = ada
    ? await db.pengguna.update({ where: { id: ada.id }, data })
    : await db.pengguna.create({ data: { ...data, email: ADMIN.email } });
  console.log(`Seed admin: ${ada2.email} (peran ${ada2.peran}).`);
}

// Akun demo penyewa: email terverifikasi dan aktif, sehingga bisa langsung dipakai untuk review.
const DEMO = { nama: 'Rani Putri', email: 'penyewa@contoh.id', sandi: 'Penyewa123!' } as const;

async function seedDemo() {
  const sekarang = new Date();
  const data = {
    nama: DEMO.nama, nomorKontak: '081200000000', peran: 'penyewa' as const,
    kataSandi: await hashPassword(DEMO.sandi),
    emailTerverifikasiPada: sekarang,
    dinonaktifkanPada: null,
  };
  // Idempoten: akun yang sudah ada ikut diperbaiki agar kredensial demo selalu valid.
  // find-then-update/create: DB memakai indeks unik lower(email), upsert Prisma tidak dapat dipakai.
  const ada = await db.pengguna.findFirst({ where: { email: { equals: DEMO.email, mode: 'insensitive' } }, select: { id: true } });
  const akun = ada
    ? await db.pengguna.update({ where: { id: ada.id }, data })
    : await db.pengguna.create({ data: { ...data, email: DEMO.email } });
  console.log(`Seed akun demo: ${akun.email} (penyewa, terverifikasi).`);
}

async function main() {
  await seedLapangan();
  await seedAdmin();
  await seedDemo();
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => db.$disconnect());
