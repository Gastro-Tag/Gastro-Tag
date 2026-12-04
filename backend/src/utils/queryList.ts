import { z } from 'zod';

/**
 * Filtro de lista que aceita uma ou várias opções na query string:
 * `?storage=a`, `?storage=a&storage=b` ou `?storage[]=a&storage[]=b` (formato do axios).
 * Vírgula não separa: nomes de categoria podem ter vírgula. Saída sem repetidos; ausente = sem filtro.
 */
export const queryList = <T extends z.ZodType<string>>(item: T, max = 30) =>
  z.preprocess(
    (value) => {
      if (value === undefined || value === '') return undefined;
      const list = Array.isArray(value) ? value : [value];
      return [...new Set(list)];
    },
    z.array(item).min(1).max(max, 'Opções demais no filtro.').optional(),
  );
