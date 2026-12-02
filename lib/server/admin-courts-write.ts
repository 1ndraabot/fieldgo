import { mkdir, unlink, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { basename, relative, resolve, sep } from "node:path";
import { pool } from "./postgres";
import { loadAdminCourtsData } from "./admin-courts";
import { parseCoordinate } from "@/lib/admin-courts";
import { sniffImage } from "@/lib/image-file";
import type { AdminCourt } from "@/lib/admin-courts";

type PhotoInput = { id: string; name: string };

type CourtInput = {
  nama: string;
  sport: string;
  aktif: boolean;
  desc: string;
  alamat: string;
  lat: string;
  lng: string;
  fotos: PhotoInput[];
  utamaId: string | null;
  fac: string[];
};

export class AdminCourtError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
    this.name = "AdminCourtError";
  }
}

const MIME: Record<string, { mime: string; ext: string }> = {
  jpeg: { mime: "image/jpeg", ext: "jpg" },
  png: { mime: "image/png", ext: "png" },
  webp: { mime: "image/webp", ext: "webp" },
  gif: { mime: "image/gif", ext: "gif" },
};

function parseInput(value: unknown): CourtInput {
  if (!value || typeof value !== "object") {
    throw new AdminCourtError("Data lapangan tidak valid.");
  }

  const v = value as Record<string, unknown>;
  const nama = typeof v.nama === "string" ? v.nama.trim() : "";
  const sport = typeof v.sport === "string" ? v.sport.trim() : "";
  const desc = typeof v.desc === "string" ? v.desc.trim() : "";
  const alamat = typeof v.alamat === "string" ? v.alamat.trim() : "";
  const lat = typeof v.lat === "string" ? v.lat : "";
  const lng = typeof v.lng === "string" ? v.lng : "";

  if (!nama || !sport || !desc || !alamat) {
    throw new AdminCourtError("Nama, olahraga, deskripsi, dan alamat wajib diisi.");
  }

  const latitude = parseCoordinate(lat, "lat");
  const longitude = parseCoordinate(lng, "lng");

  if (!latitude.ok || !longitude.ok) {
    throw new AdminCourtError("Koordinat latitude atau longitude tidak valid.");
  }

  if (!Array.isArray(v.fotos) || v.fotos.length === 0) {
    throw new AdminCourtError("Unggah minimal satu foto lapangan.");
  }

  const fotos = v.fotos.map((item): PhotoInput => {
    if (!item || typeof item !== "object") {
      throw new AdminCourtError("Data foto tidak valid.");
    }

    const photo = item as Record<string, unknown>;

    if (typeof photo.id !== "string" || typeof photo.name !== "string") {
      throw new AdminCourtError("Identitas foto tidak valid.");
    }

    return { id: photo.id, name: photo.name };
  });

  if (new Set(fotos.map((photo) => photo.id)).size !== fotos.length) {
    throw new AdminCourtError("Terdapat foto yang tercatat lebih dari satu kali.");
  }

  const utamaId = typeof v.utamaId === "string" ? v.utamaId : null;

  if (!utamaId || !fotos.some((photo) => photo.id === utamaId)) {
    throw new AdminCourtError("Pilih foto utama lapangan.");
  }

  if (!Array.isArray(v.fac) || !v.fac.every((item) => typeof item === "string")) {
    throw new AdminCourtError("Daftar fasilitas tidak valid.");
  }

  if (v.fac.length !== new Set(v.fac).size) {
    throw new AdminCourtError("Terdapat fasilitas duplikat.");
  }

  return {
    nama,
    sport,
    desc,
    alamat,
    lat: String(latitude.value),
    lng: String(longitude.value),
    aktif: typeof v.aktif === "boolean" ? v.aktif : true,
    fotos,
    utamaId,
    fac: v.fac,
  };
}

function publicFilePath(relativePath: string): string | null {
  const root = resolve(process.cwd(), "public");
  const target = resolve(root, relativePath.replace(/\\/g, "/"));
  const rel = relative(root, target);

  if (!rel || rel.startsWith("..") || rel.includes(`..${sep}`)) {
    return null;
  }

  return target;
}

async function removePublicFile(relativePath: string) {
  const target = publicFilePath(relativePath);
  if (!target) return;

  try {
    await unlink(target);
  } catch {
    // File lama mungkin berada di penyimpanan lain atau sudah tidak ada.
  }
}

