import type { ContingencyCatalogItem, ContingencySyncDTO, StorageType } from '@/types';
import { codeProblem, normalizeCode } from './fefo';
import { kitchenDayOf } from './date';
import { kitchenFormatter } from './kitchenTimeZone';
import { cleanName, normalizeText } from './totem';

// Registro de abertura sem sistema (contingência no tablet). Tudo aqui é local ao aparelho e puro o bastante para testar:
// a fila nunca perde um item (só sai após 2xx do servidor ou por decisão explícita do gerente) e o cálculo oficial
// do descarte continua sendo do servidor, que recebe o registro quando a rede volta.

const NS = 'gastrotag:totem:';
export const QUEUE_KEY = `${NS}contingencyQueue`;
export const REJECTED_KEY = `${NS}contingencyRejected`;
export const SEQ_KEY = `${NS}contingencySeq`;
export const CATALOG_KEY = `${NS}catalog`;
/** Existe cópia de dado ilegível guardado: o menu do administrador avisa o suporte. Nunca é apagada sozinha. */
export const UNREADABLE_KEY = `${NS}contingencyUnreadable`;

/** Cópia do catálogo mais velha que isso ainda serve, mas a tela avisa que pode estar desatualizada. */
export const CATALOG_STALE_MS = 7 * 24 * 60 * 60_000;
/** Intervalo para renovar a cópia com o servidor no ar. */
export const CATALOG_REFRESH_MS = 10 * 60_000;

/** Item da fila, com os campos de exibição (nome do produto, prazo) que o servidor não recebe. */
export interface QueuedRecord {
  requestId: string;
  productId: string;
  productName: string;
  storageType: StorageType;
  lotId?: string;
  lot?: string;
  originalExpiryDate?: string;
  /** ISO do instante da abertura. */
  openedAt: string;
  responsibleName: string;
  paperRef: string;
  deviceRecordedAt: string;
  /** Validade da embalagem (YYYY-MM-DD), só para a tela "Escreva na etiqueta"; o servidor não recebe. */
  packageExpiry?: string;
  /** Prazo mostrado na tela "Escreva na etiqueta" (informativo; o servidor recalcula). */
  shelfLifeDays: number;
}

export interface RejectedRecord extends QueuedRecord {
  /** Mensagem do servidor (pt-BR). */
  reason: string;
  rejectedAt: string;
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultStore(): Store | null {
  try { return localStorage; } catch { return null; }
}

function isRecord(value: unknown): value is QueuedRecord {
  if (!value || typeof value !== 'object') return false;
  const r = value as Record<string, unknown>;
  return typeof r.requestId === 'string' && typeof r.productId === 'string' && typeof r.storageType === 'string'
    && typeof r.openedAt === 'string' && typeof r.responsibleName === 'string' && typeof r.paperRef === 'string'
    && typeof r.deviceRecordedAt === 'string';
}

/** Lê uma lista guardada. JSON ilegível nunca é sobrescrito em silêncio: vai para uma cópia `.corrompido`. */
function readList<T extends QueuedRecord>(key: string, store: Store | null): T[] {
  if (!store) return [];
  let raw: string | null = null;
  try { raw = store.getItem(key); } catch { return []; }
  if (raw === null) return [];
  const parsed = parseList(raw);
  if (parsed.intact) return parsed.valid as T[];
  backupCorrupt(key, raw, store);
  return parsed.valid as T[];
}

function parseList(raw: string): { valid: QueuedRecord[]; intact: boolean } {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const valid = parsed.filter(isRecord);
      return { valid, intact: valid.length === parsed.length };
    }
  } catch { /* ilegível */ }
  return { valid: [], intact: false };
}

/** Raw já copiado nesta página, para não gerar uma cópia nova a cada leitura. */
const backedUp = new Map<string, string>();

/**
 * Guarda uma cópia do dado ilegível com carimbo de hora (nunca sobrescreve cópia anterior) e marca o aparelho.
 * Devolve false se a cópia não foi gravada.
 */
