import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/server/require-admin";
import {
  AdminCourtError,
  saveAdminCourt,
} from "@/lib/server/admin-courts-write";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const access = await requireAdmin();

  if (!access.ok) {
    return NextResponse.json(
      { ok: false, message: access.message },
      { status: access.status },
    );
  }

  const origin = req.headers.get("origin");
  const host = req.headers.get("host");

  if (origin) {
    try {
      if (!host || new URL(origin).host !== host) {
        return NextResponse.json(
          { ok: false, message: "Permintaan tidak valid." },
          { status: 403 },
        );
      }
    } catch {
      return NextResponse.json(
        { ok: false, message: "Permintaan tidak valid." },
        { status: 403 },
      );
    }
  }

  if (!req.headers.get("content-type")?.includes("multipart/form-data")) {
    return NextResponse.json(
      { ok: false, message: "Format permintaan tidak valid." },
      { status: 415 },
    );
  }

  try {
    const form = await req.formData();
    const raw = form.get("payload");

    if (typeof raw !== "string") {
      throw new AdminCourtError("Data lapangan tidak ditemukan.");
    }

    let payload: unknown;

    try {
      payload = JSON.parse(raw);
    } catch {
      throw new AdminCourtError("Data lapangan bukan JSON yang valid.");
    }

    const uploads = new Map<string, File>();

    for (const [key, value] of form.entries()) {
      if (key.startsWith("file:") && value instanceof File) {
        uploads.set(key.slice(5), value);
      }
    }

    const court = await saveAdminCourt(payload, null, uploads);

    return NextResponse.json({ ok: true, court }, {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("[POST /api/admin/lapangan]", error);

    const status =
      error instanceof AdminCourtError ? error.status : 500;

    return NextResponse.json(
      {
        ok: false,
        message:
          error instanceof Error
            ? error.message
            : "Lapangan gagal disimpan.",
      },
      { status, headers: { "Cache-Control": "no-store" } },
    );
  }
}