export async function saveAdminCourt(
  raw: unknown,
  existingId: string | null,
  uploads: Map<string, File>,
): Promise<AdminCourt> {
  const input = parseInput(raw);

  if (existingId !== null && !/^[1-9]\d*$/.test(existingId)) {
    throw new AdminCourtError("ID lapangan tidak valid.");
  }

  const client = await pool.connect();
  const createdFiles: string[] = [];
  const removedFiles: string[] = [];
  let transaction = false;

  try {
    await client.query("BEGIN");
    transaction = true;

    const sportResult = await client.query(
      `SELECT id::text AS id
       FROM jenis_olahraga
       WHERE nama = $1
       LIMIT 1`,
      [input.sport],
    );

    if (!sportResult.rowCount) {
      throw new AdminCourtError("Jenis olahraga tidak ditemukan.", 422);
    }

    let courtId: string;

    if (existingId) {
      const current = await client.query(
        `SELECT id::text AS id
         FROM lapangan
         WHERE id = $1
         FOR UPDATE`,
        [existingId],
      );

      if (!current.rowCount) {
        throw new AdminCourtError("Lapangan tidak ditemukan.", 404);
      }

      courtId = existingId;

      await client.query(
        `UPDATE lapangan
         SET nama = $1,
             jenis_olahraga_id = $2,
             deskripsi = $3,
             alamat = $4,
             latitude = $5,
             longitude = $6,
             aktif = $7
         WHERE id = $8`,
        [
          input.nama,
          sportResult.rows[0].id,
          input.desc,
          input.alamat,
          input.lat,
          input.lng,
          input.aktif,
          courtId,
        ],
      );
    } else {
      const inserted = await client.query(
        `INSERT INTO lapangan
          (jenis_olahraga_id, nama, deskripsi, alamat, latitude, longitude, aktif)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE)
         RETURNING id::text AS id`,
        [
          sportResult.rows[0].id,
          input.nama,
          input.desc,
          input.alamat,
          input.lat,
          input.lng,
        ],
      );

      courtId = inserted.rows[0].id;
    }

    const facilityResult = await client.query(
      `SELECT id::text AS id, nama
       FROM fasilitas
       WHERE nama = ANY($1::text[])`,
      [input.fac],
    );

    if (facilityResult.rowCount !== input.fac.length) {
      throw new AdminCourtError("Ada fasilitas yang tidak ditemukan.", 422);
    }

    await client.query(
      "DELETE FROM lapangan_fasilitas WHERE lapangan_id = $1",
      [courtId],
    );

    for (const facility of facilityResult.rows) {
      await client.query(
        `INSERT INTO lapangan_fasilitas (lapangan_id, fasilitas_id)
         VALUES ($1, $2)`,
        [courtId, facility.id],
      );
    }

    const previous = await client.query(
      `SELECT id::text AS id, berkas
       FROM foto_lapangan
       WHERE lapangan_id = $1
       ORDER BY urutan, id`,
      [courtId],
    );

    const previousById = new Map(
      previous.rows.map((photo) => [photo.id, photo.berkas]),
    );

    const retainedIds = new Set<string>();
    const resolvedPhotoIds = new Map<string, string>();

    await client.query(
      "UPDATE foto_lapangan SET foto_utama = FALSE WHERE lapangan_id = $1",
      [courtId],
    );

    for (let index = 0; index < input.fotos.length; index++) {
      const photo = input.fotos[index];

      if (/^[1-9]\d*$/.test(photo.id)) {
        if (!previousById.has(photo.id)) {
          throw new AdminCourtError("Foto tidak ditemukan pada lapangan ini.", 422);
        }

        await client.query(
          `UPDATE foto_lapangan
           SET urutan = $1
           WHERE id = $2 AND lapangan_id = $3`,
          [index, photo.id, courtId],
        );

        retainedIds.add(photo.id);
        resolvedPhotoIds.set(photo.id, photo.id);
        continue;
      }

      const file = uploads.get(photo.id);

      if (!file || file.size <= 0 || file.size > 2147483647) {
        throw new AdminCourtError(`Berkas foto "${photo.name}" tidak tersedia atau tidak valid.`);
      }

      const bytes = Buffer.from(await file.arrayBuffer());
      const family = sniffImage(new Uint8Array(bytes));
      const format = family ? MIME[family] : null;

      if (!format || (file.type && file.type !== format.mime)) {
        throw new AdminCourtError(`Format foto "${photo.name}" tidak valid.`);
      }

      const folder = resolve(process.cwd(), "public", "lapangan", courtId);
      await mkdir(folder, { recursive: true });

      const filename = `${randomUUID()}.${format.ext}`;
      const relativePath = `lapangan/${courtId}/${filename}`;
      const absolutePath = resolve(folder, filename);

      await writeFile(absolutePath, bytes, { flag: "wx" });
      createdFiles.push(absolutePath);

      const insertedPhoto = await client.query(
        `INSERT INTO foto_lapangan
          (lapangan_id, berkas, tipe_berkas, ukuran_berkas, urutan, foto_utama)
         VALUES ($1, $2, $3, $4, $5, FALSE)
         RETURNING id::text AS id`,
        [courtId, relativePath, format.mime, bytes.length, index],
      );

      const newId = insertedPhoto.rows[0].id;
      retainedIds.add(newId);
      resolvedPhotoIds.set(photo.id, newId);
    }

    const removed = previous.rows.filter(
      (photo) => !retainedIds.has(photo.id),
    );

    if (removed.length) {
      await client.query(
        `DELETE FROM foto_lapangan
         WHERE lapangan_id = $1 AND id = ANY($2::bigint[])`,
        [courtId, removed.map((photo) => photo.id)],
      );

      removedFiles.push(...removed.map((photo) => photo.berkas));
    }

    const mainPhotoId = resolvedPhotoIds.get(input.utamaId);

    if (!mainPhotoId) {
      throw new AdminCourtError("Foto utama tidak valid.");
    }

    await client.query(
      `UPDATE foto_lapangan
       SET foto_utama = TRUE
       WHERE id = $1 AND lapangan_id = $2`,
      [mainPhotoId, courtId],
    );

    await client.query("COMMIT");
    transaction = false;

    for (const file of removedFiles) {
      await removePublicFile(file);
    }

    const data = await loadAdminCourtsData();
    const saved = data.courts.find((court) => court.id === courtId);

    if (saved) return saved;

    throw new AdminCourtError(
      "Data tersimpan, tetapi data terbaru gagal dimuat. Muat ulang halaman.",
      500,
    );
  } catch (error) {
    if (transaction) {
      await client.query("ROLLBACK");
    }

    for (const file of createdFiles) {
      try {
        await unlink(file);
      } catch {
        // Abaikan file yang sudah tidak ada.
      }
    }

    if (error instanceof AdminCourtError) throw error;

    if ((error as { code?: string })?.code === "23505") {
      throw new AdminCourtError("Data dengan nama tersebut sudah tersedia.", 409);
    }

    console.error("[saveAdminCourt]", error);
    throw new AdminCourtError("Perubahan lapangan gagal disimpan.", 500);
  } finally {
    client.release();
  }
}

