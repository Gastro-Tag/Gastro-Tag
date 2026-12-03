import { Request, Response } from 'express';
import { z } from 'zod';
import { LotService } from '../services/lotService';
import { parseDateOnly } from '../domain/shelfLife';

const noNullByte = (value: string) => !value.includes('\u0000');

/**
 * Fornecedor ou fabricante (opcional): trim, até 80 caracteres. Vazio (depois do trim) ou null fica sem
 * fornecedor; na edição, null ou vazio limpa e ausente mantém.
 */
const supplierField = z.string({ error: 'Informe o fornecedor como texto ou null.' })
  .trim()
  .max(80, 'O fornecedor deve ter no máximo 80 caracteres.')
  .refine(noNullByte, 'Fornecedor inválido.')
  .nullable().optional()
  .transform((value) => (value === '' ? null : value));

const lotFields = z.strictObject({
  code: z.string().trim().min(1, 'Informe o código do lote.').max(60, 'O código do lote deve ter no máximo 60 caracteres.').toUpperCase()
    .refine(noNullByte, 'Código de lote inválido.'),
  expiryDate: z.string().refine((value) => {
    try { parseDateOnly(value); return true; } catch { return false; }
  }, 'Informe uma data real no formato YYYY-MM-DD.'),
  supplier: supplierField,
});

const updateSchema = lotFields.partial();
const paramsSchema = z.object({ id: z.string().uuid(), lotId: z.string().uuid().optional() });

export const LotController = {
  async create(req: Request, res: Response) {
    const { id } = paramsSchema.parse(req.params);
    const data = lotFields.parse(req.body);
    const lot = await LotService.create(id, data);
    res.status(201).json({ success: true, data: lot });
  },

  async update(req: Request, res: Response) {
    const { id, lotId } = paramsSchema.required().parse(req.params);
    const data = updateSchema.parse(req.body);
    const lot = await LotService.update(id, lotId, data);
    res.json({ success: true, data: lot });
  },

  async remove(req: Request, res: Response) {
    const { id, lotId } = paramsSchema.required().parse(req.params);
    const lot = await LotService.remove(id, lotId);
    res.json({ success: true, data: lot });
  },
};
