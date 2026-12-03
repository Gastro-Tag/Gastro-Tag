import type { Label, RuleSourceType } from '@/types';
import { formatBR, weekdayShort } from './date';
import { getKitchenPrintName, getLabelTemplate, loadLabelTemplateId, type LabelTemplate } from './labelTemplates';

export function esc(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]!);
}

function safeLogoSource(value: string | null): string {
  if (!value) return '/logo.png';
  if (value === '/logo.png') return '/logo.png';
  if (/^data:image\/(?:png|jpeg|webp);base64,[a-z\d+/=]+$/i.test(value)) return value;
  return '/logo.png';
}

const PAGE_STYLE_ID = 'print-page-style';
/** Classe do body enquanto há etiqueta na área de impressão; o CSS só esconde o app com ela. */
export const PRINTING_CLASS = 'printing-label';
const SAFETY_CLEANUP_MS = 120_000;

let pendingCleanup: (() => void) | null = null;

function clearPrintArea(): void {
  pendingCleanup?.();
  pendingCleanup = null;
  document.getElementById('print-root')?.replaceChildren();
  document.getElementById(PAGE_STYLE_ID)?.remove();
  document.body.classList.remove(PRINTING_CLASS);
}

function injectPageStyle(template: LabelTemplate): void {
  const style = document.createElement('style');
  style.id = PAGE_STYLE_ID;
  style.textContent = template.widthMm && template.heightMm
    ? `@page { size: ${template.widthMm}mm ${template.heightMm}mm; margin: 0; }`
    : '@page { size: auto; margin: 12mm; }';
  document.head.appendChild(style);
}

// Reduz a fonte do nome conforme o tamanho do texto, para nomes longos caberem sem corte.
function nameFontPt(name: string, steps: [number, number, number]): number {
  if (name.length <= 24) return steps[0];
  if (name.length <= 44) return steps[1];
  return steps[2];
}

const NO_RULE_TEXT = 'Prazo sem regra validada';
// Modelos pequenos: textos curtos (o tipo da fonte, nunca o texto livre).
const NO_RULE_SHORT_TEXT = 'SEM REGRA VALIDADA';
const NO_RULE_MINIMAL_TEXT = 'S/ REGRA';
const SOURCE_TYPE_SHORT: Record<RuleSourceType, string> = {
  NORMA_LEGAL: 'Norma',
  REFERENCIA_TECNICA: 'Ref. técnica',
  FABRICANTE: 'Fabricante',
  PROCEDIMENTO_INTERNO: 'Proc. interno',
};

/** Validade do fabricante (DD/MM/AAAA); vazia quando a etiqueta não tem. */
function manufacturerExpiry(label: Label): string {
  return label.originalExpiryDate ? esc(formatBR(label.originalExpiryDate)) : '';
}

/** "3 dias · Fabricante" no 60×40; "SEM REGRA VALIDADA" (60×40) ou "S/ REGRA" (50×30) sem regra. */
function ruleShort(label: Label, minimal: boolean): string {
  if (!label.ruleId) return `<span class="pt-cap">${minimal ? NO_RULE_MINIMAL_TEXT : NO_RULE_SHORT_TEXT}</span>`;
  if (minimal) return '';
  const type = label.rule?.sourceType;
  const source = type ? SOURCE_TYPE_SHORT[type] : undefined;
  const days = label.shelfLifeDays != null ? `${esc(label.shelfLifeDays)} dias` : '';
  return `<span class="pt-ruleshort">${[days, source && esc(source)].filter(Boolean).join(' · ')}</span>`;
}
const PARENT_CAP_TEXT = 'Data limitada pela etiqueta de origem.';

/** Linha de origem das etiquetas filhas; vazia nas demais. `short` é para o 60×40. */
function fractionLine(label: Label, short: boolean): string {
  const code = label.parent?.shortCode;
  if (!code) return '';
  if (short) return `Frac. de ${esc(code)}`;
  const day = label.fractionedAt ? ` em ${esc(formatBR(label.fractionedAt).slice(0, 5))}` : '';
  return `Fracionado de ${esc(code)}${day}`;
}

