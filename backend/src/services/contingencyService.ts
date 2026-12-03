import { ContingencyOutcome, DiscardReason, Prisma, StorageType } from '@prisma/client';
import { prisma } from '../prisma/client';
import { Errors } from '../utils/errors';
import { kitchenToday } from '../utils/dateUtils';
import { calculateDiscard, parseDateOnly } from '../domain/shelfLife';
import {
  capToOriginalExpiry, PRODUCT_DAYS_SOURCE, resolveShelfLifeFromRules, resolveShelfLifeUnblocked,
} from './labelService';

/**
 * Contingência (Plano B). Sem rede, a cozinha usa etiqueta de papel; quando a rede volta, o ADMIN lança aqui o que foi
 * aberto, e o totem envia sozinho o que gravou no aparelho (`syncRecord`). O registro NÃO é etiqueta: não imprime, não entra no CSV nem em /labels. O prazo vem da mesma
 * resolução da etiqueta, mas sem o bloqueio "exigir regra validada", sem faixa de temperatura e sem o
 * aviso de validade distante.
 */

export interface Actor { id: string; name: string }

/** Reenvio do aviso de queda: o mesmo usuário dentro deste intervalo recebe o aviso já gravado. */
export const OUTAGE_RESEND_WINDOW_MS = 60_000;
export const OUTAGE_MIN_MS = 60_000;
export const OUTAGE_MAX_MS = 7 * 24 * 60 * 60 * 1000;
const OUTAGE_LIST_LIMIT = 100;

/** A abertura lançada pode ser de até 30 dias antes de agora (passa de MAX_BACKDATE_DAYS de propósito). */
export const CONTINGENCY_MAX_BACKDATE_DAYS = 30;
const RECORD_LIST_LIMIT = 200;
/** Relógio do tablet pode estar um pouco adiantado: abertura até 5 min no futuro é aceita (gravada como agora). */
export const SYNC_CLOCK_TOLERANCE_MS = 5 * 60_000;
/** Produtos ativos na cópia do totem para uso sem servidor. */
export const CATALOG_LIMIT = 500;
const STORAGE_TYPES: StorageType[] = ['REFRIGERADO', 'CONGELADO', 'AMBIENTE'];

export interface RecordInput {
  productId: string;
  storageType: StorageType;
  lot: string;
  originalExpiryDate: string;
  /** Instante real da abertura, da folha de papel. */
  openedAt: Date;
  responsibleName: string;
  paperRef?: string;
  note?: string;
  outcome: ContingencyOutcome;
  discardReason?: DiscardReason;
  outageId?: string;
}

/** A prévia só precisa do que entra no cálculo. */
export type RecordPreviewInput = Pick<RecordInput, 'productId' | 'storageType' | 'originalExpiryDate' | 'openedAt'>;

/** Registro gravado no totem sem servidor: lote cadastrado (`lotId`) ou lote + validade da embalagem, nunca os dois. */
export interface SyncRecordInput {
  requestId: string;
  productId: string;
  storageType: StorageType;
  lotId?: string;
  lot?: string;
  originalExpiryDate?: string;
  openedAt: Date;
  responsibleName: string;
  paperRef: string;
  deviceRecordedAt: Date;
  /** Hora do aparelho no momento do envio: comparada com a do servidor para medir o desvio do relógio. */
  deviceSentAt: Date;
}

/** Desvio em ms cabe em INTEGER (±24 dias); além disso, grava o limite (o relógio está muito errado). */
const INT_MAX = 2_147_483_647;
const clockSkewMs = (deviceSentAt: Date, now: Date) =>
  Math.max(-INT_MAX, Math.min(INT_MAX, deviceSentAt.getTime() - now.getTime()));

interface ComputeInput {
  productId: string;
  storageType: StorageType;
  openedAt: Date;
  originalExpiryDate?: string;
  lotId?: string;
}

export interface RecordCloseInput {
  outcome: Exclude<ContingencyOutcome, 'EM_USO'>;
  discardReason?: DiscardReason;
  note?: string;
}

const dateOnly = (value: Date) => value.toISOString().slice(0, 10);

type RecordRow = Prisma.ContingencyRecordGetPayload<object>;

/** Datas sem horário saem como YYYY-MM-DD; `expired` é pelo dia da cozinha de agora. */
function serializeRecord(record: RecordRow, today = kitchenToday()) {
  return {
    ...record,
    originalExpiryDate: dateOnly(record.originalExpiryDate),
    openedDate: dateOnly(record.openedDate),
    discardAt: dateOnly(record.discardAt),
    ruleValidated: record.ruleId !== null,
    expired: record.discardAt.getTime() < today.getTime(),
  };
}

