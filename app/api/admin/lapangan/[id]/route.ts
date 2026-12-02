import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/server/require-admin";
import {
  AdminCourtError,
  saveAdminCourt,
  setAdminCourtActive,
} from "@/lib/server/admin-courts-write";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = {
  params: {
    id: string;
  };
};

export async function PATCH(
  req: NextRequest,
  { params }: Context
) {
  const access = await requireAdmin();

  if (!access.ok) {
    return NextResponse.json(
      { ok: false, message: access.message },
      {
        status: access.status,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }

  const id = params.id;
  const origin = req.headers.get("origin");
  const host = req.headers.get("host");

  if (origin) {
    try {
      if (!host || new URL(origin).host !== host) {
        return NextResponse.json(
          { ok: false, message: "Permintaan tidak valid." },
          { status: 403 }
        );
      }
    } catch {
      return NextResponse.json(
        { ok: false, message: "Permintaan tidak valid." },
        { status: 403 }
      );
    }
  }

  try {
    const contentType = req.headers.get("content-type") ?? "";

    if (contentType.includes("application/json")) {
      const body: unknown = await req.json();

      if (
        !body ||
        typeof body !== "object" ||
        typeof (body as Record<string, unknown>).aktif !== "boolean"
      ) {
        throw new AdminCourtError("Status lapangan tidak valid.");
      }

      await setAdminCourtActive(
        id,
        (body as { aktif: boolean }).aktif
      );

      return NextResponse.json(
        { ok: true, message: "Status lapangan berhasil diperbarui." },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    if (!contentType.includes("multipart/form-data")) {
      return NextResponse.json(
        { ok: false, message: "Format permintaan tidak valid." },
        { status: 415 }
      );
    }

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

    const court = await saveAdminCourt(payload, id, uploads);

    return NextResponse.json(
      {
        ok: true,
        court,
        message: "Data lapangan berhasil diperbarui.",
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("[PATCH /api/admin/lapangan/[id]]", error);

    const status =
      error instanceof AdminCourtError ? error.status : 500;

    return NextResponse.json(
      {
        ok: false,
        message:
          error instanceof Error
            ? error.message
            : "Perubahan lapangan gagal disimpan.",
      },
      {
        status,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }
}