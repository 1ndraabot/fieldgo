
import test from "node:test";
import assert from "node:assert/strict";

import { addDays, wibNow } from "../lib/datetime.ts";
import { paymentDeadlineMs } from "../lib/payment-deadline.ts";
import {
  isContiguous,
  toggleHourStrict,
  STRICT_NOT_CONTIGUOUS_MSG,
  RELEASE_END_MSG,
} from "../lib/selection.ts";

const NOW = Date.UTC(2026, 10, 11, 3, 0);
const TODAY = wibNow(NOW).dateISO;

test("tanggal WIB dihitung dengan benar", () => {
  assert.equal(TODAY, "2026-11-11");
  assert.equal(addDays(TODAY, 1), "2026-11-12");
  assert.equal(addDays(TODAY, -1), "2026-11-10");
});

test("tanggal tetap benar ketika melewati akhir bulan", () => {
  assert.equal(addDays("2026-11-30", 1), "2026-12-01");
  assert.equal(addDays("2026-12-01", -1), "2026-11-30");
});

test("jam pemesanan harus berurutan", () => {
  assert.equal(isContiguous([9, 10, 11]), true);
  assert.equal(isContiguous([9, 11]), false);
  assert.equal(isContiguous([9, 10, 12]), false);
});

test("seleksi jam menolak pemilihan yang tidak berurutan", () => {
  let result = toggleHourStrict([], 9);

  assert.deepEqual(result.hours, [9]);

  result = toggleHourStrict(result.hours, 11);

  assert.deepEqual(result.hours, [9]);
  assert.equal(result.error, STRICT_NOT_CONTIGUOUS_MSG);
});

test("seleksi jam berurutan dan pelepasan ujung", () => {
  let result = toggleHourStrict([9], 10);
  result = toggleHourStrict(result.hours, 11);

  assert.deepEqual(result.hours, [9, 10, 11]);

  const middle = toggleHourStrict([9, 10, 11], 10);
  assert.equal(middle.error, RELEASE_END_MSG);

  const end = toggleHourStrict([9, 10, 11], 11);
  assert.deepEqual(end.hours, [9, 10]);
});

test("seleksi dapat diperluas dari ujung rentang", () => {
  const result = toggleHourStrict([9, 10, 11], 8);

  assert.deepEqual(result.hours, [8, 9, 10, 11]);
});

test("batas pembayaran menggunakan waktu yang lebih awal", () => {
  const created = Date.UTC(2026, 10, 11, 13, 0);

  // Jam main besok pukul 08.00 WIB.
  assert.equal(
    paymentDeadlineMs(created, "2026-11-12", 8),
    Date.UTC(2026, 10, 12, 1, 0),
  );

  // Jam main masih jauh, sehingga batasnya 24 jam.
  assert.equal(
    paymentDeadlineMs(created, "2026-11-20", 8),
    created + 24 * 60 * 60 * 1000,
  );
});
