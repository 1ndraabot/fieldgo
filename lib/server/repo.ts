
import type { Pool, PoolClient } from "pg";
import { pool } from "./postgres";

import {
  computeSlots,
  type DayAvailability,
  type SlotInfo,
} from "../availability";
import {
  getCourtDetail,
  type CourtDetail,
  type DayHours,
  type Tariff,
} from "../court-detail";
import { addDays } from "../datetime";
import type { Blackout, Occupancy } from "../mock-availability";
import type { CourtOption } from "../booking-types";

type Queryable = Pool | PoolClient;

type CourtRow = {
  id: string;
  nama: string;
  jenis_olahraga: string;
  aktif: boolean;
};

function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

async function getCourtRows(db: Queryable = pool): Promise<CourtRow[]> {
  const result = await db.query<CourtRow>(
    `SELECT
       l.id::text AS id,
       l.nama,
       jo.nama AS jenis_olahraga,
       l.aktif
     FROM lapangan l
     JOIN jenis_olahraga jo
       ON jo.id = l.jenis_olahraga_id
     ORDER BY l.id`,
  );

  return result.rows;
}

async function findCourt(
  courtId: string,
  db: Queryable = pool,
): Promise<CourtRow | null> {
  const rows = await getCourtRows(db);

  return (
    rows.find(
      (row) =>
        slugify(row.nama) === courtId ||
        row.id === courtId,
    ) ?? null
  );
}

/**
 * Mengubah slug frontend menjadi ID BIGINT PostgreSQL.
 * ID dikembalikan sebagai string agar tidak kehilangan presisi.
 */
export async function getCourtDatabaseId(
  courtId: string,
  db: Queryable = pool,
): Promise<string | null> {
  const court = await findCourt(courtId, db);
  return court?.id ?? null;
}

/** Mengambil pengaturan numerik dari PostgreSQL. */
export async function getSetting(
  name: string,
  fallback: number,
  db: Queryable = pool,
): Promise<number> {
  const result = await db.query(
    `SELECT nilai
     FROM pengaturan
     WHERE kunci = $1
     LIMIT 1`,
    [name],
  );

  const value = result.rows[0]?.nilai;
  const parsed = Number(value);

  return Number.isFinite(parsed) && parsed > 0
    ? parsed
    : fallback;
}

/** Daftar lapangan aktif. ID yang dikirim ke frontend tetap slug. */
export async function listActiveCourts(
  db: Queryable = pool,
): Promise<CourtOption[]> {
  const rows = await getCourtRows(db);

  return rows
    .filter((row) => row.aktif)
    .map((row) => ({
      id: slugify(row.nama),
      name: row.nama,
      sport: row.jenis_olahraga,
    }));
}

/**
 * Detail lapangan, tarif, dan jam operasional
 * diambil dari PostgreSQL.
 */
export async function loadCourtDetail(
  courtId: string,
  db: Queryable = pool,
): Promise<CourtDetail | null> {
  // Data statis hanya digunakan untuk informasi tampilan.
  const base = getCourtDetail(courtId);
  const row = await findCourt(courtId, db);

  if (!base || !row) return null;

  const tariffResult = await db.query(
    `SELECT
      tipe_hari,
      jam_mulai,
      jam_selesai,
      harga_per_jam
    FROM tarif
    WHERE lapangan_id = $1
    ORDER BY tipe_hari, jam_mulai`,
    [row.id],
  );

  const tariffs: Tariff[] = tariffResult.rows.map((t) => ({
    tipe: t.tipe_hari as Tariff["tipe"],
    mulai: Number(t.jam_mulai),
    selesai: Number(t.jam_selesai),
    harga: Number(t.harga_per_jam),
  }));

  const hours: DayHours[] = Array.from(
    { length: 7 },
    () => ({
      buka: 6,
      tutup: 24,
      open: false,
    }),
  );

  const hoursResult = await db.query(
    `SELECT hari, jam_buka, jam_tutup, buka
     FROM jam_operasional
     WHERE lapangan_id = $1`,
    [row.id],
  );

  for (const h of hoursResult.rows) {
    // PostgreSQL: Senin=1 sampai Minggu=7.
    // JavaScript: Minggu=0 sampai Sabtu=6.
    const index = Number(h.hari) % 7;

    hours[index] = {
      buka: Number(h.jam_buka),
      tutup: Number(h.jam_tutup),
      open: h.buka === true,
    };
  }

  return {
    ...base,
    id: courtId,
    name: row.nama,
    sport: row.jenis_olahraga,
    active: row.aktif,
    tariffs,
    hours,
  };
}

/** Mengambil jadwal yang diblokir. */
async function loadBlackouts(
  dbCourtId: string,
  db: Queryable,
): Promise<Blackout[]> {
  const result = await db.query(
    `SELECT
       tanggal_mulai,
       tanggal_selesai,
       jam_mulai,
       jam_selesai
     FROM blokir_jadwal
     WHERE lapangan_id = $1`,
    [dbCourtId],
  );

  return result.rows.map((b) => ({
    from: String(b.tanggal_mulai).slice(0, 10),
    to: String(b.tanggal_selesai).slice(0, 10),
    ...(b.jam_mulai != null && b.jam_selesai != null
      ? {
          fromHour: Number(b.jam_mulai),
          toHour: Number(b.jam_selesai),
        }
      : {}),
  }));
}

