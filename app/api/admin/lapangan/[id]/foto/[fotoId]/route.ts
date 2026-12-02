import { handlerHapusFoto, handlerUbahFoto } from '@/lib/admin/lapangan/foto-handlers';

export const runtime = 'nodejs';

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string; fotoId: string }> }) {
  const p = await params;
  return handlerUbahFoto(req, p.id, p.fotoId);
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string; fotoId: string }> }) {
  const p = await params;
  return handlerHapusFoto(req, p.id, p.fotoId);
}
