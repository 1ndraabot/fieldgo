
import {
  scrypt as scryptCallback,
  timingSafeEqual,
} from "node:crypto";

function parseNumber(
  value: string,
  type: "N" | "r" | "p",
): number | null {
  if (type === "N") {
    // Mendukung format ln=14 yang berarti N = 2^14.
    const logMatch = value.match(/^ln=(\d+)$/i);

    if (logMatch) {
      const exponent = Number(logMatch[1]);
      return Number.isInteger(exponent) ? 2 ** exponent : null;
    }

    const match = value.match(/^(?:N=)?(\d+)$/i);
    return match ? Number(match[1]) : null;
  }

  const match = value.match(
    type === "r" ? /^(?:r=)?(\d+)$/i : /^(?:p=)?(\d+)$/i,
  );

  return match ? Number(match[1]) : null;
}

function decodeBase64(value: string): Buffer | null {
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(value)) {
    return null;
  }

  const normalized = value
    .replace(/-/g, "+")
    .replace(/_/g, "/");

  const decoded = Buffer.from(normalized, "base64");

  const originalCanonical = normalized.replace(/=+$/, "");
  const decodedCanonical = decoded.toString("base64").replace(/=+$/, "");

  return originalCanonical === decodedCanonical
    ? decoded
    : null;
}

function deriveKey(
  password: string,
  salt: Buffer,
  keyLength: number,
  N: number,
  r: number,
  p: number,
): Promise<Buffer> {
  const requiredMemory = 128 * N * r + 256 * r * p + 1024 * 1024;

  return new Promise((resolve, reject) => {
    scryptCallback(
      password,
      salt,
      keyLength,
      {
        N,
        r,
        p,
        maxmem: Math.max(32 * 1024 * 1024, requiredMemory),
      },
      (error, derivedKey) => {
        if (error) return reject(error);
        resolve(derivedKey);
      },
    );
  });
}

/**
 * Format yang didukung:
 * scrypt$N$r$p$salt_base64$hash_base64
 *
 * Parameter dibaca dari hash tersimpan.
 */
export async function verifyPassword(
  password: string,
  storedHash: string,
): Promise<boolean> {
  try {
    if (!password || typeof storedHash !== "string") {
      return false;
    }

    const parts = storedHash.split("$");

    if (parts.length !== 6 || parts[0].toLowerCase() !== "scrypt") {
      return false;
    }

    const N = parseNumber(parts[1], "N");
    const r = parseNumber(parts[2], "r");
    const p = parseNumber(parts[3], "p");

    if (
      N === null ||
      r === null ||
      p === null ||
      !Number.isInteger(N) ||
      N < 1024 ||
      N > 2 ** 18 ||
      (N & (N - 1)) !== 0 ||
      !Number.isInteger(r) ||
      r < 1 ||
      r > 16 ||
      !Number.isInteger(p) ||
      p < 1 ||
      p > 8
    ) {
      return false;
    }

    const salt = decodeBase64(parts[4]);
    const expected = decodeBase64(parts[5]);

    if (
      !salt ||
      !expected ||
      salt.length < 8 ||
      salt.length > 64 ||
      expected.length < 16 ||
      expected.length > 128
    ) {
      return false;
    }

    const actual = await deriveKey(
      password,
      salt,
      expected.length,
      N,
      r,
      p,
    );

    return (
      actual.length === expected.length &&
      timingSafeEqual(actual, expected)
    );
  } catch (error) {
    console.error("[verifyPassword]", error);
    return false;
  }
}

