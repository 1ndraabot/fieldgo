
import { randomInt } from "node:crypto";
import { pool } from "./postgres";

import { computeSlots } from "../availability";
import { BookingError } from "../booking-errors";
import { addDays } from "../datetime";
import { paymentDeadlineMs } from "../payment-deadline";
import { buildBreakdown, isContiguous } from "../selection";

import {
  expireOverdue,
  getSetting,
  getCourtDatabaseId,
  loadCourtDetail,
  loadDayAvailability,
} from "./repo";

export type CreateOrderInput = unknown;

export type CreatedOrder = {
  id: string;
  kode: string;
  lapanganId: string;
  tanggal: string;
  jam: number[];
  totalHarga: number;
  batasBayarPada: number;
};

const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

const newCode = () =>
  "GH-" +
  Array.from(
    { length: 6 },
    () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)],
  ).join("");

/** Validasi input dari klien. Harga dan identitas pengguna diabaikan. */
export function parseInput(
  raw: unknown,
): { courtId: string; date: string; hours: number[] } {
  const bad = () => new BookingError("INVALID_INPUT");

  if (typeof raw !== "object" || raw === null) {
    throw bad();
  }

  const input = raw as Record<string, unknown>;
  const courtId = input.lapangan;
  const date = input.tanggal;
  const jam = input.jam;

  if (
    typeof courtId !== "string" ||
    courtId.length === 0 ||
    courtId.length > 64
  ) {
    throw bad();
  }

  if (
    typeof date !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    addDays(date, 0) !== date
  ) {
    throw bad();
  }

  if (!Array.isArray(jam) || jam.length < 1 || jam.length > 18) {
    throw bad();
  }

  if (
    !jam.every(
      (hour) =>
        Number.isInteger(hour) &&
        hour >= 6 &&
        hour <= 23,
    )
  ) {
    throw bad();
  }

  const hours = [...(jam as number[])].sort((a, b) => a - b);

  if (new Set(hours).size !== hours.length) {
    throw bad();
  }

  return { courtId, date, hours };
}

function isSlotUniqueViolation(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }

  const dbError = error as {
    code?: string;
    constraint?: string;
  };

  return (
    dbError.code === "23505" &&
    (
      dbError.constraint === "slot_pesanan_aktif_unik" ||
      dbError.constraint === "slot_pesanan_jam_unik"
    )
  );
}

/**
 * Membuat pesanan secara atomik menggunakan PostgreSQL.
 * userId wajib berasal dari sesi server.
 */
