import { handlersRiwayat } from '@/lib/riwayat/deps';

export const runtime = 'nodejs';

export async function POST(req: Request, { params }: { params: Promise<{ kode: string }> }) {
  return handlersRiwayat.jadwalUlang(req, (await params).kode);
}
