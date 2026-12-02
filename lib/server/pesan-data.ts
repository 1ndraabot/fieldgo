
import {
  MAX_WEEKS_AHEAD,
  isBookable,
  type SlotInfo,
} from "../availability";
import type { CourtOption } from "../booking-types";
import { addDays, diffDays, wibNow } from "../datetime";
import { isContiguous } from "../selection";
import {
  getDaySlots,
  getSetting,
  listActiveCourts,
} from "./repo";

export type PesanInitial = {
  courts: CourtOption[];
  courtId: string;
  date: string;
  slots: SlotInfo[];
  hours: number[];
  note: string | null;
  fromQuery: boolean;
  batasBayarJam: number;
};

type Params = {
  lapangan?: string;
  tanggal?: string;
  jam?: string;
};

/**
 * Pilihan dari halaman Detail divalidasi ulang di server.
 * Seluruh data diambil secara asynchronous dari PostgreSQL.
 */
export async function loadPesanInitial(
  p: Params,
  nowMs: number,
): Promise<PesanInitial | null> {
  // 1. Ambil daftar lapangan aktif.
  const courts = await listActiveCourts();

  if (courts.length === 0) {
    return null;
  }

  const today = wibNow(nowMs).dateISO;

  // 2. Tentukan lapangan yang dipilih.
  const courtId =
    courts.find((court) => court.id === p.lapangan)?.id ??
    courts[0].id;

  // 3. Validasi tanggal.
  let date = today;
  let note: string | null = null;

  if (p.tanggal) {
    const validDate =
      /^\d{4}-\d{2}-\d{2}$/.test(p.tanggal) &&
      addDays(p.tanggal, 0) === p.tanggal &&
      p.tanggal >= today &&
      diffDays(today, p.tanggal) <= MAX_WEEKS_AHEAD * 7 - 1;

    if (validDate) {
      date = p.tanggal;
    } else {
      note =
        "Tanggal dari halaman sebelumnya tidak bisa dipesan. Pilih tanggal dan jam lagi.";
    }
  }

  // 4. Ambil slot dari PostgreSQL.
  const slots =
    (await getDaySlots(courtId, date, nowMs)) ?? [];

  // 5. Validasi jam yang dipilih dari halaman sebelumnya.
  let hours: number[] = [];

  if (p.jam && !note) {
    const parsed = p.jam.split(",").map(Number);

    const sane =
      parsed.length > 0 &&
      parsed.length <= 18 &&
      parsed.every((hour) => Number.isInteger(hour)) &&
      new Set(parsed).size === parsed.length;

    if (
      sane &&
      isContiguous(parsed) &&
      parsed.every((hour) => isBookable(slots, hour))
    ) {
      hours = [...parsed].sort((a, b) => a - b);
    } else {
      note =
        "Pilihan jam dari halaman sebelumnya sudah tidak tersedia. Pilih ulang jam main.";
    }
  }

  // 6. Ambil batas waktu pembayaran dari PostgreSQL.
  const batasBayarJam = await getSetting(
    "batas_bayar_jam",
    24,
  );

  return {
    courts,
    courtId,
    date,
    slots,
    hours,
    note,
    fromQuery: Boolean(p.lapangan || p.tanggal || p.jam),
    batasBayarJam,
  };
}
