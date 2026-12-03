import { describe, expect, it } from 'vitest';
import { normalizeCatalogItem } from './index';

describe('normalizeCatalogItem', () => {
  it('converte shelfLife por armazenamento em dias e regra validada', () => {
    const item = normalizeCatalogItem({
      id: 'p1', name: 'Frango', brand: null, category: 'Carnes', unit: 'kg',
      shelfLife: { REFRIGERADO: { shelfLifeDays: 3, ruleValidated: true }, CONGELADO: { shelfLifeDays: 0, ruleValidated: false }, AMBIENTE: null },
      lots: [{ id: 'l1', code: 'A', expiryDate: '2026-12-10' }],
    });
    expect(item.days).toEqual({ REFRIGERADO: 3, CONGELADO: null, AMBIENTE: null });
    expect(item.ruleValidated).toEqual({ REFRIGERADO: true, CONGELADO: false, AMBIENTE: false });
    expect(item.lots).toHaveLength(1);
  });
});
