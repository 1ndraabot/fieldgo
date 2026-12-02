'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { AdminShell } from '@/components/admin/AdminShell';
import { Modal } from '@/components/admin/Modal';
import { Catatan, Tabel, Td } from '@/components/admin/ui';
import { Banner } from '@/components/auth/ui';
import { PetaPilihLokasi } from '@/components/peta/PetaDinamis';
import type { BarisLapanganAdmin, FotoAdmin, LapanganEdit, MasterLapangan } from '@/lib/admin/lapangan/data';
import { formatRupiah } from '@/lib/format';
import { kirimApi } from './api';
import { PanelFotoLapangan } from './PanelFotoLapangan';

type FormLapangan = {
  id: number | null;
  nama: string;
  jenisOlahragaId: number;
  deskripsi: string;
  alamat: string;
  latitude: string;
  longitude: string;
  fasilitasIds: number[];
  aktif: boolean;
};

type KelompokMaster = 'jenis' | 'fasilitas';

const MASTER: Record<KelompokMaster, { basis: string; judul: string }> = {
  jenis: { basis: '/api/admin/jenis-olahraga', judul: 'Jenis olahraga' },
  fasilitas: { basis: '/api/admin/fasilitas', judul: 'Fasilitas' },
};

const input = 'h-11 w-full rounded-xl border-[1.5px] border-line bg-white px-3 text-sm font-semibold focus:border-brand focus:outline-none';

const formDari = (l: LapanganEdit): FormLapangan => ({
  id: l.id,
  nama: l.nama,
  jenisOlahragaId: l.jenisOlahragaId,
  deskripsi: l.deskripsi ?? '',
  alamat: l.alamat ?? '',
  latitude: l.latitude === null ? '' : String(l.latitude),
  longitude: l.longitude === null ? '' : String(l.longitude),
  fasilitasIds: [...l.fasilitasIds],
  aktif: l.aktif,
});

const formKosong = (master: MasterLapangan): FormLapangan => ({
  id: null, nama: '', jenisOlahragaId: master.jenis[0]?.id ?? 0, deskripsi: '', alamat: '',
  latitude: '', longitude: '', fasilitasIds: [], aktif: true,
});

const angkaAtauNull = (s: string): number | null => {
  const n = Number(s);
  return s.trim() !== '' && Number.isFinite(n) ? n : null;
};

function BadgeAktif({ aktif }: { aktif: boolean }) {
  return aktif ? (
    <span className="inline-flex items-center rounded-full bg-mint px-3 py-1 text-[13px] font-bold text-[#0A6B3A]">Aktif</span>
  ) : (
    <span className="inline-flex items-center rounded-full bg-[#E3EAE6] px-3 py-1 text-[13px] font-bold text-[#4F6358]">Nonaktif</span>
  );
}

function Label({ children }: { children: ReactNode }) {
  return <span className="mb-1 block text-[12px] font-bold uppercase tracking-wider text-muted">{children}</span>;
}

/** Badge master data: tombol hapus muncul saat hover; nonaktif bila masih dipakai lapangan. */
function BadgeMaster({ nama, dipakai, sibuk, onHapus }: {
  nama: string; dipakai: number; sibuk: boolean; onHapus: () => void;
}) {
  return (
    <span className="group inline-flex items-center gap-1.5 rounded-full border-[1.5px] border-line bg-mist py-1.5 pl-3.5 pr-1 text-[13px] font-bold text-ink">
      {nama}
      {dipakai > 0 && <span className="text-[11px] font-semibold text-muted">{dipakai}</span>}
      <button type="button" onClick={onHapus} disabled={sibuk || dipakai > 0}
        title={dipakai > 0 ? `Masih dipakai ${dipakai} lapangan` : `Hapus ${nama}`}
        aria-label={`Hapus ${nama}`}
        className="flex size-5 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-[13px] font-bold text-muted opacity-0 transition-opacity hover:bg-[#B42328] hover:text-white focus:opacity-100 group-hover:opacity-100 disabled:cursor-not-allowed disabled:opacity-25">
        ×
      </button>
    </span>
  );
}

