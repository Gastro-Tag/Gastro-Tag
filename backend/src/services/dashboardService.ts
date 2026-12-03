import { Prisma } from '@prisma/client';
import { prisma } from '../prisma/client';
import { kitchenDayStartInstant, kitchenToday, kitchenWeekAgo } from '../utils/dateUtils';
import { lotStatusWhere } from './productService';

/**
 * Etiqueta cancelada é erro de cadastro: fica fora das contagens, como em `metrics` e no relatório.
 * `outcome` é nulo nas ativas, por isso o OR (no SQL, `<> 'CANCELADO'` não pega NULL).
 */
const notCancelled: Prisma.LabelWhereInput = { OR: [{ outcome: null }, { outcome: { not: 'CANCELADO' } }] };

const TOP_PRODUCTS = 5;

export const DashboardService = {
  async getStats() {
    const now = kitchenToday();
    const todayStart = kitchenDayStartInstant(now);

    // 7 dias contando hoje, a mesma janela padrão de "Números da cozinha".
    const weekStart = kitchenWeekAgo();

    const [
      totalProducts,
      expiredProducts,
      expiringProducts,
      validProducts,
      recentProducts,
      totalLabels,
      labelsToday,
      labelsThisWeek,
      labelsByStorage,
      topCounts,
    ] = await Promise.all([
      prisma.product.count({ where: { active: true } }),

      prisma.product.count({
        where: { active: true, ...lotStatusWhere('expired', now) },
      }),

      prisma.product.count({
        where: { active: true, ...lotStatusWhere('expiring', now) },
      }),

      prisma.product.count({
        where: { active: true, ...lotStatusWhere('valid', now) },
      }),

      prisma.product.count({
        where: { active: true, createdAt: { gte: weekStart } },
      }),

      prisma.label.count({ where: notCancelled }),

      prisma.label.count({
        where: { ...notCancelled, createdAt: { gte: todayStart } },
      }),

      prisma.label.count({
        where: { ...notCancelled, createdAt: { gte: weekStart } },
      }),

      prisma.label.groupBy({
        by: ['storageType'],
        where: notCancelled,
        _count: { storageType: true },
      }),

      // Produtos ativos com mais etiquetas (sem as canceladas); empate pelo id, para a ordem não variar.
      prisma.label.groupBy({
        by: ['productId'],
        where: { ...notCancelled, product: { active: true } },
        _count: { productId: true },
        orderBy: [{ _count: { productId: 'desc' } }, { productId: 'asc' }],
        take: TOP_PRODUCTS,
      }),
    ]);

    const topProductRows = await prisma.product.findMany({
      where: { id: { in: topCounts.map((row) => row.productId) } },
      select: { id: true, name: true, brand: true },
    });
    const productById = new Map(topProductRows.map((product) => [product.id, product]));

    return {
      products: {
        total:    totalProducts,
        expired:  expiredProducts,
        expiring: expiringProducts,
        valid:    validProducts,
        recent:   recentProducts,
      },
      labels: {
        total:       totalLabels,
        today:       labelsToday,
        thisWeek:    labelsThisWeek,
        // Os três armazenamentos sempre presentes (0 quando não há etiqueta).
        byStorage:   {
          REFRIGERADO: 0, CONGELADO: 0, AMBIENTE: 0,
          ...Object.fromEntries(labelsByStorage.map((r) => [r.storageType, r._count.storageType])),
        },
      },
      topProducts: topCounts.flatMap((row) => {
        const product = productById.get(row.productId);
        return product
          ? [{ id: product.id, name: product.name, brand: product.brand, labelCount: row._count.productId }]
          : [];
      }),
    };
  },
};