/**
 * Bloco preto com o dia da semana do descarte. É SVG inline (conteúdo), não `background`: com "gráficos de fundo"
 * desligado no navegador o preto ainda sai e o texto branco continua legível. Vazio se a data for inválida.
 */
export function weekdayBlock(discardAt: string): string {
  const day = weekdayShort(discardAt);
  if (!day) return '';
  return `<svg class="pt-wd print-wd" viewBox="0 0 30 20" role="img" aria-label="${esc(day)}" xmlns="http://www.w3.org/2000/svg">`
    + `<rect width="30" height="20" rx="1.5" fill="#000"/>`
    + `<text x="15" y="14" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="11" fill="#fff">${esc(day)}</text></svg>`;
}

function storageLabel(label: Label): string {
  if (label.storageType === 'AMBIENTE') return 'Ambiente';
  return label.storageType === 'REFRIGERADO' ? 'Refrigerado' : 'Congelado';
}

/** Ambiente não tem temperatura: o texto "Ambiente" ocupa o lugar do armazenamento e a linha de temperatura some. */
function isAmbient(label: Label): boolean {
  return label.storageType === 'AMBIENTE';
}

/** Rótulo curto do modelo 50×30. */
function storageShort(label: Label): string {
  if (isAmbient(label)) return 'Ambiente';
  return label.storageType === 'REFRIGERADO' ? 'Refrig.' : 'Congel.';
}

// Dia e hora da cozinha (mesmo fuso do formatDateTimeBR): en-CA formata o dia como YYYY-MM-DD.
const KITCHEN_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Manaus', year: 'numeric', month: '2-digit', day: '2-digit' });
const KITCHEN_TIME = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Manaus', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
// Só um instante de verdade (com hora) serve: uma data pura em createdAt viraria "00:00", hora falsa.
const TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/**
 * Hora do registro da etiqueta (HH:mm, America/Manaus), só quando é verdadeira para a abertura: a abertura do dia
 * é o mesmo dia da cozinha do registro. Abertura retroativa (ou qualquer dado duvidoso) devolve null: a etiqueta
 * leva só a data. A hora é a do registro no sistema, não a de quando o produto foi aberto de fato.
 */
export function openingTime(label: Pick<Label, 'openedAt' | 'createdAt'> & Partial<Pick<Label, 'parentLabelId' | 'parent' | 'fractionedAt'>>): string | null {
  // Filha do Dividir: o createdAt é a hora do Dividir, não a da abertura do produto.
  if (label.parentLabelId || label.parent || label.fractionedAt) return null;
  const created = label.createdAt;
  if (typeof created !== 'string' || !TIMESTAMP_PATTERN.test(created)) return null;
  const instant = new Date(created);
  if (Number.isNaN(instant.getTime())) return null;
  const openedDay = typeof label.openedAt === 'string' ? label.openedAt.slice(0, 10) : '';
  if (!openedDay || openedDay !== KITCHEN_DAY.format(instant)) return null;
  return KITCHEN_TIME.format(instant);
}

/** Data de abertura, com a hora do registro quando ela vale (`showTime` é a permissão do ajuste automático). */
function openedHtml(label: Label, showTime = true): string {
  const time = showTime ? openingTime(label) : null;
  return `${esc(formatBR(label.openedAt))}${time ? ` <span class="pt-time">${esc(time)}</span>` : ''}`;
}

/** Fornecedor do lote cadastrado (vazio quando não há: validade informada na hora e etiquetas antigas). */
function supplierOf(label: Label): string {
  return typeof label.lotSupplier === 'string' ? label.lotSupplier.trim() : '';
}

