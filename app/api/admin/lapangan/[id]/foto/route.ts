import { handlerUnggahFoto } from '@/lib/admin/lapangan/foto-handlers';

export const runtime = 'nodejs';

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handlerUnggahFoto(req, (await params).id);
}
