-- Registro de contingência gravado no totem (tablet) sem servidor e enviado quando a rede volta.
-- Aditiva: enum e colunas novas. Registros existentes ficam origin = PAINEL, request_id e device_recorded_at nulos;
-- nada muda de sentido. Nulos não colidem no índice único (cada reenvio do totem traz request_id).

-- CreateEnum
CREATE TYPE "ContingencyOrigin" AS ENUM ('PAINEL', 'TOTEM');

-- AlterTable
ALTER TABLE "contingency_records" ADD COLUMN     "device_clock_skew_ms" INTEGER,
ADD COLUMN     "device_recorded_at" TIMESTAMP(3),
ADD COLUMN     "origin" "ContingencyOrigin" NOT NULL DEFAULT 'PAINEL',
ADD COLUMN     "request_id" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "contingency_records_request_id_key" ON "contingency_records"("request_id");