function backupCorrupt(key: string, raw: string, store: Store): boolean {
  if (backedUp.get(key) === raw) return true;
  try {
    store.setItem(UNREADABLE_KEY, '1');
    let backupKey = `${key}.corrompido.${Date.now()}`;
    for (let n = 1; store.getItem(backupKey) !== null; n += 1) backupKey = `${key}.corrompido.${Date.now()}-${n}`;
    store.setItem(backupKey, raw);
    if (store.getItem(backupKey) !== raw) return false;
    backedUp.set(key, raw);
    return true;
  } catch {
    return false;
  }
}

/** Há dado ilegível guardado neste aparelho (para avisar o suporte)? */
export function hasUnreadable(store: Store | null = defaultStore()): boolean {
  try { return store?.getItem(UNREADABLE_KEY) === '1'; } catch { return false; }
}

// ── Exclusão mútua entre abas ────────────────────────────
// `navigator.locks` quando existe; senão uma trava só desta aba. Envio: uma aba por vez (as outras pulam).
// Alterações na fila: curtas, em fila de espera, para duas abas não gravarem por cima uma da outra.
export const SEND_LOCK = 'gastrotag-contingency-sync';
export const QUEUE_LOCK = 'gastrotag-contingency-queue';

let sendBusy = false;
let queueTail: Promise<unknown> = Promise.resolve();

function webLocks(): { request: (name: string, options: object, cb: (lock: unknown) => Promise<unknown>) => Promise<unknown> } | null {
  try {
    const locks = (navigator as unknown as { locks?: { request?: unknown } }).locks;
    return locks && typeof locks.request === 'function' ? (locks as never) : null;
  } catch { return null; }
}

/** Roda `fn` com o envio exclusivo; devolve `{ ran: false }` se outro envio (desta ou de outra aba) já está em andamento. */
export async function withSendLock<T>(fn: () => Promise<T>): Promise<{ ran: true; value: T } | { ran: false }> {
  const locks = webLocks();
  if (locks) {
    let ran = false;
    let value: T | undefined;
    await locks.request(SEND_LOCK, { ifAvailable: true }, async (lock) => {
      if (!lock) return;
      ran = true;
      value = await fn();
    });
    return ran ? { ran: true, value: value as T } : { ran: false };
  }
  if (sendBusy) return { ran: false };
  sendBusy = true;
  try { return { ran: true, value: await fn() }; } finally { sendBusy = false; }
}

/** Roda `fn` (alteração curta da fila) com exclusão entre abas; espera a sua vez. */
export function withQueueLock<T>(fn: () => T): Promise<T> {
  const locks = webLocks();
  if (locks) return locks.request(QUEUE_LOCK, {}, async () => fn()) as Promise<T>;
  const run = queueTail.then(fn, fn);
  queueTail = run.catch(() => undefined);
  return run;
}

/** Grava e confere. Devolve false se o aparelho não guardou (cota cheia, modo privado). */
function writeList(key: string, list: unknown[], store: Store | null): boolean {
  if (!store) return false;
  // Nunca grava por cima de dado ilegível sem antes ter a cópia dele.
  try {
    const current = store.getItem(key);
    if (current !== null && !parseList(current).intact && !backupCorrupt(key, current, store)) return false;
  } catch { return false; }
  try {
    const json = JSON.stringify(list);
    store.setItem(key, json);
    return store.getItem(key) === json;
  } catch {
    return false;
  }
}

export const loadQueue = (store: Store | null = defaultStore()): QueuedRecord[] => readList<QueuedRecord>(QUEUE_KEY, store);
export const loadRejected = (store: Store | null = defaultStore()): RejectedRecord[] => readList<RejectedRecord>(REJECTED_KEY, store);

export function counts(store: Store | null = defaultStore()): { pending: number; rejected: number } {
  return { pending: loadQueue(store).length, rejected: loadRejected(store).length };
}

