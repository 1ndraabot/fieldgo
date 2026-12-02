import { pool } from "@/lib/server/postgres";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const result = await pool.query(
      "SELECT NOW() AS server_time"
    );

    return Response.json({
      success: true,
      message: "PostgreSQL berhasil terhubung.",
      serverTime: result.rows[0].server_time,
    });
  } catch (error) {
    console.error("PostgreSQL connection failed:", error);

    return Response.json(
      {
        success: false,
        message: "Koneksi PostgreSQL gagal.",
      },
      { status: 500 }
    );
  }
}