import { describe, expect, it } from 'vitest';
import type { Label } from '@/types';
import { filterActiveLabels } from './totemLabels';

function label(partial: Partial<Label>): Label {
  return { id: partial.shortCode ?? 'x', productId: 'p1', shortCode: 'AAAA1111', lot: 'L1', productName: 'Molho', ...partial } as Label;
}

const labels = [
  label({ shortCode: 'MOLH0001', productId: 'p1', productName: 'Molho Bolonhesa', lot: 'LT-77' }),
  label({ shortCode: 'QUEI0002', productId: 'p2', productName: 'Queijo Muçarela', lot: 'A9' }),
  label({ shortCode: 'CREM0003', productId: 'p3', productName: 'Creme de Leite', lot: 'C1' }),
];
const categories: Record<string, string> = { p1: 'Molhos', p2: 'Laticínios', p3: 'Laticínios' };
const categoryOf = (id: string) => categories[id];

describe('filterActiveLabels', () => {
  it('sem busca nem categoria devolve todas, na mesma ordem', () => {
    expect(filterActiveLabels(labels, '', '', categoryOf).map((l) => l.shortCode)).toEqual(['MOLH0001', 'QUEI0002', 'CREM0003']);
  });
  it('filtra pela categoria do produto', () => {
    expect(filterActiveLabels(labels, '', 'Laticínios', categoryOf).map((l) => l.shortCode)).toEqual(['QUEI0002', 'CREM0003']);
  });
  it('busca pelo nome sem acento e sem maiúscula', () => {
    expect(filterActiveLabels(labels, 'mucarela', '', categoryOf).map((l) => l.shortCode)).toEqual(['QUEI0002']);
  });
  it('busca pelo código curto e pelo lote', () => {
    expect(filterActiveLabels(labels, 'crem0003', '', categoryOf).map((l) => l.shortCode)).toEqual(['CREM0003']);
    expect(filterActiveLabels(labels, 'lt-77', '', categoryOf).map((l) => l.shortCode)).toEqual(['MOLH0001']);
  });
  it('busca e categoria juntas', () => {
    expect(filterActiveLabels(labels, 'creme', 'Molhos', categoryOf)).toEqual([]);
  });
  it('usa o nome do produto relacionado quando a cópia não existe', () => {
    const only = [label({ shortCode: 'XYZW0004', productName: undefined, product: { id: 'p1', name: 'Ketchup', brand: 'X' } })];
    expect(filterActiveLabels(only, 'ketchup', '', categoryOf)).toHaveLength(1);
  });
});