/**
 * Cálculo comum à prévia, ao lançamento e ao envio do totem. Produto inativo é aceito: a embalagem pode ter
 * sido aberta antes. Lote cadastrado também é aceito se foi encerrado depois (o totem usou a cópia que tinha).
 * `futureToleranceMs`: abertura até esse tanto no futuro conta como agora (relógio do aparelho).
 */
async function compute(data: ComputeInput, futureToleranceMs = 0) {
  const product = await prisma.product.findUnique({ where: { id: data.productId } });
  if (!product) throw Errors.notFound('Produto');

  const now = new Date();
  if (data.openedAt.getTime() > now.getTime() + futureToleranceMs) {
    throw Errors.validation('A abertura não pode ser no futuro.');
  }
  const openedAt = data.openedAt.getTime() > now.getTime() ? now : data.openedAt;
  if (now.getTime() - openedAt.getTime() > CONTINGENCY_MAX_BACKDATE_DAYS * 86_400_000) {
    throw Errors.validation(`A abertura não pode ser de mais de ${CONTINGENCY_MAX_BACKDATE_DAYS} dias atrás.`);
  }

  const registeredLot = data.lotId
    ? await prisma.productLot.findFirst({ where: { id: data.lotId, productId: product.id } })
    : null;
  if (data.lotId && !registeredLot) throw Errors.notFound('Lote');
  const openedDate = kitchenToday(openedAt);
  const originalExpiryDate = registeredLot
    ? registeredLot.expiryDate
    : parseDateOnly(data.originalExpiryDate ?? '', 'Validade original');
  const { rule, shelfLifeDays } = await resolveShelfLifeUnblocked(prisma, product, data.storageType);
  // Sem `today`: o registro pode já estar vencido (é o que aconteceu no papel). O dia 1 é o dia da abertura.
  const calculation = calculateDiscard({ openedAt: openedDate, shelfLifeDays, originalExpiryDate, capToOriginalExpiry });
  const today = kitchenToday(now);
  return {
    product,
    lotCode: registeredLot?.code ?? null,
    openedAt,
    openedDate,
    originalExpiryDate,
    storageType: data.storageType,
    shelfLifeDays,
    discardAt: calculation.discardAt,
    cappedByOriginalExpiry: calculation.cappedByOriginalExpiry,
    rule: rule
      ? { id: rule.id, version: rule.version, source: rule.source, validated: true }
      : { id: null, version: null, source: PRODUCT_DAYS_SOURCE, validated: false },
    expired: calculation.discardAt.getTime() < today.getTime(),
  };
}

/** Campos que vêm do cálculo, iguais no lançamento do painel e no envio do totem. */
function computedFields(result: Awaited<ReturnType<typeof compute>>) {
  return {
    productId: result.product.id, productName: result.product.name, productBrand: result.product.brand,
    originalExpiryDate: result.originalExpiryDate, openedAt: result.openedAt, openedDate: result.openedDate,
    storageType: result.storageType, shelfLifeDays: result.shelfLifeDays,
    ruleId: result.rule.id, ruleVersion: result.rule.version, ruleSource: result.rule.source,
    discardAt: result.discardAt, cappedByOriginalExpiry: result.cappedByOriginalExpiry,
  };
}

const alreadyClosed = () => Errors.conflict('Este registro já foi encerrado com outro destino.');

