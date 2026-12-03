import type { Product, StorageType } from '@/types';
import { hasTemperature } from './temperature';
import { parseDate } from './date';

/**
 * Preferências do totem, guardadas só neste aparelho (localStorage).
 * Servem apenas para reduzir toques; as regras de validade e o cálculo continuam no backend.
 */
const NS = 'gastrotag:totem:';
const SHIFT_MS = 10 * 60 * 60 * 1000; // responsável expira após 10 h (troca de turno)
const MAX_RECENT_OPERATORS = 8;

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(NS + key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(NS + key, JSON.stringify(value));
  } catch {
    /* modo privado ou cota cheia: o totem segue funcionando sem memória */
  }
}

/** Temperatura sugerida (°C). Não é medição: o operador confirma a cada etiqueta. */
export { SUGGESTED_TEMPERATURE as DEFAULT_TEMP } from './temperature';

export const STORAGE_LABEL: Record<StorageType, string> = {
  REFRIGERADO: 'Refrigerado',
  CONGELADO: 'Congelado',
  AMBIENTE: 'Ambiente',
};

const ALL_STORAGES: StorageType[] = ['REFRIGERADO', 'CONGELADO', 'AMBIENTE'];

/** Armazenamentos que o produto aceita (prazo > 0), na ordem Refrigerado, Congelado, Ambiente. */
export function storagesOf(product: Pick<Product, 'daysValidRefrigerated' | 'daysValidFrozen' | 'daysValidAmbient'>): StorageType[] {
  const days: Record<StorageType, number> = {
    REFRIGERADO: product.daysValidRefrigerated,
    CONGELADO: product.daysValidFrozen,
    AMBIENTE: product.daysValidAmbient ?? 0,
  };
  const available = ALL_STORAGES.filter((type) => days[type] > 0);
  // Sem prazo no produto, o servidor ainda pode ter regra: deixa o cálculo decidir
  // (só com temperatura; Ambiente nunca entra por esse caminho).
  return available.length > 0 ? available : ALL_STORAGES.filter(hasTemperature);
}

/**
 * Próximo passo antes de imprimir: 'temperatura' (teclado numérico) ou 'imprimir'.
 * Ambiente nunca pede temperatura; os outros pedem até o operador confirmar.
 */
export function printStep(storage: StorageType, confirmedTemp: number | undefined): 'temperatura' | 'imprimir' {
  return hasTemperature(storage) && confirmedTemp === undefined ? 'temperatura' : 'imprimir';
}

// ── Responsável ──────────────────────────────────────────
export function cleanName(value: string): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, 100);
}

/** Operador do turno, guardado neste aparelho. Com PIN, traz também o id e o handlerToken. */
export interface OperatorSession {
  name: string;
  /** Preenchidos só quando o operador confirmou o PIN. */
  id?: string;
  handlerToken?: string;
  /** Fim da validade do handlerToken (ms desde 1970). */
  tokenExpiresAt?: number;
}

type SavedOperator = { name: string; at: number } & Partial<Pick<OperatorSession, 'id' | 'handlerToken' | 'tokenExpiresAt'>>;

/** Sessão válida do operador: some 10 h depois, ou antes se o token do PIN vencer antes. */
export function getOperatorSession(now = Date.now()): OperatorSession | null {
  const saved = read<SavedOperator | null>('operator', null);
  if (!saved || !saved.name) return null;
  if (now - saved.at > SHIFT_MS) return null;
  if (saved.handlerToken && saved.tokenExpiresAt !== undefined && now >= saved.tokenExpiresAt) return null;
  return { name: saved.name, id: saved.id, handlerToken: saved.handlerToken, tokenExpiresAt: saved.tokenExpiresAt };
}

export function getOperator(now = Date.now()): string {
  return getOperatorSession(now)?.name ?? '';
}