/** Kelola lapangan: daftar, tambah/ubah via modal, master data, peta lokasi, status aktif (FR-ADM-02, BR-17). */
export function KelolaLapanganView({ daftar, detail, master }: {
  daftar: BarisLapanganAdmin[];
  detail: LapanganEdit[];
  master: MasterLapangan;
}) {
  const router = useRouter();
  const [form, setForm] = useState<FormLapangan | null>(null);
  const [fotoForm, setFotoForm] = useState<FotoAdmin[]>([]);
  const [pesan, setPesan] = useState<{ nada: 'merah' | 'teal'; teks: string } | null>(null);
  const [sibuk, setSibuk] = useState(false);
  const [konfirmasi, setKonfirmasi] = useState<BarisLapanganAdmin | null>(null);
  const [tambahMaster, setTambahMaster] = useState<KelompokMaster | null>(null);
  const [namaMaster, setNamaMaster] = useState('');

  // Data server terbaru (router.refresh) selalu menimpa daftar foto modal yang sedang terbuka.
  const idFormRef = useRef<number | null>(null);
  idFormRef.current = form?.id ?? null;
  useEffect(() => {
    const id = idFormRef.current;
    if (id === null) return;
    const l = detail.find((x) => x.id === id);
    if (l) setFotoForm(l.foto);
  }, [detail]);

  const ubah = <K extends keyof FormLapangan>(k: K, v: FormLapangan[K]) =>
    setForm((f) => (f ? { ...f, [k]: v } : f));

  function bukaUbah(id: number) {
    const l = detail.find((x) => x.id === id);
    if (l) { setForm(formDari(l)); setFotoForm(l.foto); setPesan(null); }
  }

  function bukaTambah() {
    setForm(formKosong(master));
    setPesan(null);
  }

  async function jalankan(fn: () => Promise<{ ok: boolean; pesan?: string }>, sukses: string): Promise<boolean> {
    setSibuk(true);
    setPesan(null);
    const h = await fn();
    setSibuk(false);
    if (!h.ok) {
      setPesan({ nada: 'merah', teks: h.pesan ?? 'Perubahan gagal disimpan.' });
      return false;
    }
    setPesan({ nada: 'teal', teks: sukses });
    router.refresh();
    return true;
  }

  async function simpan(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    setSibuk(true);
    setPesan(null);
    const body = {
      nama: form.nama,
      jenisOlahragaId: form.jenisOlahragaId,
      deskripsi: form.deskripsi,
      alamat: form.alamat,
      latitude: angkaAtauNull(form.latitude),
      longitude: angkaAtauNull(form.longitude),
      fasilitasIds: form.fasilitasIds,
      aktif: form.aktif,
    };
    const h = form.id === null
      ? await kirimApi('/api/admin/lapangan', 'POST', body)
      : await kirimApi(`/api/admin/lapangan/${form.id}`, 'PATCH', body);
    setSibuk(false);
    if (!h.ok) {
      setPesan({ nada: 'merah', teks: h.pesan ?? 'Lapangan gagal disimpan.' });
      return;
    }
    if (form.id === null) {
      // Lapangan baru: modal tetap terbuka dan beralih ke mode ubah agar admin langsung bisa mengunggah foto.
      const idBaru = typeof h.data === 'number' ? h.data : Number(h.data);
      setForm((f) => (f ? { ...f, id: idBaru } : f));
      setFotoForm([]);
      setPesan({ nada: 'teal', teks: 'Lapangan ditambahkan. Unggah foto di bagian bawah bila sudah siap.' });
    } else {
      setForm(null);
      setPesan({ nada: 'teal', teks: 'Lapangan diperbarui.' });
    }
    router.refresh();
  }

  async function ubahAktif(l: BarisLapanganAdmin) {
    const ok = await jalankan(
      () => kirimApi(`/api/admin/lapangan/${l.id}/aktif`, 'POST', { aktif: !l.aktif }),
      l.aktif ? `${l.nama} dinonaktifkan dari halaman publik.` : `${l.nama} diaktifkan kembali.`,
    );
    if (ok) setKonfirmasi(null);
  }

  async function hapusMaster(k: KelompokMaster, id: number) {
    const item = (k === 'jenis' ? master.jenis : master.fasilitas).find((x) => x.id === id);
    if (!item || item.jumlahLapangan > 0) return;
    const ok = await jalankan(() => kirimApi(`${MASTER[k].basis}/${id}`, 'DELETE'), `${MASTER[k].judul} dihapus.`);
    if (ok && k === 'jenis') {
      const sisa = master.jenis.filter((j) => j.id !== id);
      setForm((f) => (f && f.jenisOlahragaId === id ? { ...f, jenisOlahragaId: sisa[0]?.id ?? 0 } : f));
    }
  }

  async function simpanMaster(e: FormEvent) {
    e.preventDefault();
    if (!tambahMaster) return;
    const ok = await jalankan(() => kirimApi(MASTER[tambahMaster].basis, 'POST', { nama: namaMaster }), `${MASTER[tambahMaster].judul} ditambahkan.`);
    if (ok) { setTambahMaster(null); setNamaMaster(''); }
  }

  const latPeta = form ? angkaAtauNull(form.latitude) : null;
  const lngPeta = form ? angkaAtauNull(form.longitude) : null;

  return (
    <AdminShell aktif="Lapangan" judul="Kelola lapangan"
      keterangan="Tambah, ubah, dan nonaktifkan lapangan. Lapangan dinonaktifkan, bukan dihapus, agar riwayat dan rekap tetap utuh.">
      {pesan && <div className="mb-5"><Banner nada={pesan.nada} ikon={pesan.nada === 'teal' ? 'check' : 'alert'} role="status">{pesan.teks}</Banner></div>}

      <button type="button" onClick={bukaTambah} disabled={master.jenis.length === 0}
        className="mb-6 h-11 cursor-pointer rounded-full bg-brand px-6 text-[14px] font-bold text-white transition-colors hover:bg-brand-2 hover:shadow-md disabled:cursor-not-allowed disabled:opacity-45">
        Tambah lapangan
      </button>

      <Tabel ariaLabel="Daftar lapangan" head={['Nama', 'Jenis olahraga', 'Harga mulai', 'Pesanan mendatang', 'Status', 'Aksi']}>
        {daftar.map((l) => (
          <tr key={l.id} className="border-b border-line last:border-b-0 hover:bg-mist/60">
            <Td strong>{l.nama}</Td>
            <Td>{l.olahraga}</Td>
            <Td strong>{l.hargaMulai > 0 ? <>{formatRupiah(l.hargaMulai)} <span className="text-[13px] font-medium text-muted">/ jam</span></> : <span className="text-[13px] font-medium text-muted">Belum ada tarif</span>}</Td>
            <Td>{l.jumlahPesananMendatang}</Td>
            <Td><BadgeAktif aktif={l.aktif} /></Td>
            <Td kanan>
              <div className="flex flex-wrap justify-end gap-2">
                <button type="button" onClick={() => bukaUbah(l.id)}
                  className="cursor-pointer rounded-full border-[1.5px] border-ink bg-white px-4 py-2 text-[13px] font-bold text-ink transition-colors hover:bg-ink hover:text-white">
                  Ubah
                </button>
                <button type="button" onClick={() => setKonfirmasi(l)}
                  className={`cursor-pointer rounded-full border-[1.5px] bg-white px-4 py-2 text-[13px] font-bold transition-colors hover:bg-mist hover:shadow-sm ${l.aktif ? 'border-[#B42328] text-[#B42328]' : 'border-brand text-brand'}`}>
                  {l.aktif ? 'Nonaktifkan' : 'Aktifkan'}
                </button>
              </div>
            </Td>
          </tr>
        ))}
      </Tabel>

      <Catatan>
        Menonaktifkan lapangan tidak membatalkan pesanan aktifnya; pesanan berjalan tetap diproses sampai selesai.
        Jenis olahraga dan fasilitas dikelola dari dalam dialog tambah/ubah lapangan.
      </Catatan>

      {/* Modal tambah/ubah lapangan */}
      <Modal terbuka={form !== null} tutup={() => setForm(null)} judul={form?.id == null ? 'Tambah lapangan' : 'Ubah lapangan'}>
        {form && (
          <form onSubmit={simpan}>
            <div className="grid gap-4 md:grid-cols-2">
              <label className="block">
                <Label>Nama lapangan</Label>
                <input required minLength={3} maxLength={80} value={form.nama} onChange={(e) => ubah('nama', e.target.value)} className={input} />
              </label>
              <label className="block">
                <Label>Jenis olahraga</Label>
                <select required value={form.jenisOlahragaId} onChange={(e) => ubah('jenisOlahragaId', Number(e.target.value))} className={input}>
                  {master.jenis.length === 0 && <option value={0}>Belum ada jenis olahraga</option>}
                  {master.jenis.map((j) => <option key={j.id} value={j.id}>{j.nama}</option>)}
                </select>
              </label>
              <label className="block md:col-span-2">
                <Label>Deskripsi</Label>
                <textarea rows={3} maxLength={1000} value={form.deskripsi} onChange={(e) => ubah('deskripsi', e.target.value)}
                  className="w-full rounded-xl border-[1.5px] border-line bg-white px-3 py-2.5 text-sm font-medium focus:border-brand focus:outline-none" />
              </label>
              <label className="block md:col-span-2">
                <Label>Alamat</Label>
                <input maxLength={500} value={form.alamat} onChange={(e) => ubah('alamat', e.target.value)} className={input} />
              </label>
              <label className="block">
                <Label>Latitude (opsional)</Label>
                <input inputMode="decimal" value={form.latitude} onChange={(e) => ubah('latitude', e.target.value)} placeholder="-6.90344" className={input} />
              </label>
              <label className="block">
                <Label>Longitude (opsional)</Label>
                <input inputMode="decimal" value={form.longitude} onChange={(e) => ubah('longitude', e.target.value)} placeholder="107.64980" className={input} />
              </label>
              <div className="md:col-span-2">
                <Label>Lokasi di peta (klik untuk mengisi koordinat)</Label>
                <PetaPilihLokasi latitude={latPeta} longitude={lngPeta}
                  onChange={(lat, lng) => { ubah('latitude', String(lat)); ubah('longitude', String(lng)); }} />
              </div>
            </div>

            <fieldset className="mt-5 border-0 p-0">
              <legend className="text-[12px] font-bold uppercase tracking-wider text-muted">Fasilitas lapangan ini</legend>
              <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {master.fasilitas.length === 0 && <span className="text-sm text-muted">Belum ada fasilitas. Tambahkan di bagian master data.</span>}
                {master.fasilitas.map((f) => (
                  <label key={f.id} className="flex cursor-pointer items-center gap-2 rounded-xl border-[1.5px] border-line px-3 py-2 text-sm font-semibold">
                    <input type="checkbox" className="size-4 accent-[#0E8A4A]" checked={form.fasilitasIds.includes(f.id)}
                      onChange={(e) => ubah('fasilitasIds', e.target.checked
                        ? [...form.fasilitasIds, f.id]
                        : form.fasilitasIds.filter((id) => id !== f.id))} />
                    {f.nama}
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset className="mt-5 rounded-[20px] border-[1.5px] border-line p-4">
              <legend className="px-1 text-[12px] font-bold uppercase tracking-wider text-muted">Kelola master data</legend>
              <div className="grid gap-y-6 md:grid-cols-2 md:gap-x-8">
                {(['jenis', 'fasilitas'] as const).map((k) => {
                  const item = k === 'jenis' ? master.jenis : master.fasilitas;
                  return (
                    <div key={k} className={`min-w-0 ${k === 'fasilitas' ? 'md:border-l md:border-line md:pl-8' : ''}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-bold text-ink">{MASTER[k].judul}</span>
                        <button type="button" onClick={() => { setTambahMaster(k); setNamaMaster(''); }}
                          className="cursor-pointer rounded-full border-[1.5px] border-ink bg-white px-3 py-1 text-[12px] font-bold text-ink transition-colors hover:border-brand hover:bg-brand hover:text-white hover:shadow-sm active:scale-95">
                          + Tambah
                        </button>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {item.length === 0 && <span className="text-[12px] text-muted">Belum ada data.</span>}
                        {item.map((x) => (
                          <BadgeMaster key={x.id} nama={x.nama} dipakai={x.jumlahLapangan} sibuk={sibuk}
                            onHapus={() => hapusMaster(k, x.id)} />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
              <p className="m-0 mt-3 text-[12px] leading-relaxed text-muted">Arahkan kursor ke badge untuk menghapus. Badge yang masih dipakai lapangan tidak bisa dihapus.</p>
            </fieldset>

            <label className="mt-5 flex w-fit cursor-pointer items-center gap-2 text-sm font-semibold">
              <input type="checkbox" className="size-4 accent-[#0E8A4A]" checked={form.aktif} onChange={(e) => ubah('aktif', e.target.checked)} />
              Tampilkan di halaman publik (aktif)
            </label>

            {/* Foto lapangan: hanya setelah lapangan punya id (kunci storage memakai id) */}
            <div className="mt-5">
              {form.id === null ? (
                <p className="m-0 rounded-[20px] border-[1.5px] border-dashed border-line px-4 py-3 text-[13px] leading-relaxed text-muted">
                  Foto bisa ditambahkan setelah lapangan disimpan — modal tetap terbuka otomatis setelah menambah.
                </p>
              ) : (
                <PanelFotoLapangan lapanganId={form.id} foto={fotoForm} onBerubah={() => router.refresh()} />
              )}
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button type="submit" disabled={sibuk || master.jenis.length === 0}
                className="h-11 cursor-pointer rounded-full bg-brand px-6 text-[14px] font-bold text-white transition-colors hover:bg-brand-2 hover:shadow-md disabled:cursor-not-allowed disabled:opacity-45">
                {sibuk ? 'Menyimpan…' : form.id === null ? 'Tambah lapangan' : 'Simpan perubahan'}
              </button>
              <button type="button" onClick={() => setForm(null)}
                className="h-11 cursor-pointer rounded-full border-[1.5px] border-line bg-white px-5 text-[14px] font-bold text-muted transition-colors hover:border-ink hover:text-ink">
                Batal
              </button>
              <span className="text-[13px] text-muted">Isi koordinat berdua atau kosongkan berdua.</span>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal konfirmasi aktif/nonaktif */}
      <Modal terbuka={konfirmasi !== null} tutup={() => setKonfirmasi(null)}
        judul={konfirmasi?.aktif ? 'Nonaktifkan lapangan?' : 'Aktifkan lapangan?'} lebar="max-w-[460px]">
        {konfirmasi && (
          <>
            <p className="m-0 text-[15px] leading-relaxed text-muted">
              {konfirmasi.aktif ? (
                <>Lapangan <strong className="text-ink">{konfirmasi.nama}</strong> akan disembunyikan dari halaman publik. Pesanan yang sedang berjalan tetap diproses sampai selesai.</>
              ) : (
                <><strong className="text-ink">{konfirmasi.nama}</strong> akan tampil kembali di halaman publik.</>
              )}
            </p>
            <div className="mt-6 flex flex-wrap justify-end gap-3">
              <button type="button" onClick={() => setKonfirmasi(null)}
                className="h-11 cursor-pointer rounded-full border-[1.5px] border-line bg-white px-5 text-[14px] font-bold text-muted transition-colors hover:border-ink hover:text-ink">
                Tidak
              </button>
              <button type="button" disabled={sibuk} onClick={() => ubahAktif(konfirmasi)}
                className={`h-11 cursor-pointer rounded-full border-0 px-5 text-[14px] font-bold text-white transition-colors hover:shadow-md disabled:opacity-45 ${konfirmasi.aktif ? 'bg-[#B42328] hover:bg-[#9E1E23]' : 'bg-brand hover:bg-brand-2'}`}>
                {sibuk ? 'Memproses…' : konfirmasi.aktif ? 'Ya, nonaktifkan' : 'Ya, aktifkan'}
              </button>
            </div>
          </>
        )}
      </Modal>

      {/* Popup tambah master data */}
      <Modal terbuka={tambahMaster !== null} tutup={() => setTambahMaster(null)}
        judul={tambahMaster ? `Tambah ${MASTER[tambahMaster].judul.toLowerCase()}` : 'Tambah data'} lebar="max-w-[440px]">
        {tambahMaster && (
          <form onSubmit={simpanMaster}>
            <label className="block">
              <Label>Nama {MASTER[tambahMaster].judul.toLowerCase()} baru</Label>
              <input required maxLength={80} autoFocus value={namaMaster} onChange={(e) => setNamaMaster(e.target.value)}
                placeholder={`${MASTER[tambahMaster].judul} baru`} className={input} />
            </label>
            <div className="mt-5 flex flex-wrap justify-end gap-3">
              <button type="button" onClick={() => setTambahMaster(null)}
                className="h-11 cursor-pointer rounded-full border-[1.5px] border-line bg-white px-5 text-[14px] font-bold text-muted transition-colors hover:border-ink hover:text-ink">
                Batal
              </button>
              <button type="submit" disabled={sibuk}
                className="h-11 cursor-pointer rounded-full bg-brand px-5 text-[14px] font-bold text-white disabled:opacity-45">
                {sibuk ? 'Menyimpan…' : 'Tambah'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </AdminShell>
  );
}
