import { Request, Response } from 'express';

import { z } from 'zod';

import { ProductService, ProductFilters } from '../services/productService';

const productFields = z.object({
  name: z.string().min(2).max(120),
  brand: z.string().min(1).max(120),
  // Texto livre; o serviço limpa os espaços e grava a grafia em uso ou a da lista padrão. Vazio ou null: sem categoria.
  category: z.string().max(60).refine((value) => !value.includes('\u0000'), 'Categoria inválida.').nullable().optional(),
  daysValidRefrigerated: z.number().int().min(0).max(365),
  daysValidFrozen: z.number().int().min(0).max(1095),
  // Depois de aberto, em temperatura ambiente (farinha, açúcar, café). Opcional: sem ele, 0 (sem prazo).
  daysValidAmbient: z.number().int().min(0).max(1095).optional(),
  unit: z.string().max(20).optional(),
  notes: z.string().max(500).optional(),
});

const createSchema = productFields.refine(
  (d) => d.daysValidRefrigerated > 0 || d.daysValidFrozen > 0 || (d.daysValidAmbient ?? 0) > 0,
  {
    message: 'Informe ao menos um tipo de validade pós-abertura.',
  },
);

const updateSchema = productFields.partial();

const listQuerySchema = z.object({
  search: z.string().optional(),
  status: z
    .enum(['all', 'valid', 'expiring', 'expired', 'recent', 'no_lot'])
    .optional(),
  storage: z.enum(['refrigerado', 'congelado', 'ambiente']).optional(),
  category: z.string().optional(),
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
