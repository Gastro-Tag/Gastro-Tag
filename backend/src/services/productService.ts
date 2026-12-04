import { Prisma, StorageType } from '@prisma/client';
import { prisma } from '../prisma/client';
import { Errors } from '../utils/errors';
import { hasActiveRuleFor, productShelfLifeDays } from './labelService';
import { activeCategoryUsage, activeRuleCategories } from './categoryService';
import { mergeWithDefaults, resolveCategory } from '../domain/categories';
import {
  PENDING_LOT_CODE, addDays, daysUntil, getExpiryStatus, kitchenToday, kitchenWeekAgo, summarizeLots,
} from '../utils/dateUtils';

/** Fontes para escolher a grafia da categoria (ver `resolveCategory`). */
const categorySources = async () => {
  const [usage, ruleCategories] = await Promise.all([activeCategoryUsage(), activeRuleCategories()]);
  return { usage, ruleCategories };
};

export type ProductStatus = 'all' | 'valid' | 'expiring' | 'expired' | 'recent' | 'no_lot';
export type ProductSort   = 'name' | 'brand' | 'date' | 'created';
export type SortOrder     = 'asc' | 'desc';

export interface ProductFilters {
  search?:   string;
  status?:   ProductStatus;
  storage?:  ('refrigerado' | 'congelado' | 'ambiente')[];
  category?: string[];
  sort?:     ProductSort;
  order?:    SortOrder;
  page?:     number;
  limit?:    number;
}

const activeLots = { where: { active: true }, orderBy: { expiryDate: 'asc' } } as const;

/** Mesma regra de `summarizeLots`, em forma de consulta. */
export function lotStatusWhere(status: 'valid' | 'expiring' | 'expired', today: Date): Prisma.ProductWhereInput {
  const in7Days = addDays(today, 7);
  if (status === 'expired') return { lots: { some: { active: true, expiryDate: { lt: today } } } };
  if (status === 'expiring') {
    return { lots: {
      none: { active: true, expiryDate: { lt: today } },
      some: { active: true, expiryDate: { gte: today, lte: in7Days } },
    } };
  }
  return { lots: { none: { active: true, expiryDate: { lte: in7Days } }, some: { active: true } } };
}