export const ContingencyService = {
  /**
   * Aviso de queda vindo do aparelho quando a rede volta. Reenvio do mesmo usuário em até 60 s devolve
   * o aviso já gravado (`replayed`); a trava por usuário evita dois avisos em envios simultâneos.
   */
  async reportOutage(durationMs: number, actor: Actor, endedAgoMs = 0) {
    return prisma.$transaction(async (tx) => {
      const key = `outage:${actor.id}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
      const now = new Date();
      const recent = await tx.connectivityOutage.findFirst({
        where: { reportedById: actor.id, reportedAt: { gte: new Date(now.getTime() - OUTAGE_RESEND_WINDOW_MS) } },
        orderBy: { reportedAt: 'desc' },
      });
      if (recent) return { outage: recent, replayed: true };
      const outage = await tx.connectivityOutage.create({
        data: {
          durationMs, reportedAt: now, startedAt: new Date(now.getTime() - endedAgoMs - durationMs),
          reportedById: actor.id, reportedByName: actor.name,
        },
      });
      return { outage, replayed: false };
    });
  },

  async listOutages(pending: boolean | undefined) {
    const [items, pendingCount] = await Promise.all([
      prisma.connectivityOutage.findMany({
        where: pending === undefined ? {} : { reviewedAt: pending ? null : { not: null } },
        orderBy: { reportedAt: 'desc' },
        take: OUTAGE_LIST_LIMIT,
      }),
      prisma.connectivityOutage.count({ where: { reviewedAt: null } }),
    ]);
    return { data: items, meta: { pendingCount } };
  },

  /** Idempotente: já revisada volta como está (quem revisou primeiro fica). */
  async reviewOutage(id: string, actor: Actor) {
    await prisma.connectivityOutage.updateMany({
      where: { id, reviewedAt: null }, data: { reviewedAt: new Date(), reviewedByName: actor.name },
    });
    const outage = await prisma.connectivityOutage.findUnique({ where: { id } });
    if (!outage) throw Errors.notFound('Aviso de queda');
    return outage;
  },

  async previewRecord(data: RecordPreviewInput) {
    const result = await compute(data);
    return {
      product: { id: result.product.id, name: result.product.name, brand: result.product.brand, active: result.product.active },
      storageType: result.storageType,
      openedAt: result.openedAt,
      openedDate: dateOnly(result.openedDate),
      originalExpiryDate: dateOnly(result.originalExpiryDate),
      shelfLifeDays: result.shelfLifeDays,
      discardAt: dateOnly(result.discardAt),
      cappedByOriginalExpiry: result.cappedByOriginalExpiry,
      rule: result.rule,
      expired: result.expired,
    };
  },

  async createRecord(data: RecordInput, actor: Actor) {
    const result = await compute(data);
    if (data.outcome === 'EM_USO' && result.expired) {
      throw Errors.validation('O prazo já venceu: registre como descartado ou usado.');
    }
    if (data.outageId && !await prisma.connectivityOutage.findUnique({ where: { id: data.outageId }, select: { id: true } })) {
      throw Errors.notFound('Aviso de queda');
    }
    const closed = data.outcome !== 'EM_USO';
    const record = await prisma.contingencyRecord.create({
      data: {
        ...computedFields(result), lot: data.lot,
        responsibleName: data.responsibleName, paperRef: data.paperRef ?? null, note: data.note ?? null,
        outcome: data.outcome, discardReason: data.discardReason ?? null,
        closedAt: closed ? new Date() : null, closedByName: closed ? actor.name : null,
        createdById: actor.id, createdByName: actor.name, outageId: data.outageId ?? null,
      },
    });
    return serializeRecord(record);
  },

  /** Reenvio do totem: o registro já gravado com este `requestId` (UUID, de qualquer conta), ou null. */
  async findSynced(requestId: string) {
    const record = await prisma.contingencyRecord.findUnique({ where: { requestId } });
    return record ? serializeRecord(record) : null;
  },

  /**
   * Registro gravado no totem sem servidor, enviado quando a rede volta. Mesmo cálculo do lançamento, sempre
   * EM_USO e origem TOTEM; prazo já vencido é aceito (aparece vencido para o gerente encerrar). Liga à queda
   * mais recente avisada pela mesma conta que cubra a abertura. O reenvio (mesmo `requestId`) é resolvido
   * antes, no controller; dois envios simultâneos caem no índice único e o segundo devolve o primeiro.
   */
  async syncRecord(data: SyncRecordInput, actor: Actor) {
    const deviceClockSkewMs = clockSkewMs(data.deviceSentAt, new Date());
    const result = await compute(data, SYNC_CLOCK_TOLERANCE_MS);
    const outage = await prisma.connectivityOutage.findFirst({
      where: { reportedById: actor.id, startedAt: { lte: result.openedAt }, reportedAt: { gte: result.openedAt } },
      orderBy: { reportedAt: 'desc' },
      select: { id: true },
    });
    try {
      const record = await prisma.contingencyRecord.create({
        data: {
          ...computedFields(result), lot: result.lotCode ?? data.lot ?? '',
          responsibleName: data.responsibleName, paperRef: data.paperRef, note: null,
          outcome: 'EM_USO', discardReason: null, closedAt: null, closedByName: null,
          createdById: actor.id, createdByName: actor.name, outageId: outage?.id ?? null,
          requestId: data.requestId, origin: 'TOTEM', deviceRecordedAt: data.deviceRecordedAt, deviceClockSkewMs,
        },
      });
      return { record: serializeRecord(record), replayed: false };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const existing = await ContingencyService.findSynced(data.requestId);
        if (existing) return { record: existing, replayed: true };
      }
      throw error;
    }
  },

  /**
   * Cópia para o totem registrar aberturas sem servidor: produtos ativos (até 500) com o prazo de cada
   * armazenamento resolvido como no registro de contingência (`null`: sem prazo) e os lotes ativos não vencidos.
   * Regras ativas carregadas uma vez e resolvidas em memória com o critério de `findActiveRule`.
   */
  async catalog() {
    const today = kitchenToday();
    const found = await prisma.product.findMany({
      where: { active: true },
      orderBy: [{ name: 'asc' }, { brand: 'asc' }, { id: 'asc' }],
      take: CATALOG_LIMIT + 1,
      select: {
        id: true, name: true, brand: true, category: true, unit: true,
        daysValidRefrigerated: true, daysValidFrozen: true, daysValidAmbient: true,
      },
    });
    const truncated = found.length > CATALOG_LIMIT;
    const products = found.slice(0, CATALOG_LIMIT);
    const ids = products.map((product) => product.id);
    const [rules, lots] = await Promise.all([
      prisma.shelfLifeRule.findMany({
        where: { active: true, OR: [{ productId: { in: ids } }, { productId: null }] },
        select: { productId: true, category: true, storageType: true, shelfLifeDays: true, createdAt: true },
      }),
      prisma.productLot.findMany({
        where: { productId: { in: ids }, active: true, expiryDate: { gte: today } },
        orderBy: [{ expiryDate: 'asc' }, { code: 'asc' }],
        select: { id: true, productId: true, code: true, expiryDate: true },
      }),
    ]);
    const lotsByProduct = new Map<string, { id: string; code: string; expiryDate: string }[]>();
    for (const lot of lots) {
      const list = lotsByProduct.get(lot.productId) ?? [];
      list.push({ id: lot.id, code: lot.code, expiryDate: dateOnly(lot.expiryDate) });
      lotsByProduct.set(lot.productId, list);
    }
    const data = products.map((product) => ({
      id: product.id, name: product.name, brand: product.brand, category: product.category, unit: product.unit,
      shelfLife: Object.fromEntries(STORAGE_TYPES.map((storageType) =>
        [storageType, resolveShelfLifeFromRules(rules, product, storageType)])) as
        Record<StorageType, { shelfLifeDays: number; ruleValidated: boolean } | null>,
      lots: lotsByProduct.get(product.id) ?? [],
    }));
    return { data, meta: { generatedAt: new Date().toISOString(), today: dateOnly(today), truncated, limit: CATALOG_LIMIT } };
  },

  /** EM_USO primeiro (descarte mais próximo antes); depois os encerrados, mais recentes primeiro. Até 200. */
  async listRecords(status: 'open' | 'all') {
    const open = await prisma.contingencyRecord.findMany({
      where: { outcome: 'EM_USO' },
      orderBy: [{ discardAt: 'asc' }, { createdAt: 'desc' }],
      take: RECORD_LIST_LIMIT,
    });
    const closed = status === 'all' && open.length < RECORD_LIST_LIMIT
      ? await prisma.contingencyRecord.findMany({
        where: { outcome: { not: 'EM_USO' } },
        orderBy: { createdAt: 'desc' },
        take: RECORD_LIST_LIMIT - open.length,
      })
      : [];
    const today = kitchenToday();
    return [...open, ...closed].map((record) => serializeRecord(record, today));
  },

  /**
   * Só de EM_USO. Repetir o mesmo destino (e motivo) devolve o registro como está; outro destino é 409.
   * A observação do encerramento é acrescentada à do lançamento, sem apagar a original.
   */
  async closeRecord(id: string, data: RecordCloseInput, actor: Actor) {
    return prisma.$transaction(async (tx) => {
      const current = await tx.contingencyRecord.findUnique({ where: { id } });
      if (!current) throw Errors.notFound('Registro de contingência');
      const note = data.note
        ? (current.note ? `${current.note}\nEncerramento: ${data.note}` : `Encerramento: ${data.note}`)
        : current.note;
      // Atualização condicional: dois encerramentos ao mesmo tempo não passam os dois.
      const updated = await tx.contingencyRecord.updateMany({
        where: { id, outcome: 'EM_USO' },
        data: {
          outcome: data.outcome, discardReason: data.discardReason ?? null, note,
          closedAt: new Date(), closedByName: actor.name,
        },
      });
      const record = await tx.contingencyRecord.findUniqueOrThrow({ where: { id } });
      if (updated.count === 0) {
        const same = record.outcome === data.outcome && (record.discardReason ?? null) === (data.discardReason ?? null);
        if (!same) throw alreadyClosed();
        return { record: serializeRecord(record), replayed: true };
      }
      return { record: serializeRecord(record), replayed: false };
    });
  },
};
