import { existsSync } from "node:fs";
import { basename, isAbsolute, relative, resolve } from "node:path";
import { pool } from "./postgres";
import type { AdminCourtsData } from "@/lib/mock-admin-courts";
import type { AdminCourt, CourtPhoto } from "@/lib/admin-courts";

type CourtRow = {
  id: string;
  nama: string;
  sport: string;
  deskripsi: string | null;
  alamat: string | null;
  latitude: string | null;
  longitude: string | null;
  aktif: boolean;
};

type PhotoRow = {
  id: string;
  lapangan_id: string;
  berkas: string;
  urutan: number;
  foto_utama: boolean;
};

type FacilityRow = {
  lapangan_id: string;
  nama: string;
};

function photoUrl(berkas: string): string | null {
  const normalized = berkas.replace(/\\/g, "/");
  const publicRoot = resolve(process.cwd(), "public");
  const absolutePath = resolve(publicRoot, normalized);
  const rel = relative(publicRoot, absolutePath);

  if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
    return null;
  }

  return existsSync(absolutePath) ? `/${normalized}` : null;
}

export async function loadAdminCourtsData(): Promise<AdminCourtsData> {
  const [courtResult, sportResult, facilityResult, photoResult, linkResult] =
    await Promise.all([
      pool.query<CourtRow>(`
        SELECT
          l.id::text AS id,
          l.nama,
          jo.nama AS sport,
          l.deskripsi,
          l.alamat,
          l.latitude::text AS latitude,
          l.longitude::text AS longitude,
          l.aktif
        FROM lapangan l
        JOIN jenis_olahraga jo ON jo.id = l.jenis_olahraga_id
        ORDER BY l.id
      `),

      pool.query<{ nama: string }>(`
        SELECT nama FROM jenis_olahraga ORDER BY nama
      `),

      pool.query<{ nama: string }>(`
        SELECT nama FROM fasilitas ORDER BY nama
      `),

      pool.query<PhotoRow>(`
        SELECT
          id::text AS id,
          lapangan_id::text AS lapangan_id,
          berkas,
          urutan,
          foto_utama
        FROM foto_lapangan
        ORDER BY lapangan_id, urutan, id
      `),

      pool.query<FacilityRow>(`
        SELECT
          lf.lapangan_id::text AS lapangan_id,
          f.nama
        FROM lapangan_fasilitas lf
        JOIN fasilitas f ON f.id = lf.fasilitas_id
        ORDER BY f.nama
      `),
    ]);

  const photosByCourt = new Map<string, CourtPhoto[]>();
  const facilitiesByCourt = new Map<string, string[]>();
  const mainPhotoByCourt = new Map<string, string>();

  photoResult.rows.forEach((photo, index) => {
    const current = photosByCourt.get(photo.lapangan_id) ?? [];

    current.push({
      id: photo.id,
      name: basename(photo.berkas),
      url: photoUrl(photo.berkas),
      tone: index % 6,
    });

    photosByCourt.set(photo.lapangan_id, current);

    if (photo.foto_utama) {
      mainPhotoByCourt.set(photo.lapangan_id, photo.id);
    }
  });

  linkResult.rows.forEach((link) => {
    const current = facilitiesByCourt.get(link.lapangan_id) ?? [];
    current.push(link.nama);
    facilitiesByCourt.set(link.lapangan_id, current);
  });

  const courts: AdminCourt[] = courtResult.rows.map((row) => {
    const fotos = photosByCourt.get(row.id) ?? [];

    return {
      id: row.id,
      nama: row.nama,
      sport: row.sport,
      aktif: row.aktif,
      desc: row.deskripsi ?? "",
      alamat: row.alamat ?? "",
      lat: row.latitude ?? "",
      lng: row.longitude ?? "",
      fotos,
      utamaId:
        mainPhotoByCourt.get(row.id) ?? fotos[0]?.id ?? null,
      fac: facilitiesByCourt.get(row.id) ?? [],
    };
  });

  return {
    courts,
    sports: sportResult.rows.map((row) => row.nama),
    facilities: facilityResult.rows.map((row) => row.nama),
  };
}
