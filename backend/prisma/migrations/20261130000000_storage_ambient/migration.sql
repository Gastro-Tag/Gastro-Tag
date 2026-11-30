-- Armazenamento em temperatura ambiente (farinha, açúcar, café, óleo, temperos secos).
-- Aditiva: nenhum valor existente muda de sentido. O valor novo do enum não é usado nesta migração
-- (o Postgres só permite usá-lo depois do commit).

-- AlterEnum
ALTER TYPE "StorageType" ADD VALUE 'AMBIENTE';

-- AlterTable: produtos existentes ficam com 0 dias (sem prazo em temperatura ambiente)
ALTER TABLE "products" ADD COLUMN "days_valid_ambient" INTEGER NOT NULL DEFAULT 0;
