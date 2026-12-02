import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { JadwalUlangForm } from '@/components/riwayat/JadwalUlangForm';
import { wajibPenyewa } from '@/lib/auth/session';
import { formatJam, labelPanjang, MAKS_HARI_MUKA, tambahHari, wibSekarang } from '@/lib/format';
import { getDetailPesanan } from '@/lib/riwayat/data';
import { bisaAjukanJadwalUlang } from '@/lib/riwayat/rules';

export const metadata: Metadata = { title: 'FieldGo — Ajukan reschedule' };
export const dynamic = 'force-dynamic';

const KODE = /^[A-Za-z0-9-]{4,40}$/;

export default async function HalamanJadwalUlang({ params }: { params: Promise<{ kode: string }> }) {
  const pengguna = await wajibPenyewa('/riwayat');
  const { kode } = await params;
  if (!KODE.test(kode)) notFound();
  const now = new Date();
  const data = await getDetailPesanan(kode, pengguna.id, now);
  if (!data) notFound();

  if (!bisaAjukanJadwalUlang(data.status, data.tanggal, now) || data.jadwalUlang) redirect(`/riwayat/${data.kode}`);

  const hariIni = wibSekarang(now).tanggal;

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-[1440px] flex-col bg-white">
      <header className="px-[clamp(16px,4.5vw,64px)] py-5">
        <a href={`/riwayat/${data.kode}`} className="text-[15px] font-bold text-muted no-underline">← Kembali ke detail pesanan</a>
      </header>
      <main className="flex flex-1 items-start justify-center px-[clamp(16px,4.5vw,64px)] pb-20 pt-6">
        <div className="w-full max-w-[720px] rounded-[32px] border-[1.5px] border-line bg-white p-7 shadow-[0_24px_48px_rgba(8,44,28,.08)] sm:p-9">
          <h1 className="font-display text-[clamp(28px,3.4vw,40px)] font-bold leading-[1.12] tracking-[-0.03em]">
            Ajukan <span className="text-brand-2">reschedule</span>
          </h1>
          <p className="mt-3 text-[15px] leading-relaxed text-muted">
            Pindahkan jadwal ke tanggal dan jam lain pada lapangan yang sama, paling lambat H-1.
            Total pembayaran tidak berubah dan reschedule hanya dapat dilakukan sekali.
          </p>
          <div className="mt-7">
            <JadwalUlangForm
              kode={data.kode}
              lapanganId={data.lapanganId}
              lapanganNama={data.lapanganNama}
              jadwalLama={`${labelPanjang(data.tanggal)} · ${formatJam(data.jamMulai)}–${formatJam(data.jamSelesai)}`}
              total={data.totalHarga}
              jumlahJam={data.jumlahJam}
              besok={tambahHari(hariIni, 1)}
              maksTanggal={tambahHari(hariIni, MAKS_HARI_MUKA)}
            />
          </div>
        </div>
      </main>
    </div>
  );
}