export async function setAdminCourtActive(id: string, aktif: boolean) {
  if (!/^[1-9]\d*$/.test(id)) {
    throw new AdminCourtError("ID lapangan tidak valid.");
  }

  const result = await pool.query(
    `UPDATE lapangan
     SET aktif = $1
     WHERE id = $2
     RETURNING id::text AS id`,
    [aktif, id],
  );

  if (!result.rowCount) {
    throw new AdminCourtError("Lapangan tidak ditemukan.", 404);
  }
}

export async function addAdminCatalogName(
  kind: "jenis-olahraga" | "fasilitas",
  rawName: string,
) {
  const name = rawName.trim().replace(/\s+/g, " ");

  if (!name || name.length > 120) {
    throw new AdminCourtError("Nama wajib diisi dan maksimal 120 karakter.");
  }

  const table =
    kind === "jenis-olahraga" ? "jenis_olahraga" : "fasilitas";

  const existing = await pool.query(
    `SELECT nama FROM ${table} WHERE lower(nama) = lower($1) LIMIT 1`,
    [name],
  );

  if (existing.rowCount) {
    throw new AdminCourtError("Nama tersebut sudah tersedia.", 409);
  }

  try {
    const result = await pool.query(
      `INSERT INTO ${table} (nama)
       VALUES ($1)
       RETURNING nama`,
      [name],
    );

    return result.rows[0].nama as string;
  } catch (error) {
    if ((error as { code?: string })?.code === "23505") {
      throw new AdminCourtError("Nama tersebut sudah tersedia.", 409);
    }
    throw error;
  }
}
