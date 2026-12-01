import type { Metadata } from 'next';
import { RekapView } from '@/components/admin/RekapView';
import { getRekapBulanan, bulanSah, bulanKiniWib, OPSI_BARIS, type OpsiBaris } from '@/lib/admin/rekap/data';
import { wajibAdmin } from '@/lib/auth/session';

export const metadata: Metadata = { title: 'FieldGo — Admin · Rekap' };
export const dynamic = 'force-dynamic'; // rekap dihitung ulang tiap kali dibuka (FR-ADM-09)

// Rekap penyewaan per bulan: ?bulan=YYYY-MM (default bulan berjalan WIB), ?baris=10|50|100.
export default async function AdminRekap({ searchParams }: {
  searchParams: Promise<{ bulan?: string | string[]; baris?: string | string[] }>;
}) {
  await wajibAdmin('/admin/rekap');
  const sp = await searchParams;

  const rawBulan = typeof sp.bulan === 'string' ? sp.bulan : '';
  const kini = bulanKiniWib(new Date());
  const bulan = bulanSah(rawBulan) ? (rawBulan > kini ? kini : rawBulan) : kini;

  const rawBaris = Number.parseInt(typeof sp.baris === 'string' ? sp.baris : '', 10);
  const perHalaman: OpsiBaris = (OPSI_BARIS as readonly number[]).includes(rawBaris) ? (rawBaris as OpsiBaris) : 10;

  const data = await getRekapBulanan({ bulan });
  return <RekapView key={`${bulan}-${perHalaman}`} data={data} bulan={bulan} bulanKini={kini} perHalaman={perHalaman} />;
}
