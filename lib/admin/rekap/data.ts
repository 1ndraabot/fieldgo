import { db } from '../../db.ts';
import { DEMO } from '../../demo.ts';
import { labelPeriode, wibSekarang } from '../../format.ts';

/** Pilihan jumlah baris per halaman tabel rekap. */
export const OPSI_BARIS = [10, 50, 100] as const;
export type OpsiBaris = (typeof OPSI_BARIS)[number];

/** `YYYY-MM` sah (tahun 1900–2099). */
export const bulanSah = (b: string): boolean => /^(19|20)\d{2}-(0[1-9]|1[0-2])$/.test(b);

export type BarisTransaksiRekap = {
  no: number; // nomor urut sepanjang bulan (kontinu antarhalaman)
  timestamp: Date; // waktu pesanan dibuat (dibuat_pada)
  lapanganNama: string;
  jumlahJam: number;
  hargaSatuan: number; // totalHarga / jumlahJam (harga memang rata per jam)
  hargaTotal: number;
};

export type Terlaris = { lapangan: string; pendapatan: number };

export type RekapBulanan = {
  periodeLabel: string;
  transaksi: BarisTransaksiRekap[]; // seluruh transaksi bulan terpilih (untuk tabel + CSV)
  totalUang: number; // penjumlahan seluruh harga total
  terlaris: Terlaris | null;
};

/** Bulan berjalan WIB, mis. '2026-11'. */
export const bulanKiniWib = (now: Date): string => wibSekarang(now).tanggal.slice(0, 7);

/** Akhir bulan untuk 'YYYY-MM' apa pun. */
const akhirBulan = (bulan: string): string => {
  const d = new Date(bulan + '-01T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(0);
  return d.toISOString().slice(0, 10);
};

// Pesanan yang dihitung rekap: terkonfirmasi dan selesai (dibatalkan/ditolak tidak dihitung).
const STATUS_HITUNG = ['terkonfirmasi', 'selesai'] as const;

/** Harga per jam referensi demo (konsisten dengan LAPANGAN di lib/demo.ts). */
const DEMO_HARGA: Record<string, number> = {
  'Futsal Arena A': 90000,
  'Badminton Court 1': 60000,
  'Badminton Court 2': 60000,
  'Basket Outdoor': 75000,
  'Tenis Lapangan 1': 85000,
  'Mini Soccer': 250000,
};

/** Data contoh deterministik per bulan (LCG berbenih dari 'YYYYMM') untuk mode tanpa DATABASE_URL. */
function demoTransaksi(bulan: string): BarisTransaksiRekap[] {
  const nama = Object.keys(DEMO_HARGA);
  const akhirHari = Number(akhirBulan(bulan).slice(8));
  let benih = Number(bulan.replace('-', '')) || 1;
  const acak = () => {
    benih = (benih * 1103515245 + 12345) % 2147483648;
    return benih / 2147483648;
  };

  const out: Omit<BarisTransaksiRekap, 'no'>[] = [];
  for (let hari = 1; hari <= akhirHari; hari++) {
    const jumlah = 1 + Math.floor(acak() * 4); // 1–4 transaksi per hari
    for (let k = 0; k < jumlah; k++) {
      const lapanganNama = nama[Math.floor(acak() * nama.length)];
      const jumlahJam = 1 + Math.floor(acak() * 3); // 1–3 jam
      const hargaSatuan = DEMO_HARGA[lapanganNama];
      const hh = String(6 + Math.floor(acak() * 16)).padStart(2, '0'); // jam main 06–21 WIB
      const mm = String(Math.floor(acak() * 60)).padStart(2, '0');
      out.push({
        timestamp: new Date(`${bulan}-${String(hari).padStart(2, '0')}T${hh}:${mm}:00+07:00`),
        lapanganNama,
        jumlahJam,
        hargaSatuan,
        hargaTotal: hargaSatuan * jumlahJam,
      });
    }
  }
  out.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  return out.map((t, i) => ({ ...t, no: i + 1 }));
}

/** Rekap penyewaan satu bulan (FR-ADM-09): daftar transaksi, total uang, dan lapangan terlaris. */
export async function getRekapBulanan(
  i: { bulan?: string },
  now = new Date(),
): Promise<RekapBulanan> {
  const kini = bulanKiniWib(now);
  const diminta = i.bulan && bulanSah(i.bulan) ? i.bulan : kini;
  const bulan = diminta > kini ? kini : diminta; // bulan masa depan dipatahkan ke bulan berjalan
  const awal = `${bulan}-01`;
  const akhir = akhirBulan(bulan);
  const periodeLabel = labelPeriode(awal, akhir);

  let mentah: Omit<BarisTransaksiRekap, 'no'>[];
  if (DEMO) {
    mentah = demoTransaksi(bulan);
  } else {
    const rows = await db.pesanan.findMany({
      where: {
        tanggalMain: { gte: new Date(awal + 'T00:00:00Z'), lte: new Date(akhir + 'T00:00:00Z') },
        status: { in: [...STATUS_HITUNG] },
      },
      orderBy: [{ dibuatPada: 'asc' }, { id: 'asc' }],
      select: { dibuatPada: true, jumlahJam: true, totalHarga: true, lapangan: { select: { nama: true } } },
    });
    mentah = rows.map((r) => ({
      timestamp: r.dibuatPada,
      lapanganNama: r.lapangan.nama,
      jumlahJam: r.jumlahJam,
      hargaSatuan: r.jumlahJam > 0 ? Math.round(r.totalHarga / r.jumlahJam) : r.totalHarga,
      hargaTotal: r.totalHarga,
    }));
    mentah.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  }

  const transaksi = mentah.map((t, idx) => ({ ...t, no: idx + 1 }));
  const totalUang = transaksi.reduce((a, t) => a + t.hargaTotal, 0);

  // Lapangan dengan pendapatan tertinggi bulan ini (untuk catatan bawah tabel).
  const perLapangan = new Map<string, number>();
  for (const t of transaksi) perLapangan.set(t.lapanganNama, (perLapangan.get(t.lapanganNama) ?? 0) + t.hargaTotal);
  const terlaris = [...perLapangan.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([lapangan, pendapatan]) => ({ lapangan, pendapatan }))[0] ?? null;

  return { periodeLabel, transaksi, totalUang, terlaris };
}