/** Token do operador confirmado por PIN; vazio quando o nome foi apenas digitado. */
export function getHandlerToken(now = Date.now()): string {
  return getOperatorSession(now)?.handlerToken ?? '';
}

/** Operador que confirmou o PIN: guarda o token junto do turno (mesma expiração, a menor entre as duas). */
export function rememberVerifiedOperator(
  operator: { id: string; name: string }, handlerToken: string, expiresAtIso: string, now = Date.now(),
): void {
  const parsed = Date.parse(expiresAtIso);
  const entry: SavedOperator = {
    name: cleanName(operator.name), at: now, id: operator.id, handlerToken,
    // Sem data válida, o turno de 10 h continua valendo como limite.
    tokenExpiresAt: Number.isNaN(parsed) ? now + SHIFT_MS : Math.min(parsed, now + SHIFT_MS),
  };
  write('operator', entry);
  clearOperatorNeedsConfirm(); // escolheu quem é: não precisa perguntar de novo
}

/** Esquece o operador só se ele tem handlerToken (o token é da sessão que o gerou); nome digitado pode ficar. */
export function clearVerifiedOperator(): void {
  if (read<SavedOperator | null>('operator', null)?.handlerToken) clearOperator();
}

/** Esquece o operador do turno (ex.: o servidor recusou o token). */
export function clearOperator(): void {
  try {
    localStorage.removeItem(NS + 'operator');
  } catch {
    /* sem armazenamento: nada a limpar */
  }
  clearOperatorNeedsConfirm();
}

// ── Confirmação do responsável ───────────────────────────
// O responsável fica salvo por até 10 h, mas quem chega depois não pode gravar em nome dele sem
// perceber. Quando o totem volta ao início por inatividade (ou é aberto com operador salvo), o
// aparelho PERGUNTA "Você é X?" antes de gravar. O operador não é apagado; a pergunta só some
// quando a pessoa confirma ou troca. Guardado à parte do operador; sem operador válido, nunca vale.
const NEEDS_CONFIRM_KEY = 'operatorNeedsConfirm';

/** Há operador válido salvo e a pergunta ainda não foi respondida? */
export function getOperatorNeedsConfirm(now = Date.now()): boolean {
  return read<boolean>(NEEDS_CONFIRM_KEY, false) === true && getOperatorSession(now) !== null;
}

/** Inatividade ou abertura do totem: passa a perguntar. Só vale com operador salvo. Devolve o novo estado. */
export function markOperatorNeedsConfirm(now = Date.now()): boolean {
  if (getOperatorSession(now) === null) return false;
  write(NEEDS_CONFIRM_KEY, true);
  return true;
}

/** "Sim, sou eu", troca de responsável ou operador limpo. */
export function clearOperatorNeedsConfirm(): void {
  try {
    localStorage.removeItem(NS + NEEDS_CONFIRM_KEY);
  } catch {
    /* sem armazenamento: nada a limpar */
  }
}

/** Primeiro nome para o botão "Sim, sou Maria". */
export function firstName(name: string): string {
  return cleanName(name).split(' ')[0] ?? '';
}

/**
 * Executa a ação já, ou adia para a pergunta "Você é X?". Devolve o resultado da ação
 * (ou undefined quando a pergunta abriu e a ação ficou à espera do "Sim").
 */
export function runGuarded<T>(needsConfirm: boolean, action: () => T, ask: () => void): T | undefined {
  if (needsConfirm) { ask(); return undefined; }
  return action();
}

export function getRecentOperators(): string[] {
  return read<string[]>('operators', []);
}

export function rememberOperator(name: string, now = Date.now()): void {
  const clean = cleanName(name);
  if (!clean) return;
  write('operator', { name: clean, at: now }); // nome digitado: sem PIN, sem token
  clearOperatorNeedsConfirm();
  const recents = getRecentOperators().filter((n) => n.toLowerCase() !== clean.toLowerCase());
  write('operators', [clean, ...recents].slice(0, MAX_RECENT_OPERATORS));
}

