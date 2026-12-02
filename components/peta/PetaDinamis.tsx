'use client';

import dynamic from 'next/dynamic';

const memuat = () => (
  <div className="flex h-[280px] w-full items-center justify-center rounded-[20px] border-[1.5px] border-line bg-mist text-sm font-semibold text-muted">
    Memuat peta…
  </div>
);

// MapLibre butuh `window`, jadi peta wajib dimuat client-only (ssr: false).
const PetaStatisDinamis = dynamic(() => import('./Peta').then((m) => m.PetaStatis), { ssr: false, loading: memuat });
const PetaPilihDinamis = dynamic(() => import('./Peta').then((m) => m.PetaPilih), { ssr: false, loading: memuat });

/** Peta lokasi untuk detail lapangan: fallback teks bila koordinat belum diisi. */
export function PetaLokasi({ latitude, longitude, nama }: {
  latitude: number | null; longitude: number | null; nama: string;
}) {
  if (latitude === null || longitude === null) {
    return (
      <div className="flex h-[280px] w-full items-center justify-center rounded-[20px] border-[1.5px] border-dashed border-line bg-white px-6 text-center text-sm font-semibold text-muted">
        Titik koordinat belum diisi — peta belum dapat ditampilkan.
      </div>
    );
  }
  return (
    <div className="overflow-hidden rounded-[20px] border-[1.5px] border-line">
      <PetaStatisDinamis latitude={latitude} longitude={longitude} nama={nama} />
    </div>
  );
}

/** Peta pemilih lokasi untuk form admin (klik peta → isi koordinat). */
export function PetaPilihLokasi({ latitude, longitude, onChange }: {
  latitude: number | null; longitude: number | null; onChange: (lat: number, lng: number) => void;
}) {
  return (
    <div className="overflow-hidden rounded-[20px] border-[1.5px] border-line">
      <PetaPilihDinamis latitude={latitude} longitude={longitude} onChange={onChange} />
    </div>
  );
}
