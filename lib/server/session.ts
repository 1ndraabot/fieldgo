
import { cookies } from "next/headers";
import { createHmac, timingSafeEqual } from "node:crypto";
import { pool } from "./postgres";

export const SESSION_COOKIE = "gh_session";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 7;

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  verified: boolean;
  role: "admin" | "penyewa";
};

function secret(): string {
  const value = process.env.SESSION_SECRET;

  if (value) return value;

  if (process.env.NODE_ENV === "production") {
    throw new Error("SESSION_SECRET wajib diisi di produksi.");
  }

  return "dev-only-secret-ganti-di-produksi";
}

const mac = (id: string) =>
  createHmac("sha256", secret())
    .update(id)
    .digest("base64url");

export function signSession(userId: string | number): string {
  const id = String(userId);

  if (!/^\d+$/.test(id)) {
    throw new Error("ID pengguna tidak valid.");
  }

  return `${id}.${mac(id)}`;
}

function verify(value: string | undefined): string | null {
  if (!value) return null;

  const parts = value.split(".");
  if (parts.length !== 2) return null;

  const [id, signature] = parts;

  if (!id || !signature || !/^\d+$/.test(id)) {
    return null;
  }

  const actual = Buffer.from(signature);
  const expected = Buffer.from(mac(id));

  if (
    actual.length !== expected.length ||
    !timingSafeEqual(actual, expected)
  ) {
    return null;
  }

  return id;
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const id = verify(cookies().get(SESSION_COOKIE)?.value);

  if (id === null) return null;

  const result = await pool.query(
    `SELECT
       id::text AS id,
       nama,
       email,
       email_terverifikasi_pada,
       dinonaktifkan_pada,
       peran::text AS peran
     FROM pengguna
     WHERE id = $1
     LIMIT 1`,
    [id],
  );

  const user = result.rows[0];

  if (!user || user.dinonaktifkan_pada !== null) {
    return null;
  }

  if (user.peran !== "admin" && user.peran !== "penyewa") {
    return null;
  }

  return {
    id: String(user.id),
    name: String(user.nama),
    email: String(user.email),
    verified: user.email_terverifikasi_pada !== null,
    role: user.peran,
  };
}