/**
 * Status slot berdasarkan pesanan aktif.
 * Informasi pemilik pesanan tidak ikut diambil.
 */
export async function loadOccupancy(
  courtId: string,
  fromISO: string,
  toISO: string,
  nowMs: number,
  db: Queryable = pool,
): Promise<Record<string, Record<number, Occupancy>>> {
  const court = await findCourt(courtId, db);

  if (!court) return {};

  const result = await db.query(
    `SELECT
       s.tanggal::text AS tanggal,
       s.jam,
       p.status::text AS status,
       p.batas_bayar_pada
     FROM slot_pesanan s
     JOIN pesanan p
       ON p.id = s.pesanan_id
     WHERE s.lapangan_id = $1
       AND s.aktif = TRUE
       AND s.tanggal BETWEEN $2::date AND $3::date`,
    [court.id, fromISO, toISO],
  );

  const out: Record<string, Record<number, Occupancy>> = {};

  for (const row of result.rows) {
    const status = String(row.status);
    let occupancy: Occupancy | null = null;

    if (
      status === "terkonfirmasi" ||
      status === "pengajuan_pembatalan" ||
      status === "selesai"
    ) {
      occupancy = "terisi";
    } else if (status === "menunggu_verifikasi") {
      occupancy = "ditahan";
    } else if (
      status === "menunggu_pembayaran" &&
      row.batas_bayar_pada !== null &&
      new Date(row.batas_bayar_pada).getTime() > nowMs
    ) {
      occupancy = "ditahan";
    }

    if (occupancy) {
      (out[row.tanggal] ??= {})[Number(row.jam)] = occupancy;
    }
  }

  return out;
}

/** Mengambil ketersediaan dalam rentang beberapa hari. */
export async function loadAvailabilityRange(
  courtId: string,
  fromISO: string,
  days: number,
  nowMs: number,
  db: Queryable = pool,
) {
  const court = await findCourt(courtId, db);

  if (!court) {
    return {
      occupancy: {},
      blackouts: [] as Blackout[],
    };
  }

  const [occupancy, blackouts] = await Promise.all([
    loadOccupancy(
      courtId,
      fromISO,
      addDays(fromISO, days - 1),
      nowMs,
      db,
    ),
    loadBlackouts(court.id, db),
  ]);

  return { occupancy, blackouts };
}

/** Mengambil ketersediaan untuk satu tanggal. */
export async function loadDayAvailability(
  courtId: string,
  dateISO: string,
  nowMs: number,
  db: Queryable = pool,
): Promise<DayAvailability> {
  const court = await findCourt(courtId, db);

  if (!court) {
    return {
      occupancy: {},
      blackouts: [],
    };
  }

  const [allOccupancy, blackouts] = await Promise.all([
    loadOccupancy(
      courtId,
      dateISO,
      dateISO,
      nowMs,
      db,
    ),
    loadBlackouts(court.id, db),
  ]);

  return {
    occupancy: allOccupancy[dateISO] ?? {},
    blackouts,
  };
}

/** Menghitung slot satu tanggal berdasarkan data PostgreSQL. */
export async function getDaySlots(
  courtId: string,
  dateISO: string,
  nowMs: number,
  db: Queryable = pool,
): Promise<SlotInfo[] | null> {
  const court = await loadCourtDetail(courtId, db);

  if (!court) return null;

  const availability = await loadDayAvailability(
    courtId,
    dateISO,
    nowMs,
    db,
  );

  return computeSlots(court, dateISO, nowMs, availability);
}

/**
 * Melepaskan pesanan menunggu pembayaran yang sudah melewati batas.
 * Wajib dipanggil di dalam transaksi PostgreSQL.
 */
export async function expireOverdue(
  nowMs: number,
  db: Queryable,
): Promise<void> {
  const overdue = await db.query(
    `SELECT id::text AS id
     FROM pesanan
     WHERE status = 'menunggu_pembayaran'
       AND batas_bayar_pada <= $1
     FOR UPDATE`,
    [new Date(nowMs)],
  );

  for (const order of overdue.rows) {
    await db.query(
      `UPDATE pesanan
       SET status = 'kedaluwarsa'
       WHERE id = $1`,
      [order.id],
    );

    await db.query(
      `UPDATE slot_pesanan
       SET aktif = FALSE
       WHERE pesanan_id = $1`,
      [order.id],
    );

    await db.query(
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
         'menunggu_pembayaran',
         'kedaluwarsa',
         NULL,
         $2,
         $3
       )`,
      [
        order.id,
        new Date(nowMs),
        "Lewat batas bayar",
      ],
    );
  }
}