export function fullLabel(label: Label, logo: string, kitchenName: string | null = null): string {
  const name = label.productName ?? label.product?.name ?? '';
  const brand = label.productBrand ?? label.product?.brand ?? '';
  const source = (label.ruleId && (label.ruleSource ?? label.rule?.source)) || `Prazo informado no produto (${label.shelfLifeDays ?? '—'} dias)`;
  return `
    <article class="print-label">
      ${kitchenName ? `<div class="print-kitchen">${esc(kitchenName)}</div>` : ''}
      <header class="print-header">
        <span>Etiqueta de Identificação</span>
        <span class="print-code">Cód: ${esc(label.shortCode)}</span>
      </header>
      <section class="print-content">
        <div class="print-logo"><img src="${esc(logo)}" alt="GastroTag" /></div>
        <h1>${esc(name)}</h1>
        <p class="print-brand">Marca: ${esc(brand)}</p>
        <dl class="print-grid">
          <div><dt>Lote</dt><dd>${esc(label.lot)}</dd></div>
          <div><dt>Data de abertura</dt><dd>${openedHtml(label)}</dd></div>
          <div><dt>Armazenamento</dt><dd>${storageLabel(label)}</dd></div>
          ${isAmbient(label) ? '' : `<div><dt>Temperatura</dt><dd>${esc(label.storageTemp)}</dd></div>`}
          ${manufacturerExpiry(label) ? `<div><dt>Val. fabricante</dt><dd>${manufacturerExpiry(label)}</dd></div>` : ''}
          ${supplierOf(label) ? `<div class="print-wide"><dt>Fornecedor</dt><dd>${esc(supplierOf(label))}</dd></div>` : ''}
        </dl>
        <div class="print-discard">
          <span>Descartar em</span>
          <div class="pt-dline"><strong>${esc(formatBR(label.discardAt))}</strong>${weekdayBlock(label.discardAt)}</div>
        </div>
        <p class="print-rule">Prazo aplicado: ${esc(label.shelfLifeDays ?? '—')} dias. Fonte: ${esc(source)}.</p>
        ${label.parent ? `<p class="print-cap">${fractionLine(label, false)}</p>` : ''}
        ${label.cappedByParent ? `<p class="print-cap">${PARENT_CAP_TEXT}</p>` : ''}
        ${label.ruleId ? '' : `<p class="print-cap">${NO_RULE_TEXT}</p>`}
        ${label.cappedByOriginalExpiry ? '<p class="print-cap">Data limitada pela validade original do fabricante.</p>' : ''}
        <div class="print-signature">
          <span>Responsável pela manipulação: <strong>${esc(label.responsibleName || '—')}</strong></span>
          <div></div>
          <small>Assinatura do Manipulador</small>
        </div>
      </section>
    </article>`;
}

// A data de descarte não entra nesta escala nos modelos 60×40 e 50×30 (tamanho fixo no CSS).
// Escala mínima de fonte do ajuste automático; abaixo disso a etiqueta cresce (ver pt-grow).
const SCALE_STEP = 0.05;
const SCALE_MIN = 0.5;

// Piso da data de descarte nos modelos pequenos (fração do tamanho normal, 22→18 pt e 16→14 pt):
// só é usado quando, sem ele, a etiqueta cresceria ou perderia o armazenamento.
const DATE_FLOOR: Partial<Record<LabelTemplate['variant'], number>> = { short: 18 / 22, minimal: 14 / 16 };

const LONG_LOT_CHARS = 12;

/**
 * `time`, `kitchen` e `supplier` são permissões do ajuste automático (padrão: permitido); o dado só sai se existir.
 * `kitchenName` e o fornecedor só valem no modelo completo (100×60); a hora vale em todos, se couber.
 */
interface CompactOptions {
  scale?: number; grow?: boolean; storage?: boolean; dateScale?: number;
  time?: boolean; kitchen?: boolean; supplier?: boolean; kitchenName?: string | null;
}

