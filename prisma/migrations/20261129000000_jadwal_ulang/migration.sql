-- Jadwal ulang langsung oleh penyewa (tanpa antrean admin). Satu pesanan hanya sekali.
CREATE TABLE IF NOT EXISTS "jadwal_ulang" (
    "id" BIGSERIAL NOT NULL,
    "pesanan_id" BIGINT NOT NULL,
    "tanggal_lama" DATE NOT NULL,
    "jam_mulai_lama" SMALLINT NOT NULL,
    "jam_selesai_lama" SMALLINT NOT NULL,
    "tanggal_baru" DATE NOT NULL,
    "jam_mulai_baru" SMALLINT NOT NULL,
    "jam_selesai_baru" SMALLINT NOT NULL,
    "jumlah_jam_baru" SMALLINT NOT NULL,
    "alasan" TEXT NOT NULL,
    "dibuat_pada" TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT "jadwal_ulang_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "jadwal_ulang_pesanan_id_key" ON "jadwal_ulang"("pesanan_id");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'jadwal_ulang_pesanan_id_fkey'
    ) THEN
        ALTER TABLE "jadwal_ulang"
            ADD CONSTRAINT "jadwal_ulang_pesanan_id_fkey"
            FOREIGN KEY ("pesanan_id") REFERENCES "pesanan"("id")
            ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;
END $$;
