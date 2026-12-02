
import { BookingError } from "../lib/booking-errors.ts";
import { createBooking } from "../lib/server/bookings.ts";

async function main() {
  const [
    tanggal,
    userId,
    lapangan = "futsal-arena-a",
    jamText = "6",
  ] = process.argv.slice(2);

  if (!tanggal || !userId) {
    console.error(
      "Penggunaan: race-child.ts <tanggal> <userId> [lapangan] [jam]",
    );
    process.exitCode = 2;
    return;
  }

  const jam = Number(jamText);

  if (!Number.isInteger(jam) || jam < 6 || jam > 23) {
    console.error("Jam tidak valid.");
    process.exitCode = 2;
    return;
  }

  try {
    await createBooking(
      {
        lapangan,
        tanggal,
        jam: [jam],
      },
      userId,
    );

    console.log("OK");
  } catch (error) {
    if (error instanceof BookingError) {
      console.log(error.code);

      if (error.code !== "SLOT_TAKEN") {
        process.exitCode = 1;
      }

      return;
    }

    console.error(error);
    console.log("INTERNAL");
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