export function compactLabel(label: Label, template: LabelTemplate, logo: string, options: CompactOptions = {}): string {
  const { scale = 1, grow = false, storage = true, dateScale = 1, time = true, kitchen = true, supplier = true, kitchenName = null } = options;
  const name = label.productName ?? label.product?.name ?? '';
  const brand = label.productBrand ?? label.product?.brand ?? '';
  const source = (label.ruleId && (label.ruleSource ?? label.rule?.source)) || `Prazo informado no produto (${label.shelfLifeDays ?? '—'} dias)`;
  const full = template.variant === 'full';
  const minimal = template.variant === 'minimal';
  const nameSize = nameFontPt(name, full ? [14, 12, 10] : minimal ? [9, 8, 7] : [11, 9, 7.5]);
  const expiry = manufacturerExpiry(label);
  const openedValue = openedHtml(label, time);
  const kitchenHtml = full && kitchen && kitchenName ? `<p class="pt-kitchen">${esc(kitchenName)}</p>` : '';
  const supplierValue = full && supplier ? supplierOf(label) : '';
  const supplierItem = supplierValue ? `<div class="pt-wide"><dt>Fornecedor</dt><dd>${esc(supplierValue)}</dd></div>` : '';
  const logoHtml = `<img class="pt-logo" src="${esc(logo)}" alt="GastroTag" />`;
  const noRule = label.ruleId ? '' : `<p class="pt-cap">${NO_RULE_TEXT}</p>`;
  const cap = label.cappedByOriginalExpiry
    ? '<p class="pt-cap">Data limitada pela validade original do fabricante.</p>' : '';
  // 50×30 não tem espaço: sem mudança.
  const parentCap = full && label.cappedByParent ? `<p class="pt-cap">${PARENT_CAP_TEXT}</p>` : '';
  const fraction = parentCap + (!minimal && label.parent ? `<p class="pt-cap">${fractionLine(label, !full)}</p>` : '');
  const open = `class="print-label print-thermal print-${template.id}${grow ? ' pt-grow' : ''}" style="--pt-scale:${scale};--pt-ds:${dateScale}"`;
  const title = `<h1 style="font-size:max(6pt, calc(${nameSize}pt * var(--pt-scale, 1)))">${esc(name)}</h1>`;
  const dateHtml = `<strong>${esc(formatBR(label.discardAt))}</strong>`;
  // 60×40: a data (22 pt) ocupa a largura toda; o bloco do dia vai na linha do "Descartar em". Nos demais, ao lado da data.
  const discard = template.variant === 'short'
    ? `<div class="pt-discard"><div class="pt-dtop"><span>Descartar em</span>${weekdayBlock(label.discardAt)}</div><div class="pt-dline">${dateHtml}</div></div>`
    : `<div class="pt-discard"><span>Descartar em</span><div class="pt-dline">${dateHtml}${weekdayBlock(label.discardAt)}</div></div>`;
  if (!full) {
    const temp = esc(label.storageTemp);
    // 50×30: armazenamento e validade do fabricante dividem uma linha de duas colunas.
    const storageItem = minimal
      ? (storage ? `<div><dd>${isAmbient(label) ? storageShort(label) : `${storageShort(label)} ${temp}`}</dd></div>` : '')
      : `<div class="pt-wide"><dt>Armazenamento</dt><dd>${isAmbient(label) ? storageLabel(label) : `${storageLabel(label)}, ${temp}`}</dd></div>`;
    // 60×40 com lote longo: o lote ocupa a linha toda e a validade do fabricante divide a linha da abertura.
    const longLot = !minimal && label.lot.length > LONG_LOT_CHARS;
    const expiryItem = expiry ? `<div${minimal || longLot ? '' : ' class="pt-wide"'}><dt>${minimal ? 'Val.' : 'Val. fab.'}</dt><dd>${expiry}</dd></div>` : '';
    return `
    <article ${open}>
      ${title}
      ${discard}
      <dl class="pt-grid">
        <div${longLot ? ' class="pt-wide"' : ''}><dt>Lote</dt><dd>${esc(label.lot)}</dd></div>
        <div><dt>${minimal ? 'Abert.' : 'Abertura'}</dt><dd>${openedValue}</dd></div>
        ${longLot ? expiryItem + storageItem : storageItem + expiryItem}
      </dl>
      ${fraction}
      <p class="pt-resp">${minimal ? 'Resp.' : 'Responsável'}: <strong>${esc(label.responsibleName || '—')}</strong></p>
      <div class="pt-foot">${ruleShort(label, minimal)}<span class="pt-code">Cód: ${esc(label.shortCode)}</span></div>
    </article>`;
  }
  return `
    <article ${open}>
      ${kitchenHtml}
      <div class="pt-top">
        ${logoHtml}
        <div class="pt-id">
          ${title}
          <p class="pt-brand">Marca: ${esc(brand)}</p>
        </div>
      </div>
      ${discard}
      <dl class="pt-grid">
        <div><dt>Lote</dt><dd>${esc(label.lot)}</dd></div>
        <div><dt>Abertura</dt><dd>${openedValue}</dd></div>
        <div><dt>Armazenamento</dt><dd>${storageLabel(label)}</dd></div>
        ${isAmbient(label) ? '' : `<div><dt>Temperatura</dt><dd>${esc(label.storageTemp)}</dd></div>`}
        ${expiry ? `<div><dt>Val. fab.</dt><dd>${expiry}</dd></div>` : ''}
        ${supplierItem}
      </dl>
      <p class="pt-rule">Prazo aplicado: ${esc(label.shelfLifeDays ?? '—')} dias. Fonte: ${esc(source)}.</p>
      ${fraction}
      ${noRule}
      ${cap}
      <p class="pt-resp">Responsável pela manipulação: <strong>${esc(label.responsibleName || '—')}</strong></p>
      <div class="pt-foot">
        <div class="pt-sign"><small>Assinatura do Manipulador</small></div>
        <span class="pt-code">Cód: ${esc(label.shortCode)}</span>
      </div>
    </article>`;
}

