'use client';

/**
 * Panel foto lapangan di modal admin: pilih berkas → editor crop 16:9 (bila perlu) →
 * preview → unggah; kelola foto tersimpan (jadikan utama / hapus).
 * Server tetap memvalidasi ulang setiap berkas; validasi di sini hanya untuk umpan balik cepat.
 */
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import type { FotoAdmin } from '@/lib/admin/lapangan/data';
import { LEBAR_FOTO, MAKS_PIKSEL_SUMBER, MIN_LEBAR, MIN_TINGGI, TINGGI_FOTO, hitungPotong16x9, rasio16x9Valid, ukuranMuat } from '@/lib/foto-rasio';
import { kirimApi, kirimBerkas } from './api';
import { EditorPotongFoto, type GambarPotong } from './EditorPotongFoto';

type SumberGambar = GambarPotong & { buang: () => void };
type Pilihan = { blob: Blob; url: string };

const TIPE_DIIZINKAN = ['image/jpeg', 'image/png', 'image/webp'];
const MAKS_UMBAIT = 5 * 1024 * 1024;

/** Kecilkan sumber ke ukuran aman lewat canvas; mengembalikan canvas sebagai sumber baru. */
async function kecilkan(gambar: CanvasImageSource, lebar: number, tinggi: number): Promise<SumberGambar> {
  const target = ukuranMuat(lebar, tinggi);
  const kanvas = document.createElement('canvas');
  kanvas.width = target.lebar;
  kanvas.height = target.tinggi;
  const ctx = kanvas.getContext('2d');
  if (!ctx) throw new Error('canvas 2d tidak tersedia');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(gambar, 0, 0, lebar, tinggi, 0, 0, target.lebar, target.tinggi);
  return { sumber: kanvas, lebar: target.lebar, tinggi: target.tinggi, buang: () => { kanvas.width = 0; kanvas.height = 0; } };
}

/**
 * Muat berkas jadi sumber gambar.
 * Foto >20 MP dikecilkan lebih dulu agar editor tidak memegang bitmap raksasa.
 * `createImageBitmap` memakai `from-image` sehingga orientasi EXIF sudah diterapkan
 * sebelum penghitungan ukuran; fallback <img> hanya untuk peramban yang tidak mendukungnya.
 */
async function muatGambar(file: File): Promise<SumberGambar> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    if (bmp.width * bmp.height > MAKS_PIKSEL_SUMBER) {
      const kecil = await kecilkan(bmp, bmp.width, bmp.height);
      bmp.close();
      return kecil;
    }
    return { sumber: bmp, lebar: bmp.width, tinggi: bmp.height, buang: () => bmp.close() };
  } catch {
    // createImageBitmap tidak tersedia/gagal: fallback <img> + canvas.
  }

  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }

  const target = ukuranMuat(img.naturalWidth, img.naturalHeight);
  if (!target.diskalakan) {
    return { sumber: img, lebar: img.naturalWidth, tinggi: img.naturalHeight, buang: () => URL.revokeObjectURL(url) };
  }

  const kanvas = document.createElement('canvas');
  kanvas.width = target.lebar;
  kanvas.height = target.tinggi;
  const ctx = kanvas.getContext('2d');
  if (!ctx) {
    URL.revokeObjectURL(url);
    throw new Error('canvas 2d tidak tersedia');
  }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, target.lebar, target.tinggi);
  URL.revokeObjectURL(url);
  return { sumber: kanvas, lebar: target.lebar, tinggi: target.tinggi, buang: () => { kanvas.width = 0; kanvas.height = 0; } };
}

/** Gambar area potong ke canvas 1600×900, hasil JPEG. */
function potongKeBlob(g: GambarPotong, area: { sx: number; sy: number; cw: number; ch: number }): Promise<Blob | null> {
  const c = document.createElement('canvas');
  c.width = LEBAR_FOTO;
  c.height = TINGGI_FOTO;
  const ctx = c.getContext('2d');
  if (!ctx) return Promise.resolve(null);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(g.sumber, area.sx, area.sy, area.cw, area.ch, 0, 0, LEBAR_FOTO, TINGGI_FOTO);
  return new Promise((resolve) => c.toBlob((b) => resolve(b), 'image/jpeg', 0.9));
}

