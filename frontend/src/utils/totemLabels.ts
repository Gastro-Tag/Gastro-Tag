import type { Label } from '@/types';
import { normalizeText } from '@/utils/totem';

/**
 * Filtro da tela "Etiquetas" do totem: a mesma busca e as mesmas categorias da tela inicial.
 * A busca olha o nome do produto, o código curto e o lote; a categoria vem do produto (a API de etiquetas não filtra por ela).
 */
export function filterActiveLabels(
  labels: Label[],
  term: string,
  category: string,
  categoryOf: (productId: string) => string | null | undefined,
): Label[] {
  const query = normalizeText(term);
  return labels.filter((label) => {
    if (category && categoryOf(label.productId) !== category) return false;
    if (!query) return true;
    const text = normalizeText(`${label.productName ?? label.product?.name ?? ''} ${label.shortCode} ${label.lot}`);
    return text.includes(query);
  });
}