/** Retângulos mínimos para a checagem de largura (testável sem layout real). */
interface Box { left: number; right: number }

/** O conteúdo cabe na área útil (sem o padding) da faixa? Tolerância de 0,5 px. */
export function boxFits(inner: Box, outer: Box, paddingLeft: number, paddingRight: number): boolean {
  return inner.left >= outer.left + paddingLeft - 0.5 && inner.right <= outer.right - paddingRight + 0.5;
}

/** A linha data + dia da semana cabe dentro da faixa do descarte? (O excesso ficaria escondido no padding do article.) */
export function discardLineFits(article: HTMLElement): boolean {
  const band = article.querySelector<HTMLElement>('.pt-discard');
  const line = article.querySelector<HTMLElement>('.pt-dline');
  if (!band || !line) return true;
  const style = getComputedStyle(band);
  const a = band.getBoundingClientRect();
  const b = line.getBoundingClientRect();
  return boxFits(b, a, parseFloat(style.paddingLeft) || 0, parseFloat(style.paddingRight) || 0);
}

interface CompactFit { options: CompactOptions }

// Acréscimos da rodada W2 (hora, nome da cozinha, fornecedor): nunca empurram o resto. Um nível só vale se a escala
// resultante for >= a escala medida sem acréscimos (a data não encolhe por causa deles), com armazenamento e data inteira.

const SUPPLIER_MIN_SCALE = 0.8;
// "Um passo" do fornecedor = 0,1 de escala (ex.: 1,0 → 0,9).
const SUPPLIER_STEP = 0.1;

interface Extras { time: boolean; kitchen: boolean; supplier: boolean }