/** Texto do contador ("1 registro aguardando envio"). */
export function pendingText(n: number): string {
  return `${n} ${n === 1 ? 'registro aguardando' : 'registros aguardando'} envio`;
}
export function rejectedText(n: number): string {
  return `${n} ${n === 1 ? 'não aceito' : 'não aceitos'} — avise o gerente`;
}
export function sentText(n: number): string {
  return `${n} ${n === 1 ? 'registro enviado' : 'registros enviados'}`;
}

/** "T-0001": sequência por aparelho. */
export function formatPaperRef(n: number): string {
  return `T-${String(n).padStart(4, '0')}`;
}

function readSeq(store: Store | null): number {
  try {
    const n = Number(store?.getItem(SEQ_KEY));
    return Number.isInteger(n) && n >= 0 ? n : 0;
  } catch { return 0; }
}

/** Maior número já usado na fila ou nos não aceitos: a sequência nunca repete um código ainda guardado. */
function highestUsed(store: Store | null): number {
  const all = [...loadQueue(store), ...loadRejected(store)];
  return all.reduce((max, item) => {
    const match = /^T-(\d+)$/.exec(item.paperRef);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
}

export function nextPaperRef(store: Store | null = defaultStore()): string {
  return formatPaperRef(Math.max(readSeq(store), highestUsed(store)) + 1);
}

export type NewRecord = Omit<QueuedRecord, 'paperRef'>;

/**
 * Coloca na fila (ao fim) com o próximo código do aparelho. Devolve o item guardado, ou null se o aparelho
 * não conseguiu guardar: nesse caso a tela precisa mandar usar o papel, nunca dizer que ficou registrado.
 */
export function enqueue(record: NewRecord, store: Store | null = defaultStore()): QueuedRecord | null {
  const paperRef = nextPaperRef(store);
  const item: QueuedRecord = { ...record, paperRef };
  const queue = loadQueue(store);
  if (!writeList(QUEUE_KEY, [...queue, item], store)) return null;
  try { store?.setItem(SEQ_KEY, String(Number(paperRef.slice(2)))); } catch { /* a fila já reserva o número */ }
  return item;
}

/** Corpo do envio: sem os campos só de exibição. */
export function toSyncDTO(item: QueuedRecord, sentAt: Date = new Date()): ContingencySyncDTO {
  return {
    requestId: item.requestId,
    productId: item.productId,
    storageType: item.storageType,
    ...(item.lotId ? { lotId: item.lotId } : { lot: item.lot, originalExpiryDate: item.originalExpiryDate }),
    openedAt: item.openedAt,
    responsibleName: item.responsibleName,
    paperRef: item.paperRef,
    deviceRecordedAt: item.deviceRecordedAt,
    // Hora do aparelho NO ENVIO: o servidor compara com a dele para apontar relógio errado.
    deviceSentAt: sentAt.toISOString(),
  };
}

/** Sai da fila só depois de 2xx (inclusive o 200 de reenvio). Chame dentro de `withQueueLock`. */
export function removeSent(requestId: string, store: Store | null = defaultStore()): void {
  writeList(QUEUE_KEY, loadQueue(store).filter((item) => item.requestId !== requestId), store);
}

/** 4xx de regra: guarda em "não aceitos" ANTES de tirar da fila (um corte no meio duplica, não perde; o reenvio é idempotente). */
export function moveToRejected(requestId: string, reason: string, now: Date = new Date(), store: Store | null = defaultStore()): void {
  const item = loadQueue(store).find((entry) => entry.requestId === requestId);
  if (!item) return;
  const rejected = loadRejected(store).filter((entry) => entry.requestId !== requestId);
  const saved = writeList(REJECTED_KEY, [...rejected, { ...item, reason, rejectedAt: now.toISOString() }], store);
  // Sem conseguir guardar em "não aceitos", o item fica na fila (será tentado de novo): nunca perde.
  if (saved) removeSent(requestId, store);
}

/** "Já lancei no painel": só o gerente decide apagar um não aceito. */
export function dismissRejected(requestId: string, store: Store | null = defaultStore()): void {
  writeList(REJECTED_KEY, loadRejected(store).filter((entry) => entry.requestId !== requestId), store);
}

export type SendFailure = { kind: 'retry' } | { kind: 'reject'; message: string };

/** Rede, 5xx, 401 (a renovação da sessão cuida), 408 e 429 tentam depois; outro 4xx não vai mudar e vira "não aceito". */
export function classifySendFailure(status: number | undefined, message: string): SendFailure {
  if (status === undefined || status >= 500 || status === 401 || status === 408 || status === 429) return { kind: 'retry' };
  if (status >= 400 && status < 500) return { kind: 'reject', message };
  return { kind: 'retry' };
}

export interface SendResult { sent: number; rejected: number; stopped: boolean }

/**
 * Envia a fila em ordem, um por vez. `post` resolve em 2xx ou lança; `describeError` extrai status e mensagem.
 * Para na primeira falha de rede/5xx (o resto fica para depois, na mesma ordem).
 */
export async function sendQueue(
  post: (dto: ContingencySyncDTO) => Promise<void>,
  describeError: (err: unknown) => { status: number | undefined; message: string },
  store: Store | null = defaultStore(),
): Promise<SendResult> {
  const result: SendResult = { sent: 0, rejected: 0, stopped: false };
  // Sempre relê o primeiro da fila: nada em memória decide o que sai.
  for (let guard = 0; guard < 1000; guard += 1) {
    const [next] = loadQueue(store);
    if (!next) return result;
    try {
      await post(toSyncDTO(next));
      await withQueueLock(() => removeSent(next.requestId, store));
      result.sent += 1;
    } catch (err) {
      const { status, message } = describeError(err);
      const failure = classifySendFailure(status, message);
      if (failure.kind === 'retry') { result.stopped = true; return result; }
      await withQueueLock(() => moveToRejected(next.requestId, failure.message, new Date(), store));
      // Se não saiu da fila (sem espaço para os não aceitos), parar evita repetir para sempre.
      if (loadQueue(store).some((item) => item.requestId === next.requestId)) { result.stopped = true; return result; }
      result.rejected += 1;
    }
  }
  result.stopped = true;
  return result;
}

// ── Cópia local do catálogo ──────────────────────────────

/** `generatedAt` e `today` vêm do servidor (meta do catálogo): o dia da cozinha na hora da cópia. */
export interface CatalogCopy { savedAt: number; items: ContingencyCatalogItem[]; generatedAt?: string; today?: string }

export function saveCatalog(items: ContingencyCatalogItem[], now = Date.now(), store: Store | null = defaultStore(), meta?: { generatedAt?: string; today?: string }): void {
  try { store?.setItem(CATALOG_KEY, JSON.stringify({ savedAt: now, items, generatedAt: meta?.generatedAt, today: meta?.today } satisfies CatalogCopy)); } catch { /* sem espaço: a cópia anterior fica */ }
}

export function loadCatalog(store: Store | null = defaultStore()): CatalogCopy | null {
  try {
    const raw = store?.getItem(CATALOG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CatalogCopy> | null;
    if (!parsed || typeof parsed.savedAt !== 'number' || !Array.isArray(parsed.items)) return null;
    const items = parsed.items.filter((item): item is ContingencyCatalogItem =>
      !!item && typeof item.id === 'string' && typeof item.name === 'string' && !!item.days && typeof item.days === 'object');
    return {
      savedAt: parsed.savedAt, items,
      generatedAt: typeof parsed.generatedAt === 'string' ? parsed.generatedAt : undefined,
      today: typeof parsed.today === 'string' ? parsed.today : undefined,
    };
  } catch {
    return null;
  }
}

export function isCatalogStale(copy: CatalogCopy, now = Date.now()): boolean {
  return now - copy.savedAt > CATALOG_STALE_MS || now < copy.savedAt;
}

const STORAGE_ORDER: StorageType[] = ['REFRIGERADO', 'CONGELADO', 'AMBIENTE'];

/** Armazenamentos com prazo (> 0 dias) na cópia, na ordem Refrigerado, Congelado, Ambiente. */
export function catalogStorages(item: ContingencyCatalogItem): StorageType[] {
  return STORAGE_ORDER.filter((type) => (item.days?.[type] ?? 0) > 0);
}

export function catalogDays(item: ContingencyCatalogItem, storage: StorageType): number | null {
  const days = item.days?.[storage];
  return typeof days === 'number' && days > 0 ? days : null;
}

/** Produtos com algum prazo, filtrados por texto (nome e marca, sem acento) e categoria. */
export function searchCatalog(items: ContingencyCatalogItem[], term: string, category = ''): ContingencyCatalogItem[] {
  const needle = normalizeText(term);
  return items.filter((item) => {
    if (catalogStorages(item).length === 0) return false;
    if (category && item.category !== category) return false;
    return !needle || normalizeText(`${item.name} ${item.brand ?? ''}`).includes(needle);
  });
}

/** Lotes da cópia ainda dentro da validade pelo dia da cozinha do aparelho (a cópia pode ter horas ou dias). */
export function usableLots(item: ContingencyCatalogItem, today: string = kitchenDayOf()): ContingencyCatalogItem['lots'] {
  return [...(item.lots ?? [])]
    .filter((lot) => lot.expiryDate.slice(0, 10) >= today)
    .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
}

// ── Busca única: produto ou código da etiqueta ───────────

/** Se o texto digitado tem o formato do código da etiqueta (8 do alfabeto do código curto), devolve o código normalizado. */
export function asLabelCode(raw: string): string | null {
  return codeProblem(raw) === null ? normalizeCode(raw) : null;
}

// ── Validação local mínima ───────────────────────────────

export interface OfflineEntryInput {
  product: ContingencyCatalogItem | null;
  storage: StorageType | null;
  /** Lote da cópia escolhido OU validade digitada (YYYY-MM-DD). */
  lotId?: string;
  typedExpiry?: string;
  responsibleName: string;
}

/** Primeiro erro (pt-BR) ou null. O servidor ainda valida tudo de novo ao receber. */
export function validateOfflineEntry(input: OfflineEntryInput, today: string = kitchenDayOf()): string | null {
  const { product, storage } = input;
  if (!product) return 'Escolha o produto.';
  if (!storage) return 'Escolha o armazenamento.';
  if (catalogDays(product, storage) === null) return 'Este produto não tem prazo neste armazenamento.';
  if (input.lotId) {
    const lot = product.lots?.find((entry) => entry.id === input.lotId);
    if (!lot) return 'Lote não encontrado na lista deste aparelho.';
    if (lot.expiryDate.slice(0, 10) < today) return 'O lote já venceu. Digite a validade da embalagem.';
  } else if (input.typedExpiry) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.typedExpiry)) return 'Digite uma data real: dia, mês e ano.';
    if (input.typedExpiry < today) return 'A validade da embalagem já passou. Não use este produto.';
  } else {
    return 'Escolha o lote ou digite a validade da embalagem.';
  }
  const name = cleanName(input.responsibleName);
  if (name.length < 2) return 'Informe o responsável (mínimo 2 letras).';
  return null;
}

/** Responsável aceito pela API: 2..80. */
export function responsibleForSync(name: string): string {
  return cleanName(name).slice(0, 80);
}

const dayMonthTimeFormat = kitchenFormatter('pt-BR', {
  day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
});

/** "03/12 14:05" (hora da cozinha) para a tela "Escreva na etiqueta". */
export function formatDayMonthTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return dayMonthTimeFormat().format(date).replace(',', '');
}
