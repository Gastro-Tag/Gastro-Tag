import { Request, Response } from 'express';

import { z } from 'zod';

import { ProductService, ProductFilters } from '../services/productService';
import { queryList } from '../utils/queryList';

// O Postgres recusa o byte NUL em texto: sem esta guarda o erro viraria 500 em vez de 422.
const noNul = (value: string) => !value.includes('\u0000');

const daysField = (label: string, max: number) => z.number({ error: `${label}: informe um número inteiro de dias.` })
  .int(`${label}: informe um número inteiro de dias.`)
  .min(0, `${label}: de 0 a ${max} dias.`)
  .max(max, `${label}: de 0 a ${max} dias.`);

const productFields = z.object({
  name: z.string({ error: 'Informe o nome do produto.' }).trim()
    .min(2, 'Informe o nome do produto (mínimo 2 caracteres).')
    .max(120, 'O nome do produto deve ter no máximo 120 caracteres.')
    .refine(noNul, 'Nome do produto inválido.'),
  brand: z.string({ error: 'Informe a marca.' }).trim()
    .min(1, 'Informe a marca.')
    .max(120, 'A marca deve ter no máximo 120 caracteres.')
    .refine(noNul, 'Marca inválida.'),
  // Texto livre; o serviço limpa os espaços e grava a grafia em uso ou a da lista padrão. Vazio ou null: sem categoria.
  category: z.string().max(60, 'A categoria deve ter no máximo 60 caracteres.')
    .refine(noNul, 'Categoria inválida.').nullable().optional(),
  daysValidRefrigerated: daysField('Prazo refrigerado', 365),
  daysValidFrozen: daysField('Prazo congelado', 1095),
  // Depois de aberto, em temperatura ambiente (farinha, açúcar, café). Opcional: sem ele, 0 (sem prazo).
  daysValidAmbient: daysField('Prazo em temperatura ambiente', 1095).optional(),
  unit: z.string().trim().max(20, 'A unidade deve ter no máximo 20 caracteres.').refine(noNul, 'Unidade inválida.').optional(),
  notes: z.string().trim().max(500, 'As observações devem ter no máximo 500 caracteres.')
    .refine(noNul, 'Observações inválidas.').optional(),
});

const createSchema = productFields.refine(
  (d) => d.daysValidRefrigerated > 0 || d.daysValidFrozen > 0 || (d.daysValidAmbient ?? 0) > 0,
  {
    message: 'Informe ao menos um tipo de validade pós-abertura.',
  },
);

const updateSchema = productFields.partial();

const listQuerySchema = z.object({
  search: z.string().refine(noNul, 'Busca inválida.').optional(),
  status: z
    .enum(['all', 'valid', 'expiring', 'expired', 'recent', 'no_lot'])
    .optional(),
  storage: queryList(z.enum(['refrigerado', 'congelado', 'ambiente'])),
  category: queryList(z.string().max(60).refine(noNul, 'Categoria inválida.')),
  sort: z.enum(['name', 'brand', 'date', 'created']).optional(),
  order: z.enum(['asc', 'desc']).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

const categoriesQuerySchema = z.object({
  withDefaults: z.enum(['true', 'false']).optional().transform((value) => value === 'true'),
});

export const ProductController = {
  async list(req: Request, res: Response) {
    const query = listQuerySchema.parse(req.query);
    const result = await ProductService.list(query as ProductFilters);

    res.json({ success: true, ...result });
  },

  async getById(req: Request, res: Response) {
    const product = await ProductService.getById(req.params.id);

    res.json({ success: true, data: product });
  },

  async create(req: Request, res: Response) {
    const data = createSchema.parse(req.body);
    const product = await ProductService.create(data);

    res.status(201).json({ success: true, data: product });
  },

  async update(req: Request, res: Response) {
    const data = updateSchema.parse(req.body);
    const product = await ProductService.update(req.params.id, data);

    res.json({ success: true, data: product });
  },

  async remove(req: Request, res: Response) {
    await ProductService.remove(req.params.id);

    res.json({
      success: true,
      message: 'Produto removido com sucesso.',
    });
  },

  async withoutRule(_req: Request, res: Response) {
    const result = await ProductService.listWithoutRule();

    res.json({ success: true, ...result });
  },

  async getCategories(req: Request, res: Response) {
    const { withDefaults } = categoriesQuerySchema.parse(req.query);
    const categories = await ProductService.getCategories({ withDefaults });

    res.json({ success: true, data: categories });
  },
};