export async function createBooking(
  raw: CreateOrderInput,
  userId: string | null,
  nowMs: number = Date.now(),
): Promise<CreatedOrder> {
  if (userId === null) {
    throw new BookingError("UNAUTHENTICATED");
  }

  const { courtId, date, hours } = parseInput(raw);

  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query("BEGIN");
    transactionStarted = true;

    // 1. Periksa akun pengguna.
    const userResult = await client.query(
      `SELECT
         id,
         email_terverifikasi_pada,
         dinonaktifkan_pada
       FROM pengguna
       WHERE id = $1
       FOR UPDATE`,
      [userId],
    );

    const user = userResult.rows[0];

    if (!user) {
      throw new BookingError("UNAUTHENTICATED");
    }

    if (user.dinonaktifkan_pada !== null) {
      throw new BookingError("ACCOUNT_DISABLED");
    }

    if (user.email_terverifikasi_pada === null) {
      throw new BookingError("EMAIL_NOT_VERIFIED");
    }

    // 2. Lepaskan pesanan yang sudah melewati batas pembayaran.
    await expireOverdue(nowMs, client);

    // 3. Periksa lapangan dan jam yang dipilih.
    const court = await loadCourtDetail(courtId, client);

    if (!court) {
      throw new BookingError("COURT_NOT_FOUND");
    }

    if (!court.active) {
      throw new BookingError("COURT_INACTIVE");
    }

    if (!isContiguous(hours)) {
      throw new BookingError("NOT_CONTIGUOUS");
    }

    // Konversi slug frontend menjadi ID BIGINT PostgreSQL.
    const courtDbId = await getCourtDatabaseId(
      courtId,
      client,
    );

    if (!courtDbId) {
      throw new BookingError("COURT_NOT_FOUND");
    }

    // 4. Periksa kembali ketersediaan dari database.
    const availability = await loadDayAvailability(
      courtId,
      date,
      nowMs,
      client,
    );

    const slots = computeSlots(
      court,
      date,
      nowMs,
      availability,
    );

    const picked = hours.map((hour) =>
      slots.find((slot) => slot.hour === hour),
    );

    if (picked.some((slot) => slot === undefined)) {
      throw new BookingError("SLOT_UNAVAILABLE");
    }

    const selected = picked.filter(
      (slot): slot is NonNullable<typeof slot> =>
        slot !== undefined,
    );

    if (selected.some((slot) => slot.past)) {
      throw new BookingError("SLOT_PAST");
    }

    if (
      selected.some(
        (slot) => slot.status === "tidak-tersedia",
      )
    ) {
      throw new BookingError("SLOT_UNAVAILABLE");
    }

    if (
      selected.some((slot) => slot.status !== "tersedia")
    ) {
      throw new BookingError("SLOT_TAKEN");
    }

    // 5. Hitung harga dari tarif database.
    const { total } = buildBreakdown(slots, hours);

    // 6. Hitung batas pembayaran.
    const batasBayar = paymentDeadlineMs(
      nowMs,
      date,
      hours[0],
      await getSetting("batas_bayar_jam", 24, client),
    );

    // 7. Buat kode pesanan yang unik.
    let kode = newCode();

    while (true) {
      const duplicate = await client.query(
        `SELECT 1
         FROM pesanan
         WHERE kode_pesanan = $1
         LIMIT 1`,
        [kode],
      );

      if (duplicate.rowCount === 0) break;

      kode = newCode();
    }

    // 8. Simpan pesanan.
    const orderResult = await client.query(
      `INSERT INTO pesanan (
         kode_pesanan,
         pengguna_id,
         lapangan_id,
         tanggal_main,
         jam_mulai,
         jam_selesai,
         jumlah_jam,
         total_harga,
         status,
         batas_bayar_pada,
         dibuat_pada
       )
       VALUES (
         $1,
         $2,
         $3,
         $4,
         $5,
         $6,
         $7,
         $8,
         'menunggu_pembayaran',
         $9,
         $10
       )
       RETURNING id::text AS id`,
      [
        kode,
        userId,
        courtDbId,
        date,
        hours[0],
        hours[hours.length - 1] + 1,
        hours.length,
        total,
        new Date(batasBayar),
        new Date(nowMs),
      ],
    );

    const orderId = String(orderResult.rows[0].id);

    // 9. Simpan slot dan harga terkunci.
    for (const slot of selected) {
      await client.query(
        `INSERT INTO slot_pesanan (
           pesanan_id,
           lapangan_id,
           tanggal,
           jam,
           harga_per_jam,
           aktif
         )
         VALUES ($1, $2, $3, $4, $5, TRUE)`,
        [
          orderId,
          courtDbId,
          date,
          slot.hour,
          slot.price,
        ],
      );
    }

    // 10. Simpan riwayat status awal.
    await client.query(
      `INSERT INTO riwayat_status (
         pesanan_id,
         status_lama,
         status_baru,
         diubah_oleh,
         waktu,
         catatan
       )
       VALUES (
         $1,
         NULL,
         'menunggu_pembayaran',
         $2,
         $3,
         $4
       )`,
      [
        orderId,
        userId,
        new Date(nowMs),
        "Pesanan dibuat",
      ],
    );

    await client.query("COMMIT");
    transactionStarted = false;

    return {
      id: orderId,
      kode,
      lapanganId: courtId,
      tanggal: date,
      jam: hours,
      totalHarga: total,
      batasBayarPada: batasBayar,
    };
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error(
          "[createBooking:rollback]",
          rollbackError,
        );
      }
    }

    if (error instanceof BookingError) {
      throw error;
    }

    if (isSlotUniqueViolation(error)) {
      throw new BookingError("SLOT_TAKEN");
    }

    console.error("[createBooking]", error);
    throw new BookingError("INTERNAL");
  } finally {
    client.release();
  }
}