/**
 * Combinações de acréscimos a tentar, da mais completa à mais enxuta (sem nenhum acréscimo = caminho de sempre).
 * Ordem de cessão: primeiro a hora, depois o nome da cozinha; o fornecedor (dado de rastreio) é o último a sair.
 */
export function extrasLevels(label: Label, template: LabelTemplate, kitchenName: string | null): Extras[] {
  const full = template.variant === 'full';
  const all: Extras = { time: openingTime(label) !== null, kitchen: full && !!kitchenName, supplier: full && supplierOf(label) !== '' };
  const steps: Extras[] = [all, { ...all, time: false }, { ...all, time: false, kitchen: false }];
  const seen = new Set<string>();
  return steps.filter((step) => {
    const key = `${step.time}${step.kitchen}${step.supplier}`;
    if (seen.has(key) || key === 'falsefalsefalse') return false;
    seen.add(key);
    return true;
  });
}

// Mede a etiqueta térmica fora da tela e reduz a escala da fonte até caber na altura.
// Na mínima, armazenamento/temperatura só ficam se couberem. Se nem na escala mínima
// couber, deixa a altura crescer (o resto sai na etiqueta seguinte), sem cortar nada.
export function fitCompact(label: Label, template: LabelTemplate, logo: string, kitchenName: string | null = null): CompactFit {
  const probe = document.createElement('div');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText = 'position:fixed;left:-10000px;top:0;visibility:hidden;pointer-events:none;';
  const limit = document.createElement('div');
  limit.style.cssText = `height:${(template.heightMm ?? 0) - 0.5}mm;width:1px;`;
  const stage = document.createElement('div');
  probe.append(limit, stage);
  document.body.appendChild(probe);
  const tryFit = (storage: boolean, dateScale: number, extras: Extras, minScale = SCALE_MIN): number | null => {
    const maxHeight = limit.getBoundingClientRect().height;
    for (let scale = 1; scale >= minScale - 1e-9; scale = Math.round((scale - SCALE_STEP) * 100) / 100) {
      stage.innerHTML = compactLabel(label, template, logo, { scale, storage, dateScale, kitchenName, ...extras });
      const article = stage.firstElementChild as HTMLElement;
      article.style.height = 'auto';
      if (article.getBoundingClientRect().height <= maxHeight + 0.5 && article.scrollWidth <= article.clientWidth + 1 && discardLineFits(article)) return scale;
    }
    return null;
  };
  try {
    // Ordem de cessão nos modelos pequenos: primeiro os outros textos encolhem; depois a data cai ao piso;
    // só então (50×30) some o armazenamento.
    const floor = DATE_FLOOR[template.variant];
    const dateSteps = floor ? [1, floor] : [1];
    // Acréscimos primeiro, com data inteira e armazenamento; se não couberem assim, saem antes de qualquer cessão.
    const none: Extras = { time: false, kitchen: false, supplier: false };
    const baseScale = tryFit(true, 1, none);
    if (baseScale !== null) {
      for (const extras of extrasLevels(label, template, kitchenName)) {
        // Só o fornecedor (dado que a CVS 3/2026 pede) pode descer UM passo abaixo da escala base, nunca abaixo de 0,8.
        const supplierOnly = !extras.time && !extras.kitchen && extras.supplier;
        const minScale = supplierOnly ? Math.max(Math.round((baseScale - SUPPLIER_STEP) * 100) / 100, SUPPLIER_MIN_SCALE) : baseScale;
        const scale = tryFit(true, 1, extras, Math.min(minScale, baseScale));
        if (scale !== null) return { options: { scale, storage: true, dateScale: 1, kitchenName, ...extras } };
      }
    }
    for (const storage of template.variant === 'minimal' ? [true, false] : [true]) {
      for (const dateScale of dateSteps) {
        const scale = tryFit(storage, dateScale, none);
        if (scale !== null) return { options: { scale, storage, dateScale, kitchenName, ...none } };
      }
    }
    return { options: { scale: SCALE_MIN, grow: true, storage: template.variant !== 'minimal', dateScale: floor ?? 1, kitchenName, ...none } };
  } finally {
    probe.remove();
  }
}

