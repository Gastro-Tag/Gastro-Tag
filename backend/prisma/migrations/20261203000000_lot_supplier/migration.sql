-- Fornecedor/fabricante do lote e sua cópia na etiqueta.
-- Aditiva: colunas novas e nulas; lotes e etiquetas existentes ficam sem fornecedor (nulo), nada muda de sentido.

-- AlterTable
ALTER TABLE "product_lots" ADD COLUMN "supplier" TEXT;

-- AlterTable
ALTER TABLE "labels" ADD COLUMN "lot_supplier" TEXT;
