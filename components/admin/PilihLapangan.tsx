'use client';

import { useRouter } from 'next/navigation';

/** Pemilih lapangan dropdown: navigasi ke `${basis}?lapangan=id` saat berubah (FR-ADM-03/04). */
export function PilihLapangan({ daftar, aktifId, basis }: { daftar: { id: number; nama: string }[]; aktifId: number; basis: string }) {
  const router = useRouter();
  return (
    <label className="flex w-full max-w-[360px] flex-col gap-1">
      <span className="text-[12px] font-bold uppercase tracking-wider text-muted">Lapangan</span>
      <select
        aria-label="Pilih lapangan"
        value={aktifId}
        onChange={(e) => router.push(`${basis}?lapangan=${e.target.value}`)}
        className="h-11 w-full cursor-pointer rounded-full border-[1.5px] border-line bg-white px-4 text-[14px] font-bold text-ink focus:border-brand focus:outline-none">
        {daftar.length === 0 && <option value={aktifId}>Belum ada lapangan</option>}
        {daftar.map((l) => <option key={l.id} value={l.id}>{l.nama}</option>)}
      </select>
    </label>
  );
}