/** Uma etiqueta (com cópias) ou várias (ex.: filhas de um fracionamento) em uma única impressão. */
export function printLabel(labelOrLabels: Label | Label[], logoUrl: string | null, copies = 1): void {
  const labels = Array.isArray(labelOrLabels) ? labelOrLabels : [labelOrLabels];
  const label = labels[0];
  if (!label) return;
  const root = document.getElementById('print-root');
  if (!root) throw new Error('Área de impressão não encontrada.');

  // Limpa qualquer etiqueta anterior que ainda estivesse na área de impressão.
  clearPrintArea();

  const template = getLabelTemplate(loadLabelTemplateId());
  const logo = safeLogoSource(logoUrl);
  // Nome da cozinha: só A4 e 100×60 usam; se o /auth/me falhou, fica nulo e a etiqueta sai sem a linha.
  const kitchenName = getKitchenPrintName();
  const fit = template.compact && template.widthMm && template.heightMm ? fitCompact(label, template, logo, kitchenName) : null;
  const render = (item: Label) => (template.compact
    ? compactLabel(item, template, logo, fit?.options)
    : fullLabel(item, logo, kitchenName));
  const count = Math.min(Math.max(Math.trunc(copies) || 1, 1), 20);
  root.innerHTML = labels.flatMap((item) => Array.from({ length: count }, () => render(item))).join('');
  injectPageStyle(template);
  document.body.classList.add(PRINTING_CLASS);

  // Em alguns navegadores (Chrome Android, modo quiosque) print() não bloqueia:
  // a área só pode ser limpa quando a impressão termina (afterprint), com um tempo de segurança como reserva.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cleanup = () => {
    window.removeEventListener('afterprint', onAfterPrint);
    if (timer) clearTimeout(timer);
    if (pendingCleanup === cleanup) pendingCleanup = null;
    root.replaceChildren();
    document.getElementById(PAGE_STYLE_ID)?.remove();
    document.body.classList.remove(PRINTING_CLASS);
  };
  function onAfterPrint() { cleanup(); }
  window.addEventListener('afterprint', onAfterPrint);
  timer = setTimeout(cleanup, SAFETY_CLEANUP_MS);
  pendingCleanup = cleanup;

  try {
    window.print();
  } catch (error) {
    cleanup();
    throw error;
  }
}

const TEST_DAYS_AHEAD = 2;

function kitchenToday(now: Date): string {
  return KITCHEN_DAY.format(now);
}

/** Etiqueta fictícia só para testar a impressora; nunca vai à API. A data é o dia da cozinha (America/Manaus). */
export function buildTestLabel(now: Date = new Date()): Label {
  const today = kitchenToday(now);
  const discard = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1, Number(today.slice(8, 10)) + TEST_DAYS_AHEAD))
    .toISOString().slice(0, 10);
  return {
    id: 'teste', shortCode: 'TESTE', productId: 'teste', userId: 'teste', lot: 'TESTE',
    openedAt: today, discardAt: discard, storageType: 'REFRIGERADO', storageTemp: '4,0 °C',
    productName: 'TESTE — NÃO USAR', productBrand: 'Etiqueta de teste', responsibleName: 'Teste de impressão',
    // createdAt com a hora de agora e abertura = hoje: a etiqueta de teste exercita também a linha com hora.
    shelfLifeDays: TEST_DAYS_AHEAD, ruleId: null, rule: null, printCount: 0, createdAt: now.toISOString(), status: 'ATIVA',
  } as unknown as Label;
}

/** Imprime a etiqueta de teste no modelo vigente (exceção do aparelho > padrão da cozinha > A4). Sem chamada à API. */
export function printTestLabel(): void {
  printLabel(buildTestLabel(), null);
}
