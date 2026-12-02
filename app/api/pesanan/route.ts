import { NextRequest, NextResponse } from "next/server";
import { BookingError, ERROR_STATUS } from "@/lib/booking-errors";
import type { CreateOrderResponse } from "@/lib/booking-types";
import { createBooking } from "@/lib/server/bookings";
import { getSessionUser } from "@/lib/server/session";

export const dynamic = "force-dynamic";

const reply = (body: CreateOrderResponse, status: number) =>
  NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });

const fail = (error: BookingError) =>
  reply(
    {
      ok: false,
      code: error.code,
      message: error.message,
    },
    ERROR_STATUS[error.code],
  );

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  const host = req.headers.get("host");

  if (origin) {
    try {
      if (!host || new URL(origin).host !== host) {
        return fail(new BookingError("INVALID_INPUT"));
      }
    } catch {
      return fail(new BookingError("INVALID_INPUT"));
    }
  }

  if (
    !req.headers
      .get("content-type")
      ?.toLowerCase()
      .includes("application/json")
  ) {
    return fail(new BookingError("INVALID_INPUT"));
  }

  let body: unknown;

  try {
    body = await req.json();
  } catch {
    return fail(new BookingError("INVALID_INPUT"));
  }

  try {
    const user = await getSessionUser();

    const order = await createBooking(
      body,
      user?.id ?? null,
    );

    return reply(
      {
        ok: true,
        kode: order.kode,
        redirect: `/pesanan/${order.kode}/bayar`,
      },
      201,
    );
  } catch (error) {
    return fail(
      error instanceof BookingError
        ? error
        : new BookingError("INTERNAL"),
    );
  }
}
