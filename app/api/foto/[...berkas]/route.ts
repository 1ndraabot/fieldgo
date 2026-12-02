import { readFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';

export const runtime = 'nodejs';

const POLA = /^lapangan\/\d+\/[a-f0-9]{32}\.(jpg|png)$/;
const TIPE: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png' };

/**
 * Penyaji foto untuk pengembangan lokal (storage dummy `.data`).
 * Produksi memakai STORAGE_PUBLIC_BASE_URL dan route ini selalu 404.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ berkas: string[] }> }) {
  if (process.env.NODE_ENV === 'production') return new Response(null, { status: 404 });
  try {
    const kunci = (await params).berkas.map(decodeURIComponent).join('/');
    if (!POLA.test(kunci)) return new Response(null, { status: 404 });

    const akar = resolve(process.cwd(), '.data');
    const p = resolve(akar, kunci);
    if (p !== akar && !p.startsWith(akar + sep)) return new Response(null, { status: 404 });

    const isi = await readFile(p);
    const tipe = TIPE[kunci.slice(-3)] ?? 'application/octet-stream';
    return new Response(new Uint8Array(isi), {
      headers: { 'content-type': tipe, 'cache-control': 'public, max-age=31536000, immutable' },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}
