import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/server/postgres";
import { verifyPassword } from "@/lib/server/password";
import {
  SESSION_COOKIE,
  SESSION_MAX_AGE,
  signSession,
} from "@/lib/server/session";

export const dynamic = "force-dynamic";

const noStore = {
  "Cache-Control": "no-store",
};

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  const host = req.headers.get("host");

  if (origin && (!host || new URL(origin).host !== host)) {
    return NextResponse.json(
      { ok: false, message: "Permintaan tidak valid." },
      { status: 403, headers: noStore },
    );
  }

  if (!req.headers.get("content-type")?.includes("application/json")) {
    return NextResponse.json(
      { ok: false, message: "Format permintaan tidak valid." },
      { status: 415, headers: noStore },
    );
  }

  try {
    const body: unknown = await req.json();

    if (typeof body !== "object" || body === null) {
      return NextResponse.json(
        { ok: false, message: "Data login tidak valid." },
        { status: 400, headers: noStore },
      );
    }

    const input = body as Record<string, unknown>;

    const email =
      typeof input.email === "string"
        ? input.email.trim().toLowerCase()
        : "";

    const password =
      typeof input.password === "string"
        ? input.password
        : "";

    if (
      !email ||
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      !password ||
      password.length > 1024
    ) {
      return NextResponse.json(
        { ok: false, message: "Email atau kata sandi tidak valid." },
        { status: 400, headers: noStore },
      );
    }

    const result = await pool.query(
      `SELECT
         id::text AS id,
         kata_sandi
       FROM pengguna
       WHERE lower(email) = $1
         AND peran = 'admin'
         AND dinonaktifkan_pada IS NULL
       LIMIT 1`,
      [email],
    );

    const admin = result.rows[0];

    const valid = admin
      ? await verifyPassword(password, admin.kata_sandi)
      : false;

    if (!valid) {
      return NextResponse.json(
        {
          ok: false,
          message: "Email atau kata sandi tidak cocok.",
        },
        { status: 401, headers: noStore },
      );
    }

    const response = NextResponse.json(
      {
        ok: true,
        redirect: "/admin/pesanan",
      },
      { headers: noStore },
    );

    response.cookies.set(
      SESSION_COOKIE,
      signSession(String(admin.id)),
      {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: SESSION_MAX_AGE,
        secure: process.env.NODE_ENV === "production",
      },
    );

    return response;
  } catch (error) {
    console.error("[POST /api/auth/admin/login]", error);

    return NextResponse.json(
      {
        ok: false,
        message: "Login belum dapat diproses. Silakan coba lagi.",
      },
      { status: 500, headers: noStore },
    );
  }
}