export function PanelFotoLapangan({ lapanganId, foto, onBerubah }: {
  lapanganId: number;
  foto: FotoAdmin[];
  onBerubah: () => void; // sinkron ulang data dari server setelah perubahan
}) {
  const [daftar, setDaftar] = useState<FotoAdmin[]>(foto);
  const [sumber, setSumber] = useState<SumberGambar | null>(null);
  const [bukaEditor, setBukaEditor] = useState(false);
  const [pilihan, setPilihan] = useState<Pilihan | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [muat, setMuat] = useState(false);
  const [sibuk, setSibuk] = useState(false); // unggah / ubah / hapus berjalan
  const masukan = useRef<HTMLInputElement>(null);

  // Sinkron bila server mengirim data baru (router.refresh).
  useEffect(() => setDaftar(foto), [foto]);

  // Bersihkan object URL / bitmap saat unmount.
  useEffect(() => () => {
    setSumber((s) => { s?.buang(); return null; });
    setPilihan((p) => { if (p) URL.revokeObjectURL(p.url); return null; });
  }, []);

  const buangSumber = useCallback(() => {
    setSumber((s) => { s?.buang(); return null; });
    setBukaEditor(false);
  }, []);

  const buangPilihan = useCallback(() => {
    setPilihan((p) => { if (p) URL.revokeObjectURL(p.url); return null; });
  }, []);

  /** Auto-crop tengah untuk foto yang sudah 16:9 (dipakai juga sebagai hasil awal sebelum disesuaikan). */
  const potongTengah = useCallback(async (g: SumberGambar) => {
    const area = hitungPotong16x9(g.lebar, g.tinggi);
    if (area.cw < MIN_LEBAR || area.ch < MIN_TINGGI) {
      setGalat('Foto terlalu kecil. Minimal area 16:9 yang dihasilkan 800×450 piksel.');
      return;
    }
    const blob = await potongKeBlob(g, area);
    if (!blob) { setGalat('Foto tidak dapat diproses. Coba berkas lain.'); return; }
    setPilihan({ blob, url: URL.createObjectURL(blob) });
  }, []);

  async function pilih(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ''; // pilih berkas yang sama lagi tetap memicu onChange
    if (!file) return;
    setGalat(null);
    buangPilihan();
    buangSumber();

    if (!TIPE_DIIZINKAN.includes(file.type)) { setGalat('Format foto harus JPG, PNG, atau WebP.'); return; }
    if (file.size > MAKS_UMBAIT) { setGalat('Ukuran foto maksimal 5 MB.'); return; }

    setMuat(true);
    try {
      const g = await muatGambar(file);
      setSumber(g);
      if (rasio16x9Valid(g.lebar, g.tinggi)) {
        await potongTengah(g); // sudah 16:9: preview langsung, editor opsional
      } else {
        setBukaEditor(true); // bukan 16:9: editor crop otomatis terbuka
      }
    } catch {
      setGalat('Foto tidak bisa dibaca. Coba berkas lain.');
    } finally {
      setMuat(false);
    }
  }

  function batalkanPilihan() {
    buangPilihan();
    buangSumber();
    setGalat(null);
  }

  function selesaiEditor(hasil: Blob) {
    buangPilihan();
    setPilihan({ blob: hasil, url: URL.createObjectURL(hasil) });
    setBukaEditor(false);
    setGalat(null);
  }

  function batalEditor() {
    // Foto 16:9 dengan hasil auto-crop: kembali ke preview; selain itu buang seluruh pilihan.
    if (pilihan) setBukaEditor(false);
    else batalkanPilihan();
  }

  async function unggah() {
    if (!pilihan || sibuk) return;
    setSibuk(true);
    setGalat(null);
    const h = await kirimBerkas(`/api/admin/lapangan/${lapanganId}/foto`, pilihan.blob, 'foto-lapangan.jpg', 'image/jpeg');
    setSibuk(false);
    if (!h.ok) {
      setGalat(h.pesan ?? 'Foto gagal diunggah.');
      return;
    }
    const d = (h.data ?? {}) as { id?: number; fotoUtama?: boolean; url?: string | null };
    if (typeof d.id === 'number') {
      // Perbarui daftar lokal agar tidak perlu menunggu refresh.
      setDaftar((x) => [...x, { id: d.id as number, url: d.url ?? null, urutan: x.length, fotoUtama: d.fotoUtama === true }]);
    }
    buangPilihan();
    buangSumber();
    onBerubah();
  }

  async function jadikanUtama(f: FotoAdmin) {
    if (sibuk || f.fotoUtama) return;
    setSibuk(true);
    setGalat(null);
    const h = await kirimApi(`/api/admin/lapangan/${lapanganId}/foto/${f.id}`, 'PATCH', { utama: true });
    setSibuk(false);
    if (!h.ok) { setGalat(h.pesan ?? 'Foto utama gagal diubah.'); return; }
    setDaftar((d) => d.map((x) => ({ ...x, fotoUtama: x.id === f.id })));
    onBerubah();
  }

  async function hapus(f: FotoAdmin) {
    if (sibuk) return;
    setSibuk(true);
    setGalat(null);
    const h = await kirimApi(`/api/admin/lapangan/${lapanganId}/foto/${f.id}`, 'DELETE');
    setSibuk(false);
    if (!h.ok) { setGalat(h.pesan ?? 'Foto gagal dihapus.'); return; }
    setDaftar((d) => d.filter((x) => x.id !== f.id).map((x, i) => ({ ...x, fotoUtama: f.fotoUtama ? i === 0 : x.fotoUtama })));
    onBerubah();
  }

  const penuh = daftar.length >= 6;

  return (
    <div className="rounded-[20px] border-[1.5px] border-line p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-bold uppercase tracking-wider text-muted">Foto lapangan</span>
        <span className="text-[12px] font-bold tabular-nums text-muted">{daftar.length}/6 foto</span>
      </div>

      {/* Galeri foto tersimpan */}
      {daftar.length > 0 && (
        <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {daftar.map((f) => (
            <li key={f.id} className="group relative aspect-video overflow-hidden rounded-xl border-[1.5px] border-line bg-mist">
              {f.url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={f.url} alt={`Foto lapangan ${f.fotoUtama ? '(utama)' : ''}`} className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full items-center justify-center text-[12px] text-muted">Foto tidak tersedia</div>
              )}
              {f.fotoUtama && (
                <span className="absolute left-2 top-2 rounded-full bg-ink/80 px-2.5 py-1 text-[11px] font-bold text-white">Utama</span>
              )}
              <div className="absolute inset-x-0 bottom-0 flex justify-end gap-1.5 bg-gradient-to-t from-ink/70 to-transparent p-2 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                {!f.fotoUtama && (
                  <button type="button" onClick={() => jadikanUtama(f)} disabled={sibuk}
                    className="cursor-pointer rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-bold text-ink transition-colors hover:bg-white disabled:opacity-45">
                    Jadikan utama
                  </button>
                )}
                <button type="button" onClick={() => hapus(f)} disabled={sibuk}
                  className="cursor-pointer rounded-full bg-[#B42328] px-2.5 py-1 text-[11px] font-bold text-white transition-colors hover:bg-[#9E1E23] disabled:opacity-45">
                  Hapus
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* Pilih / proses berkas baru */}
      {bukaEditor && sumber ? (
        <div className="mt-3">
          <EditorPotongFoto gambar={sumber} onBatal={batalEditor} onSelesai={selesaiEditor} />
        </div>
      ) : pilihan ? (
        <div className="mt-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={pilihan.url} alt="Pratinjau foto yang akan diunggah" className="aspect-video w-full rounded-[20px] border-[1.5px] border-line object-cover" />
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button type="button" onClick={unggah} disabled={sibuk}
              className="h-11 cursor-pointer rounded-full bg-brand px-5 text-[14px] font-bold text-white transition-colors hover:bg-brand-2 hover:shadow-md disabled:cursor-not-allowed disabled:opacity-45">
              {sibuk ? 'Mengunggah…' : 'Unggah foto'}
            </button>
            {sumber && (
              <button type="button" onClick={() => setBukaEditor(true)} disabled={sibuk}
                className="h-11 cursor-pointer rounded-full border-[1.5px] border-ink bg-white px-5 text-[14px] font-bold text-ink transition-colors hover:bg-ink hover:text-white disabled:cursor-not-allowed disabled:opacity-45">
                Sesuaikan crop
              </button>
            )}
            <button type="button" onClick={batalkanPilihan} disabled={sibuk}
              className="h-11 cursor-pointer rounded-full border-[1.5px] border-line bg-white px-5 text-[14px] font-bold text-muted transition-colors hover:border-ink hover:text-ink disabled:cursor-not-allowed disabled:opacity-45">
              Batalkan pilihan
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-3">
          <input ref={masukan} type="file" accept="image/jpeg,image/png,image/webp" onChange={pilih} disabled={muat || sibuk || penuh} className="sr-only" aria-hidden="true" tabIndex={-1} />
          <button type="button" onClick={() => masukan.current?.click()} disabled={muat || sibuk || penuh}
            className="h-11 cursor-pointer rounded-full border-[1.5px] border-ink bg-white px-5 text-[14px] font-bold text-ink transition-colors hover:bg-ink hover:text-white disabled:cursor-not-allowed disabled:opacity-45">
            {muat ? 'Memuat foto…' : penuh ? 'Foto penuh (6/6)' : '+ Pilih foto'}
          </button>
          <p className="m-0 mt-2 text-[12px] leading-relaxed text-muted">
            JPG/PNG/WebP maksimal 5 MB, minimal 800×450 piksel. Foto dibingkai ke 16:9 (1600×900); foto pertama otomatis menjadi foto utama.
          </p>
        </div>
      )}

      {galat && <p role="alert" className="m-0 mt-3 text-[13px] font-semibold text-[#B42328]">{galat}</p>}
    </div>
  );
}
