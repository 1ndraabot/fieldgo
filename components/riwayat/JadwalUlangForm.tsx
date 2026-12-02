'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { Banner } from '@/components/auth/ui';
import { Icon } from '@/components/icons';
import { PemilihKalender } from '@/components/ui/KalenderTema';
import { formatJam, formatRupiah, labelPanjang } from '@/lib/format';
import type { StatusSlot } from '@/lib/slots';

type Slot = { jam: number; status: StatusSlot; harga: number | null };

const PESAN_GAGAL: Record<string, string> = {
  LEWAT_BATAS: 'Reschedule hanya bisa diajukan paling lambat H-1 sebelum tanggal main.',
  SUDAH_DIJADWALKAN: 'Pesanan ini sudah pernah dijadwalkan ulang. Reschedule hanya boleh sekali.',
  JADWAL_SAMA: 'Pilih tanggal atau jam yang berbeda dari jadwal saat ini.',
  SLOT_TERISI: 'Slot yang dipilih baru saja terisi. Pilih jam lain.',
  TANGGAL_TIDAK_SAH: 'Tanggal yang dipilih di luar rentang pemesanan.',
  STATUS_BERUBAH: 'Status pesanan sudah berubah. Buka detail pesanan untuk melihat status terbaru.',
  TIDAK_DITEMUKAN: 'Pesanan tidak ditemukan atau bukan milik akunmu.',
  DIBATASI: 'Terlalu banyak percobaan. Coba lagi beberapa menit lagi.',
};