// ── Lote / armazenamento por produto ─────────────────────
/** Registrado quando a embalagem não mostra o lote, para não inventar um código. */
export const UNREADABLE_LOT = 'NÃO INFORMADO';

export function getLastStorage(productId: string): StorageType | null {
  return read<Record<string, StorageType>>('storage', {})[productId] ?? null;
}

export function rememberChoices(productId: string, storage: StorageType): void {
  write('storage', { ...read<Record<string, StorageType>>('storage', {}), [productId]: storage });
  write('usage', { ...read<Record<string, number>>('usage', {}), [productId]: Date.now() });
}

/** productId → timestamp da última etiqueta feita neste totem */
export function getUsage(): Record<string, number> {
  return read<Record<string, number>>('usage', {});
}

// ── Formatação ───────────────────────────────────────────
export function normalizeText(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

export function weekdayShort(iso: string): string {
  return new Intl.DateTimeFormat('pt-BR', { weekday: 'short' })
    .format(parseDate(iso))
    .replace('.', '');
}

/** "2512", "25122026" → "25/12", "25/12/2026" (dígitos digitados no teclado de data) */
export function formatDateDraft(digits: string): string {
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join('/');
}

/** "25122026" ou "251226" → "2026-12-25". Retorna null se a data não existir. */
export function parseDateDraft(digits: string): string | null {
  const match = /^(\d{2})(\d{2})(\d{2}|\d{4})$/.exec(digits);
  if (!match) return null;
  const [, day, month, yearText] = match;
  const year = Number(yearText.length === 2 ? `20${yearText}` : yearText);
  const date = new Date(Date.UTC(year, Number(month) - 1, Number(day)));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== Number(month) - 1 || date.getUTCDate() !== Number(day)) {
    return null;
  }
  return date.toISOString().slice(0, 10);
}

/** "2026-12-25" → "25122026" (valor inicial do teclado de data) */
export function dateDraft(iso: string): string {
  return iso.split('-').reverse().join('');
}

export interface StorageOption { type: StorageType; hasDays: boolean }

/**
 * Armazenamentos do painel: os 3 sempre aparecem (uma regra ativa pode dar prazo mesmo com 0 dias no produto,
 * e o servidor decide no preview). Com prazo no produto vêm primeiro; os sem prazo, por último.
 */
export function storageOptions(product: Pick<Product, 'daysValidRefrigerated' | 'daysValidFrozen' | 'daysValidAmbient'>): StorageOption[] {
  const days: Record<StorageType, number> = {
    REFRIGERADO: product.daysValidRefrigerated,
    CONGELADO: product.daysValidFrozen,
    AMBIENTE: product.daysValidAmbient ?? 0,
  };
  const all = ALL_STORAGES.map((type) => ({ type, hasDays: days[type] > 0 }));
  return [...all.filter((o) => o.hasDays), ...all.filter((o) => !o.hasDays)];
}

export const NO_DAYS_NOTE = 'Sem prazo no produto: só funciona se houver regra';

export type PrintBlockInput = {
  hasSource: boolean;
  preview: 'loading' | 'ok' | 'error';
  ruleRequired?: boolean;
  expiryPending?: boolean;
  submitting?: boolean;
};

/** Por que o botão grande de imprimir está apagado (2ª linha do botão). `null` = não há bloqueio a explicar. */
export function printBlockReason(input: PrintBlockInput): string | null {
  if (input.submitting) return null;
  if (!input.hasSource) return 'Escolha a embalagem em mãos';
  if (input.preview === 'loading') return 'Calculando a data de descarte…';
  if (input.preview === 'error') return input.ruleRequired ? 'Sem prazo validado: chame o gerente' : 'Não deu para calcular: veja o aviso acima';
  if (input.expiryPending) return 'Toque em “Conferi na embalagem” acima';
  return null;
}
