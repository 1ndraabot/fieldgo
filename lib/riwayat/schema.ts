import { z } from 'zod';
import type { AjuanInput, JadwalUlangInput } from './rules.ts';

// Bentuk dasar; aturan bisnis (H-7, status, kepemilikan) diperiksa service dengan data pesanan.
export const AjuanSchema = z.object({
  alasan: z.string().trim().min(10).max(1000),
  namaBank: z.string().trim().min(1).max(40),
  nomorRekening: z.string().trim().min(5).max(30),
  atasNama: z.string().trim().min(1).max(120),
});

export const JadwalUlangSchema = z.object({
  tanggal: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  jamMulai: z.coerce.number().int().min(6).max(23),
  jamSelesai: z.coerce.number().int().min(7).max(24),
  alasan: z.string().trim().min(10).max(1000),
});

export type { AjuanInput, JadwalUlangInput };