export const ProductService = {
  async list(filters: ProductFilters) {
    const {
      search, status = 'all', storage,
      category, sort = 'name', order = 'asc',
      page = 1, limit = 20,
    } = filters;

    const skip = (page - 1) * limit;
    const now = kitchenToday();

    // ── Build WHERE ────────────────────────────────────
    const where: Prisma.ProductWhereInput = { active: true };

    // Cada filtro é um grupo OU; os grupos se somam (E).
    const and: Prisma.ProductWhereInput[] = [];

    // Texto
    if (search) {
      and.push({ OR: [
        { name:  { contains: search, mode: 'insensitive' } },
        { brand: { contains: search, mode: 'insensitive' } },
      ] });
    }

    // Categoria: qualquer uma das marcadas
    if (category?.length) {
      and.push({ OR: category.map((name) => ({ category: { equals: name, mode: 'insensitive' as const } })) });
    }

    // Armazenamento: tem prazo em qualquer uma das condições marcadas
    if (storage?.length) {
      const byStorage: Record<string, Prisma.ProductWhereInput> = {
        refrigerado: { daysValidRefrigerated: { gt: 0 } },
        congelado:   { daysValidFrozen:       { gt: 0 } },
        ambiente:    { daysValidAmbient:      { gt: 0 } },
      };
      and.push({ OR: storage.map((item) => byStorage[item]) });
    }
    if (and.length) where.AND = and;

    // Status baseado na validade dos lotes ativos
    if (status === 'valid' || status === 'expiring' || status === 'expired') {
      Object.assign(where, lotStatusWhere(status, now));
    }
    if (status === 'no_lot') where.lots      = { none: { active: true } };
    if (status === 'recent') where.createdAt = { gte: kitchenWeekAgo() };

    // ── Build ORDER BY ─────────────────────────────────
    const orderBy: Prisma.ProductOrderByWithRelationInput =
      sort === 'name'  ? { name:      order } :
      sort === 'brand' ? { brand:     order } :
      /* created */      { createdAt: order };
    const include = { lots: activeLots, _count: { select: { labels: true } } };

    // ── Execute ────────────────────────────────────────
    const total = await prisma.product.count({ where });
    let items;
    if (sort === 'date') {
      // A data está nos lotes: ordena em memória, sempre com produtos sem lote no fim.
      const direction = order === 'asc' ? 1 : -1;
      const firstExpiry = (lots: { expiryDate: Date }[]) => lots[0]?.expiryDate.getTime() ?? null;
      const all = await prisma.product.findMany({ where, include, orderBy: [{ name: 'asc' }, { id: 'asc' }] });
      items = all.sort((a, b) => {
        const [dateA, dateB] = [firstExpiry(a.lots), firstExpiry(b.lots)];
        if (dateA === null || dateB === null) return (dateA === null ? 1 : 0) - (dateB === null ? 1 : 0);
        return (dateA - dateB) * direction;
      }).slice(skip, skip + limit);
    } else {
      items = await prisma.product.findMany({ where, orderBy, skip, take: limit, include });
    }

    // Enrich with computed fields
    const data = items.map(({ lots, ...p }) => ({
      ...p,
      ...summarizeLots(lots),
      labelCount: p._count.labels,
    }));

    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
        hasNext:    page * limit < total,
        hasPrev:    page > 1,
      },
    };
  },

  async getById(id: string) {
    const product = await prisma.product.findUnique({
      where: { id, active: true },
      include: {
        lots: activeLots,
        // Só a contagem: nenhuma tela usa as etiquetas aqui (a lista vem de GET /labels?productId=).
        _count: { select: { labels: true } },
      },
    });
    if (!product) throw Errors.notFound('Produto');
    return {
      ...product,
      ...summarizeLots(product.lots),
      lots: product.lots.map((lot) => ({
        ...lot,
        needsReview:     lot.code === PENDING_LOT_CODE,
        daysUntilExpiry: daysUntil(lot.expiryDate),
        computedStatus:  getExpiryStatus(lot.expiryDate),
      })),
      labelCount: product._count.labels,
    };
  },

  async create(data: {
    name: string;
    brand: string;
    category?: string | null;
    daysValidRefrigerated: number;
    daysValidFrozen: number;
    daysValidAmbient?: number;
    unit?: string;
    notes?: string;
  }) {
    const category = resolveCategory(data.category, await categorySources());
    return prisma.product.create({ data: { ...data, category } });
  },

  async update(id: string, data: Partial<{
    name: string;
    brand: string;
    category: string | null;
    daysValidRefrigerated: number;
    daysValidFrozen: number;
    daysValidAmbient: number;
    unit: string;
    notes: string;
  }>) {
    const current = await prisma.product.findUnique({ where: { id, active: true } });
    if (!current) throw Errors.notFound('Produto');
    if (
      (data.daysValidRefrigerated ?? current.daysValidRefrigerated) <= 0 &&
      (data.daysValidFrozen ?? current.daysValidFrozen) <= 0 &&
      (data.daysValidAmbient ?? current.daysValidAmbient) <= 0
    ) throw Errors.validation('O produto precisa manter ao menos um tipo de validade pós-abertura.');
    // Sem `category` no corpo, a categoria fica como está. Equivalente à atual, também (não perde a regra).
    if (data.category !== undefined) {
      data = { ...data, category: resolveCategory(data.category, { ...await categorySources(), current: current.category }) };
    }
    return prisma.product.update({ where: { id }, data });
  },

  async remove(id: string) {
    await ProductService.getById(id);
    // Soft delete
    return prisma.product.update({ where: { id }, data: { active: false } });
  },

  /**
   * Produtos ativos que, em algum armazenamento, gerariam etiqueta "sem regra validada": nenhuma regra
   * ativa do produto nem da categoria, então vale o prazo do produto. Com 0 dias no produto a etiqueta
   * é recusada (422 em `resolveShelfLifeDays`), então esse armazenamento não entra.
   */
  async listWithoutRule() {
    const [products, activeRules] = await Promise.all([
      prisma.product.findMany({
        where: { active: true },
        select: {
          id: true, name: true, brand: true, category: true,
          daysValidRefrigerated: true, daysValidFrozen: true, daysValidAmbient: true,
        },
        orderBy: [{ name: 'asc' }, { brand: 'asc' }, { id: 'asc' }],
      }),
      prisma.shelfLifeRule.findMany({
        where: { active: true },
        select: { productId: true, category: true, storageType: true },
      }),
    ]);
    const storageTypes: StorageType[] = ['REFRIGERADO', 'CONGELADO', 'AMBIENTE'];
    const data = products
      .map(({ daysValidRefrigerated, daysValidFrozen, daysValidAmbient, ...product }) => ({
        ...product,
        missing: storageTypes
          .map((storageType) => ({
            storageType,
            productDays: productShelfLifeDays({ daysValidRefrigerated, daysValidFrozen, daysValidAmbient }, storageType),
          }))
          .filter(({ storageType, productDays }) => productDays > 0 && !hasActiveRuleFor(activeRules, product, storageType)),
      }))
      .filter((product) => product.missing.length > 0);
    return {
      data,
      meta: { total: data.length, missingCount: data.reduce((sum, product) => sum + product.missing.length, 0) },
    };
  },

  /** Sem `withDefaults`, só as categorias em uso; com ele, unidas à lista padrão (ver `mergeWithDefaults`). */
  async getCategories(options: { withDefaults?: boolean } = {}) {
    if (options.withDefaults) {
      const { usage, ruleCategories } = await categorySources();
      return mergeWithDefaults(usage, ruleCategories);
    }
    const rows = await prisma.product.findMany({
      where:   { active: true, category: { not: null } },
      select:  { category: true },
      distinct: ['category'],
      orderBy: { category: 'asc' },
    });
    return rows.map((r) => r.category).filter(Boolean);
  },
};
