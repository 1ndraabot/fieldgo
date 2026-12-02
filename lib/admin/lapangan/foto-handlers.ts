/** Handler API foto lapangan: unggah (multipart), jadikan utama (PATCH), hapus (DELETE). */
import { MAKS_BYTES } from '../../berkas.ts';
import { urlFoto } from '../../foto.ts';
import { bacaJson, galatServer, json } from '../http.ts';
import { wajibAdminApi } from '../guard.ts';
import { hapusFoto, jadikanUtama, simpanFoto, type HasilFoto } from './foto-service.ts';

const STATUS: Record<string, number> = {
  MODE_DEMO: 503,
  TIDAK_DITEMUKAN: 404,
  VALIDASI: 400,
  TERLALU_BESAR: 413,
  TIPE_TIDAK_DIDUKUNG: 415,
  KONFLIK: 409,
  STORAGE_BELUM_DIKONFIGURASI: 503,
};

function balas(h: HasilFoto<unknown>): Response {
  if (h.ok) return json(200, { ok: true, ...(h.data === undefined ? {} : { data: h.data }) });
  return json(STATUS[h.kode] ?? 400, { ok: false, kode: h.kode, pesan: h.pesan });
}

const idDari = (teks: string): number | null => (/^\d{1,9}$/.test(teks) ? Number(teks) : null);

type Gerbang = { ok: true; id: number; fotoId: number } | { ok: false; respons: Response };

/** Guard admin + validasi id di path. `fotoId` hanya untuk route /foto/[fotoId]. */
async function gerbang(req: Request, idTeks: string, fotoIdTeks?: string): Promise<Gerbang> {
  const admin = await wajibAdminApi(req);
  if (!admin.ok) return { ok: false, respons: admin.respons };

  const id = idDari(idTeks);
  if (id === null) return { ok: false, respons: json(404, { ok: false, kode: 'TIDAK_DITEMUKAN' }) };

  // Route /foto (POST) tidak punya fotoId; route /foto/[fotoId] wajib punya.
  if (fotoIdTeks === undefined) return { ok: true, id, fotoId: 0 };
  const fotoId = idDari(fotoIdTeks);
  if (fotoId === null) return { ok: false, respons: json(404, { ok: false, kode: 'TIDAK_DITEMUKAN' }) };
  return { ok: true, id, fotoId };
}

const coba = async (label: string, fn: () => Promise<Response>): Promise<Response> => {
  try {
    return await fn();
  } catch (e) {
    return galatServer(label, e);
  }
};

/** POST /api/admin/lapangan/[id]/foto — multipart/form-data, kolom `berkas`. */
export async function handlerUnggahFoto(req: Request, idTeks: string): Promise<Response> {
  return coba('admin-foto', async () => {
    const g = await gerbang(req, idTeks);
    if (!g.ok) return g.respons;

    // Tolak sebelum body dibaca bila jelas terlalu besar (berkas + overhead multipart).
    if (Number(req.headers.get('content-length') ?? 0) > MAKS_BYTES + 64 * 1024) {
      return json(413, { ok: false, kode: 'TERLALU_BESAR', pesan: 'Ukuran foto maksimal 5 MB.' });
    }
    const tipe = (req.headers.get('content-type') ?? '').toLowerCase();
    if (!tipe.startsWith('multipart/form-data')) {
      return json(415, { ok: false, kode: 'MEDIA_TIDAK_DIDUKUNG', pesan: 'Kirim foto sebagai multipart/form-data.' });
    }

    const form = await req.formData();
    const berkas = form.get('berkas');
    if (!(berkas instanceof Blob)) {
      return json(400, { ok: false, kode: 'VALIDASI', pesan: 'Pilih berkas foto.' });
    }
    const r = await simpanFoto(g.id, new Uint8Array(await berkas.arrayBuffer()));
    if (!r.ok) return balas(r);
    // URL dihitung server (env storage tidak diketahui klien).
    return json(200, { ok: true, data: { id: r.data.id, fotoUtama: r.data.fotoUtama, url: urlFoto(r.data.berkas) } });
  });
}

/** PATCH /api/admin/lapangan/[id]/foto/[fotoId] — body { utama: true }. */
export async function handlerUbahFoto(req: Request, idTeks: string, fotoIdTeks: string): Promise<Response> {
  return coba('admin-foto', async () => {
    const g = await gerbang(req, idTeks, fotoIdTeks);
    if (!g.ok) return g.respons;

    const baca = await bacaJson(req);
    if (!baca.ok) return baca.respons;
    const utama = (baca.body as { utama?: unknown } | null)?.utama;
    if (utama !== true) {
      return json(400, { ok: false, kode: 'VALIDASI', pesan: 'Kirim { "utama": true } untuk menjadikan foto utama.' });
    }
    return balas(await jadikanUtama(g.id, g.fotoId));
  });
}

/** DELETE /api/admin/lapangan/[id]/foto/[fotoId]. */
export async function handlerHapusFoto(req: Request, idTeks: string, fotoIdTeks: string): Promise<Response> {
  return coba('admin-foto', async () => {
    const g = await gerbang(req, idTeks, fotoIdTeks);
    if (!g.ok) return g.respons;
    return balas(await hapusFoto(g.id, g.fotoId));
  });
}
