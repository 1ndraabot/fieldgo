import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PesananDetailView } from '@/components/riwayat/PesananDetailView';
import { wajibPenyewa } from '@/lib/auth/session';
import { getDetailPesanan } from '@/lib/riwayat/data';
import { bisaAjukanJadwalUlang, bisaAjukanRefund } from '@/lib/riwayat/rules';

export const metadata: Metadata = { title: 'FieldGo — Detail pesanan' };
export const dynamic = 'force-dynamic';

const KODE = /^[A-Za-z0-9-]{4,40}$/;

export default async function DetailPesanan({ params }: { params: Promise<{ kode: string }> }) {
  const pengguna = await wajibPenyewa('/riwayat'); // halaman khusus penyewa (FR-PUB-05)
  const { kode } = await params;
  if (!KODE.test(kode)) notFound();
  const now = new Date();
  const data = await getDetailPesanan(kode, pengguna.id, now); // milik orang lain = tidak ada (PRD 17.4)
  if (!data) notFound();

  // Refund maksimal H-7; bila sudah lewat, reschedule maksimal H-1 (kebijakan tetap).
  const bisaRefund = bisaAjukanRefund(data.status, data.tanggal, now);
  const bisaJadwalUlang = bisaAjukanJadwalUlang(data.status, data.tanggal, now);

  return (
    <PesananDetailView
      pengguna={{ nama: pengguna.nama }}
      data={data}
      bisaRefund={bisaRefund}
      bisaJadwalUlang={bisaJadwalUlang}
      sudahJadwalUlang={data.jadwalUlang !== null}
    />
  );
}
