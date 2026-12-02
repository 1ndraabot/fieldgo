import nextEnv from "@next/env";
import { Pool } from "pg";

const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL tidak ditemukan.");
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 1,
  connectionTimeoutMillis: 5000,
});

function inspectFormat(value) {
  const raw = String(value);
  const parts = raw.split(/[$:|.,~]/);

  const delimiters = ["$", ":", "|", ".", ",", "~"]
    .filter((separator) => raw.includes(separator));

  const looksLikeScrypt =
    /^\$?scrypt[$:]?/i.test(raw);

  const encoding = /^[0-9a-f]+$/i.test(raw)
    ? "hex"
    : /^[A-Za-z0-9+/=_-]+$/.test(raw)
      ? "base64-like"
      : "mixed/custom";

  return {
    scheme: looksLikeScrypt ? "Scrypt" : "custom/unknown",
    totalLength: raw.length,
    delimiters: delimiters.join(" ") || "none",
    segmentCount: parts.length,
    segmentLengths: parts.map((part) => part.length),
    encoding,
  };
}

try {
  const result = await pool.query(
    `SELECT kata_sandi
     FROM pengguna
     WHERE kata_sandi IS NOT NULL
     ORDER BY id`
  );

  const groups = new Map();

  for (const row of result.rows) {
    const info = inspectFormat(row.kata_sandi);
    const key = JSON.stringify(info);
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }

  console.log("Pola penyimpanan password (tanpa menampilkan hash):");

  for (const [key, count] of groups) {
    console.log({
      ...JSON.parse(key),
      jumlahPengguna: count,
    });
  }
} catch (error) {
  console.error("Pemeriksaan gagal:", error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
