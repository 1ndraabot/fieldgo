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
  const raw = String(value ?? "");
  const parts = raw.split(/[$:|]/);

  let scheme = "custom/unknown";
  let parameters = "tidak tercantum";

  if (raw.toLowerCase().startsWith("$scrypt$")) {
    scheme = "Scrypt PHC-like";

    const matches = raw.match(/(?:N|ln|r|p)=\d+/gi);
    parameters = matches?.join(", ") ?? "tidak tercantum";

  } else if (parts[0]?.toLowerCase() === "scrypt") {
    scheme = "Scrypt custom";

    const numbers = parts.slice(1, 4);

    parameters = numbers.every((item) => /^\d+$/.test(item))
      ? numbers.join(", ")
      : "perlu identifikasi";

  } else if (/^[0-9a-f]+:[0-9a-f]+$/i.test(raw)) {
    scheme = "salt:hash (hex)";

  } else if (/^[A-Za-z0-9+/]+=*:[A-Za-z0-9+/]+=*$/.test(raw)) {
    scheme = "salt:hash (base64)";
  }

  return {
    scheme,
    totalLength: raw.length,
    parameters,
    segmentLengths: parts.map((part) => part.length),
  };
}

try {
  const result = await pool.query(
    `SELECT kata_sandi
     FROM pengguna
     WHERE kata_sandi IS NOT NULL
     ORDER BY id
     LIMIT 20`
  );

  const groups = new Map();

  for (const row of result.rows) {
    const info = inspectFormat(row.kata_sandi);
    const key = JSON.stringify(info);

    groups.set(key, (groups.get(key) ?? 0) + 1);
  }

  console.log(
    "Hasil pemeriksaan format password (tanpa hash dan salt):"
  );

  for (const [key, count] of groups) {
    console.log({
      ...JSON.parse(key),
      jumlahPengguna: count,
    });
  }

} catch (error) {
  const message = error instanceof Error
    ? error.message
    : String(error);

  console.error("Pemeriksaan gagal:", message);
  process.exitCode = 1;

} finally {
  await pool.end();
}