/** Form reschedule langsung: pilih tanggal, rentang jam yang tersedia, lalu kirim. */
export function JadwalUlangForm({ kode, lapanganId, lapanganNama, jadwalLama, total, jumlahJam, besok, maksTanggal }: {
  kode: string; lapanganId: number; lapanganNama: string; jadwalLama: string;
  total: number; jumlahJam: number; besok: string; maksTanggal: string;
}) {
  const [tanggal, setTanggal] = useState(besok);
  const [slot, setSlot] = useState<Slot[]>([]);
  const [memuat, setMemuat] = useState(true);
  const [mulai, setMulai] = useState<number | null>(null);
  const [selesai, setSelesai] = useState<number | null>(null);
  const [alasan, setAlasan] = useState('');
  const [galat, setGalat] = useState<Record<string, string>>({});
  const [gagal, setGagal] = useState<string | null>(null);
  const [peringatan, setPeringatan] = useState<string | null>(null);
  const [kirim, setKirim] = useState(false);
  const [sukses, setSukses] = useState(false);

  useEffect(() => {
    if (!peringatan) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setPeringatan(null); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [peringatan]);

  useEffect(() => {
    let batal = false;
    setMemuat(true);
    setGagal(null);
    setMulai(null);
    setSelesai(null);
    fetch(`/api/lapangan/${lapanganId}/slot?tanggal=${encodeURIComponent(tanggal)}`)
      .then((r) => r.json())
      .then((b) => {
        if (batal) return;
        if (!b?.ok) throw new Error('gagal');
        setSlot(b.slot as Slot[]);
      })
      .catch(() => { if (!batal) setGagal('Jadwal slot belum bisa dimuat. Coba pilih tanggal lain.'); })
      .finally(() => { if (!batal) setMemuat(false); });
    return () => { batal = true; };
  }, [lapanganId, tanggal]);

  function pilihJam(jam: number) {
    setGagal(null);

    // Pilihan sudah lengkap: pesanan 1 jam tidak boleh diperpanjang; selain itu mulai pilihan baru.
    if (selesai !== null) {
      if (jumlahJam === 1 && jam !== mulai) {
        setPeringatan('Pesanan awal hanya 1 jam. Reschedule harus tepat 1 jam.');
        return; // pertahankan pilihan 1 jam yang sudah ada
      }
      setMulai(jam);
      setSelesai(null);
      return;
    }

    // Klik pertama. Untuk pesanan 1 jam, satu klik langsung menetapkan slot.
    if (mulai === null) {
      setMulai(jam);
      if (jumlahJam === 1) setSelesai(jam + 1);
      return;
    }

    // Klik di kiri titik mulai → mulai ulang dari jam itu.
    if (jam < mulai) {
      setMulai(jam);
      setSelesai(null);
      return;
    }

    // Klik kedua = jam terakhir (inklusif); durasi harus sama dengan pesanan awal.
    const durasi = jam - mulai + 1;
    if (durasi !== jumlahJam) {
      setPeringatan(
        `Durasi reschedule harus sama dengan pesanan awal: ${jumlahJam} jam. Kamu memilih ${durasi} jam.`,
      );
      setMulai(jam);
      setSelesai(null);
      return;
    }

    // Hanya pil "tersedia" yang bisa diklik, tetapi bisa ada celah slot terisi di tengah rentang.
    // Pastikan seluruh jam dari mulai s/d selesai benar-benar tersedia sebelum menetapkan rentang.
    const status = new Map(slot.map((s) => [s.jam, s.status]));
    for (let h = mulai; h <= jam; h++) {
      if (status.get(h) !== 'tersedia') {
        setGagal('Rentang jam harus berurutan dan semua slotnya tersedia.');
        setMulai(jam);
        setSelesai(null);
        return;
      }
    }
    setSelesai(jam + 1);
  }

  const durasiDipilih = mulai !== null && selesai !== null ? selesai - mulai : 0;

  async function ajukan(e: FormEvent) {
    e.preventDefault();
    if (peringatan) return; // dialog larangan masih terbuka
    const g: Record<string, string> = {};
    if (!tanggal) g.tanggal = 'Pilih tanggal baru.';
    if (mulai === null || selesai === null) g.jam = 'Pilih jam reschedule.';
    else if (selesai - mulai !== jumlahJam) g.jam = `Durasi harus tepat ${jumlahJam} jam.`;
    if (alasan.trim().length < 10) g.alasan = 'Tuliskan alasan minimal 10 karakter.';
    setGalat(g);
    setGagal(null);
    if (Object.keys(g).length > 0 || mulai === null || selesai === null) return;

    setKirim(true);
    try {
      const res = await fetch(`/api/pesanan/${encodeURIComponent(kode)}/jadwal-ulang-ajuan`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ tanggal, jamMulai: mulai, jamSelesai: selesai, alasan }),
      });
      const b = await res.json().catch(() => null);
      if (b?.ok) { setSukses(true); return; }
      if (b?.kode === 'VALIDASI') { setGalat(b.galat ?? {}); return; }
      setGagal(PESAN_GAGAL[b?.kode as string] ?? 'Reschedule belum bisa dikirim. Coba lagi sebentar lagi.');
    } catch {
      setGagal('Belum bisa terhubung ke server. Coba lagi sebentar lagi.');
    } finally {
      setKirim(false);
    }
  }

  if (sukses) {
    return (
      <div className="flex flex-col gap-5">
        <Banner nada="teal" ikon="check" role="status">
          Reschedule untuk <strong>{kode}</strong> berhasil. Jadwal baru: <strong>{labelPanjang(tanggal)} · {formatJam(mulai ?? 0)}–{formatJam(selesai ?? 0)}</strong>.
        </Banner>
        <Link href={`/riwayat/${encodeURIComponent(kode)}`}
          className="btn flex h-14 items-center justify-center rounded-full bg-brand px-7 text-base font-bold text-white no-underline">
          Lihat detail pesanan
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={ajukan} noValidate className="flex flex-col gap-5">
      {gagal && <Banner nada="merah" ikon="alert">{gagal}</Banner>}

      <div className="rounded-[22px] border-[1.5px] border-line bg-mist px-5 py-4">
        <div className="text-[13px] font-bold uppercase tracking-wider text-muted">Pesanan yang dijadwalkan ulang</div>
        <div className="mt-1.5 font-display text-lg font-bold">{kode} · {lapanganNama}</div>
        <div className="text-[15px] text-muted">{jadwalLama} · {formatRupiah(total)}</div>
      </div>

      <div className="flex flex-col gap-1.5 text-sm font-bold">
        <span>Tanggal baru</span>
        <PemilihKalender
          nilai={tanggal}
          ubah={(t) => { setTanggal(t); setGalat({}); }}
          min={besok}
          maks={maksTanggal}
          ariaLabel="Pilih tanggal baru"
          className="flex h-[54px] w-full cursor-pointer items-center justify-between gap-2 rounded-[18px] border-[1.5px] border-line bg-white px-[14px] text-left text-base font-medium transition-colors hover:border-brand focus-visible:border-brand"
          isi={
            <>
              <span>{labelPanjang(tanggal)} {tanggal.slice(0, 4)}</span>
              <Icon name="calendar" size={18} stroke="#0B2B1E" width={2} />
            </>
          }
        />
        {galat.tanggal && <span className="text-[13px] font-medium text-[#B42328]">{galat.tanggal}</span>}
      </div>

      <fieldset className="border-0 p-0">
        <legend className="text-sm font-bold">Jam baru</legend>
        <p className="mt-1 text-[13px] text-muted">
          {jumlahJam === 1
            ? 'Klik satu jam untuk memilih slot 1 jam.'
            : `Klik jam mulai, lalu jam terakhir. Durasi harus tepat ${jumlahJam} jam.`}
        </p>
        <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
          {memuat && <span className="col-span-full text-sm text-muted">Memuat slot…</span>}
          {!memuat && slot.length === 0 && <span className="col-span-full text-sm text-muted">Tidak ada slot pada tanggal ini.</span>}
          {!memuat && slot.map((s) => {
            const aktif = mulai !== null && selesai !== null && s.jam >= mulai && s.jam < selesai;
            const awal = s.jam === mulai;
            const bisa = s.status === 'tersedia';
            return (
              <button key={s.jam} type="button" disabled={!bisa} onClick={() => pilihJam(s.jam)}
                aria-pressed={aktif || awal}
                className={`h-11 rounded-full border-[1.5px] text-[13px] font-bold transition-colors ${
                  !bisa ? 'cursor-not-allowed border-line bg-mist text-muted/50 line-through'
                    : awal ? 'border-ink bg-ink text-white'
                      : aktif ? 'border-brand bg-mint text-[#0A6B3A]'
                        : 'cursor-pointer border-line bg-white text-ink hover:border-brand hover:bg-mist'
                }`}>
                {formatJam(s.jam)}
              </button>
            );
          })}
        </div>
        {galat.jam && <span className="mt-2 block text-[13px] font-medium text-[#B42328]">{galat.jam}</span>}
        {mulai !== null && selesai !== null && (
          <p className="mt-3 text-sm font-bold text-brand">Dipilih: {formatJam(mulai)}–{formatJam(selesai)} · {durasiDipilih} jam</p>
        )}
      </fieldset>

      <label className="flex flex-col gap-1.5 text-sm font-bold">
        Alasan reschedule
        <textarea rows={3} value={alasan} onChange={(e) => { setAlasan(e.target.value); setGalat({}); }}
          aria-invalid={galat.alasan ? true : undefined}
          className={`w-full rounded-[18px] border-[1.5px] px-[18px] py-3.5 text-base font-medium focus:outline-none ${galat.alasan ? 'border-[#B42328] bg-[#FFFAFA]' : 'border-line bg-white focus:border-brand'}`}
          placeholder="Contoh: ada acara keluarga pada jadwal sebelumnya" />
        {galat.alasan && <span className="text-[13px] font-medium text-[#B42328]">{galat.alasan}</span>}
      </label>

      <p className="m-0 text-[13px] leading-relaxed text-muted">
        Total pembayaran tidak berubah. Reschedule hanya dapat dilakukan satu kali dan tidak dapat dibatalkan setelah dikirim.
      </p>

      <button type="submit" disabled={kirim || memuat}
        className="btn h-14 cursor-pointer rounded-full bg-brand px-7 text-base font-bold text-white disabled:cursor-not-allowed disabled:opacity-45">
        {kirim ? 'Memindahkan jadwal…' : 'Kirim reschedule'}
      </button>

      {peringatan && (
        <div role="presentation" onClick={() => setPeringatan(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/30 p-4 backdrop-blur-sm">
          <div role="alertdialog" aria-modal="true" aria-labelledby="judul-durasi"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[420px] rounded-[24px] border-[1.5px] border-line bg-white p-6 shadow-[0_24px_48px_rgba(8,44,28,.25)]">
            <h2 id="judul-durasi" className="m-0 font-display text-xl font-bold">Durasi tidak sesuai</h2>
            <p className="mt-2 text-[15px] leading-relaxed text-muted">{peringatan}</p>
            <button type="button" autoFocus onClick={() => setPeringatan(null)}
              className="mt-5 h-12 w-full cursor-pointer rounded-full bg-brand text-[15px] font-bold text-white hover:bg-brand-2">
              Mengerti
            </button>
          </div>
        </div>
      )}
    </form>
  );
}
