'use client';

/**
 * Editor potong foto 16:9: bingkai tetap, admin menggeser (pan) dan zoom foto di belakangnya.
 * Tanpa dependency baru — pointer events + canvas; matematika ada di lib/foto-rasio.ts.
 */
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import {
  LEBAR_FOTO, MIN_LEBAR, MIN_TINGGI, TINGGI_FOTO, ZOOM_MAKS, ZOOM_MIN,
  batasiGeser, batasiTransform, geserSetelahZoom, sumberCrop, transformAwal, ukuranTampil,
  type TransformFoto,
} from '@/lib/foto-rasio';

export type GambarPotong = { sumber: CanvasImageSource; lebar: number; tinggi: number };

const LANGKAH_GESER = 10; // px per tekan arrow
const LANGKAH_ZOOM = 0.25;

export function EditorPotongFoto({ gambar, onBatal, onSelesai }: {
  gambar: GambarPotong;
  onBatal: () => void;
  onSelesai: (hasil: Blob) => void;
}) {
  const bingkai = useRef<HTMLDivElement>(null);
  const kanvas = useRef<HTMLCanvasElement>(null);
  const geser = useRef<{ id: number; x: number; y: number; t: TransformFoto } | null>(null);
  const pertama = useRef(true);

  const [ukuran, setUkuran] = useState({ w: 0, h: 0 });
  const [t, setT] = useState<TransformFoto>({ skala: 1, geserX: 0, geserY: 0 });
  const [galat, setGalat] = useState<string | null>(null);
  const [sibuk, setSibuk] = useState(false);

  // Ukuran bingkai mengikuti lebar modal (ResizeObserver → responsif saat layar berputar).
  useEffect(() => {
    const el = bingkai.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      setUkuran({ w: Math.round(r.width), h: Math.round(r.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Pertama kali terukur: pusatkan; setelahnya (ukuran berubah): pertahankan posisi, cukup di-clamp.
  useEffect(() => {
    if (ukuran.w <= 0 || ukuran.h <= 0) return;
    if (pertama.current) {
      setT(transformAwal(gambar.lebar, gambar.tinggi, ukuran.w, ukuran.h));
      pertama.current = false;
    } else {
      setT((lama) => batasiTransform(lama, gambar.lebar, gambar.tinggi, ukuran.w, ukuran.h));
    }
  }, [ukuran.w, ukuran.h, gambar.lebar, gambar.tinggi]);

  // Gambar ulang kanvas setiap transform/ukuran berubah (dpr tinggi agar tidak buram).
  useEffect(() => {
    const c = kanvas.current;
    if (!c || ukuran.w <= 0 || ukuran.h <= 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = Math.round(ukuran.w * dpr);
    c.height = Math.round(ukuran.h * dpr);
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, ukuran.w, ukuran.h);
    const { lebar, tinggi } = ukuranTampil(gambar.lebar, gambar.tinggi, ukuran.w, ukuran.h, t.skala);
    ctx.drawImage(gambar.sumber, t.geserX, t.geserY, lebar, tinggi);
  }, [ukuran, t, gambar]);

  const ubahZoom = useCallback((skalaBaru: number) => {
    if (ukuran.w <= 0 || ukuran.h <= 0) return;
    const terbatas = Math.min(ZOOM_MAKS, Math.max(ZOOM_MIN, skalaBaru));
    setT((lama) => geserSetelahZoom(lama, gambar.lebar, gambar.tinggi, ukuran.w, ukuran.h, terbatas));
  }, [ukuran.w, ukuran.h, gambar.lebar, gambar.tinggi]);

  const geserDari = useCallback((deltaX: number, deltaY: number) => {
    if (ukuran.w <= 0 || ukuran.h <= 0) return;
    setT((lama) => {
      const { lebar, tinggi } = ukuranTampil(gambar.lebar, gambar.tinggi, ukuran.w, ukuran.h, lama.skala);
      const g = batasiGeser(lama.geserX + deltaX, lama.geserY + deltaY, lebar, tinggi, ukuran.w, ukuran.h);
      return { skala: lama.skala, ...g };
    });
  }, [ukuran.w, ukuran.h, gambar.lebar, gambar.tinggi]);

  const aturUlang = useCallback(() => {
    if (ukuran.w <= 0 || ukuran.h <= 0) return;
    setT(transformAwal(gambar.lebar, gambar.tinggi, ukuran.w, ukuran.h));
  }, [ukuran.w, ukuran.h, gambar.lebar, gambar.tinggi]);

  function turun(e: PointerEvent<HTMLDivElement>) {
    if (sibuk || ukuran.w <= 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    geser.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t };
  }

  function gerak(e: PointerEvent<HTMLDivElement>) {
    const g = geser.current;
    if (!g || g.id !== e.pointerId || ukuran.w <= 0 || ukuran.h <= 0) return;
    const { lebar, tinggi } = ukuranTampil(gambar.lebar, gambar.tinggi, ukuran.w, ukuran.h, g.t.skala);
    const baru = batasiGeser(
      g.t.geserX + (e.clientX - g.x),
      g.t.geserY + (e.clientY - g.y),
      lebar, tinggi, ukuran.w, ukuran.h,
    );
    setT({ skala: g.t.skala, ...baru });
  }

  function naik(e: PointerEvent<HTMLDivElement>) {
    if (geser.current?.id === e.pointerId) geser.current = null;
  }

  function tombol(e: KeyboardEvent<HTMLDivElement>) {
    const lompat = e.shiftKey ? LANGKAH_GESER * 3 : LANGKAH_GESER;
    const aksi: Record<string, () => void> = {
      ArrowLeft: () => geserDari(-lompat, 0),
      ArrowRight: () => geserDari(lompat, 0),
      ArrowUp: () => geserDari(0, -lompat),
      ArrowDown: () => geserDari(0, lompat),
      '+': () => ubahZoom(t.skala + LANGKAH_ZOOM),
      '=': () => ubahZoom(t.skala + LANGKAH_ZOOM),
      '-': () => ubahZoom(t.skala - LANGKAH_ZOOM),
      '0': aturUlang,
    };
    const kerjakan = aksi[e.key];
    if (kerjakan) {
      e.preventDefault();
      kerjakan();
    }
  }

  /** Render pilihan admin ke canvas 1600×900 lalu kirim sebagai JPEG. */
  function pakaiHasil() {
    if (ukuran.w <= 0 || ukuran.h <= 0 || sibuk) return;
    const { sw, sh } = sumberCrop(gambar.lebar, gambar.tinggi, ukuran.w, ukuran.h, t);
    if (sw < MIN_LEBAR || sh < MIN_TINGGI) {
      setGalat('Foto terlalu kecil. Minimal area 16:9 yang dihasilkan 800×450 piksel.');
      return;
    }
    setSibuk(true);
    setGalat(null);
    try {
      const { sx, sy } = sumberCrop(gambar.lebar, gambar.tinggi, ukuran.w, ukuran.h, t);
      const c = document.createElement('canvas');
      c.width = LEBAR_FOTO;
      c.height = TINGGI_FOTO;
      const ctx = c.getContext('2d');
      if (!ctx) throw new Error('canvas 2d tidak tersedia');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(gambar.sumber, sx, sy, sw, sh, 0, 0, LEBAR_FOTO, TINGGI_FOTO);
      c.toBlob((blob) => {
        setSibuk(false);
        if (blob) onSelesai(blob);
        else setGalat('Foto tidak dapat diproses. Coba berkas lain.');
      }, 'image/jpeg', 0.9);
    } catch {
      setSibuk(false);
      setGalat('Foto tidak dapat diproses. Coba berkas lain.');
    }
  }

  return (
    <div>
      {/* Bingkai 16:9 tetap: foto digeser di belakangnya */}
      <div ref={bingkai} tabIndex={0} role="application" aria-label={`Editor potong foto 16:9. Geser dengan tarik, panah, atau tombol zoom ${ZOOM_MIN}–${ZOOM_MAKS}.`}
        onKeyDown={tombol} onPointerDown={turun} onPointerMove={gerak} onPointerUp={naik} onPointerCancel={naik}
        className="relative aspect-video w-full cursor-grab touch-none select-none overflow-hidden rounded-[20px] bg-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-brand active:cursor-grabbing">
        <canvas ref={kanvas} className="absolute inset-0 h-full w-full" />
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          <div className="absolute inset-0 border-2 border-white/80" />
          <div className="absolute inset-y-0 left-1/3 w-px bg-white/40" />
          <div className="absolute inset-y-0 left-2/3 w-px bg-white/40" />
          <div className="absolute inset-x-0 top-1/3 h-px bg-white/40" />
          <div className="absolute inset-x-0 top-2/3 h-px bg-white/40" />
          <span className="absolute bottom-2 left-2 rounded-full bg-ink/70 px-3 py-1 text-[11px] font-bold text-white">Area yang diunggah (16:9)</span>
        </div>
      </div>

      {/* Kontrol zoom + geser */}
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-3">
        <label className="flex min-w-[200px] flex-1 cursor-pointer items-center gap-3 text-[12px] font-bold uppercase tracking-wider text-muted">
          Zoom
          <input type="range" min={ZOOM_MIN} max={ZOOM_MAKS} step={0.05} value={t.skala} disabled={sibuk}
            onChange={(e) => ubahZoom(Number(e.target.value))} className="w-full accent-[#0E8A4A]" />
        </label>
        <span className="text-[13px] font-bold tabular-nums text-ink">{t.skala.toFixed(2)}×</span>
        <div className="flex gap-2">
          <button type="button" onClick={() => ubahZoom(t.skala - LANGKAH_ZOOM)} disabled={sibuk || t.skala <= ZOOM_MIN}
            aria-label="Perkecil" className="size-9 cursor-pointer rounded-full border-[1.5px] border-line bg-white text-[16px] font-bold text-ink transition-colors hover:border-ink disabled:cursor-not-allowed disabled:opacity-40">−</button>
          <button type="button" onClick={() => ubahZoom(t.skala + LANGKAH_ZOOM)} disabled={sibuk || t.skala >= ZOOM_MAKS}
            aria-label="Perbesar" className="size-9 cursor-pointer rounded-full border-[1.5px] border-line bg-white text-[16px] font-bold text-ink transition-colors hover:border-ink disabled:cursor-not-allowed disabled:opacity-40">+</button>
          <button type="button" onClick={aturUlang} disabled={sibuk}
            className="h-9 cursor-pointer rounded-full border-[1.5px] border-line bg-white px-4 text-[13px] font-bold text-muted transition-colors hover:border-ink hover:text-ink disabled:cursor-not-allowed disabled:opacity-40">
            Reset
          </button>
        </div>
      </div>
      <p className="m-0 mt-2 text-[12px] leading-relaxed text-muted">Tarik foto untuk menggeser, atau fokuskan bingkai lalu pakai tombol panah. Tekan 0 untuk mengatur ulang.</p>

      {galat && <p role="alert" className="m-0 mt-3 text-[13px] font-semibold text-[#B42328]">{galat}</p>}

      <div className="mt-4 flex flex-wrap justify-end gap-3">
        <button type="button" onClick={onBatal} disabled={sibuk}
          className="h-11 cursor-pointer rounded-full border-[1.5px] border-line bg-white px-5 text-[14px] font-bold text-muted transition-colors hover:border-ink hover:text-ink disabled:cursor-not-allowed disabled:opacity-45">
          Batal
        </button>
        <button type="button" onClick={pakaiHasil} disabled={sibuk}
          className="h-11 cursor-pointer rounded-full bg-brand px-5 text-[14px] font-bold text-white transition-colors hover:bg-brand-2 hover:shadow-md disabled:cursor-not-allowed disabled:opacity-45">
          {sibuk ? 'Memproses…' : 'Gunakan hasil crop'}
        </button>
      </div>
    </div>
  );
}
