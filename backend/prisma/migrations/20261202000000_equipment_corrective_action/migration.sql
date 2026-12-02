-- Ação corretiva na leitura de equipamento fora da faixa. Aditiva: um enum novo e seis colunas em
-- temperature_readings. Leituras antigas ficam com a ação nula e corrective_action_expected = false
-- (anteriores ao recurso: não contam como pendentes); as novas nascem com true. Nada é apagado.

-- CreateEnum
CREATE TYPE "CorrectiveAction" AS ENUM ('AJUSTEI_TERMOSTATO', 'TRANSFERI_ITENS', 'DESCARTEI_ITENS', 'CHAMEI_MANUTENCAO');

-- AlterTable
ALTER TABLE "temperature_readings" ADD COLUMN     "corrective_action" "CorrectiveAction",
ADD COLUMN     "corrective_note" TEXT,
ADD COLUMN     "corrective_action_at" TIMESTAMP(3),
ADD COLUMN     "corrective_action_by_name" TEXT,
ADD COLUMN     "corrective_action_user_id" TEXT,
ADD COLUMN     "corrective_action_expected" BOOLEAN NOT NULL DEFAULT false;

-- Linhas existentes ficaram false acima; daqui em diante toda leitura nova espera ação (se sair da faixa).
ALTER TABLE "temperature_readings" ALTER COLUMN "corrective_action_expected" SET DEFAULT true;

-- AddForeignKey
ALTER TABLE "temperature_readings" ADD CONSTRAINT "temperature_readings_corrective_action_user_id_fkey" FOREIGN KEY ("corrective_action_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
