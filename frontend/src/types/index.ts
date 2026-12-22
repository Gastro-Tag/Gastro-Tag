import type { LabelTemplateId } from '@/utils/labelTemplates';

// ── API envelope ───────────────────────────────────────
export interface ApiResponse<T> {
  success: boolean;
  data:    T;
}

export interface PaginatedResponse<T> {
  success:  boolean;
  data:     T[];
  meta: {
    total:      number;
    page:       number;
    limit:      number;
    totalPages: number;
    hasNext:    boolean;
    hasPrev:    boolean;
  };
}

// ── Auth ────────────────────────────────────────────────
export type UserRole = 'ADMIN' | 'OPERATOR';

export interface User {
  id:    string;
  name:  string;
  email: string;
  role:  UserRole;
}

export interface ManagedUser extends User {
  active:    boolean;
  createdAt: string;
  /** Tem PIN de operador definido (o PIN em si nunca vem do servidor). */
  hasPin?:   boolean;
  /** Dados pessoais já removidos (nome, e-mail e PIN anonimizados; conta desativada). */
  pseudonymized?: boolean;
}

export interface CreateUserDTO {
  name:     string;
  email:    string;
  role:     UserRole;
  password: string;
}

export interface AuthTokens {
  accessToken:  string;
  refreshToken: string;
  user?:        User;
}

// ── Product ─────────────────────────────────────────────
export type ProductStatus = 'all' | 'valid' | 'expiring' | 'expired' | 'recent' | 'no_lot';
export type StorageType   = 'REFRIGERADO' | 'CONGELADO' | 'AMBIENTE';
/** Armazenamentos que têm temperatura (etiqueta com temperatura e equipamentos). */
export type TemperatureStorageType = Exclude<StorageType, 'AMBIENTE'>;

export interface ProductLot {
  id:              string;
  productId:       string;
  code:            string;
  expiryDate:      string;  // ISO date string
  daysUntilExpiry: number;
  computedStatus:  'valid' | 'expiring' | 'expired';
  /** Lote criado na migração: a validade antiga ainda precisa ser conferida. */
  needsReview:     boolean;
  /** Fornecedor/fabricante informado no cadastro do lote (opcional). */
  supplier?:       string | null;
}

export interface Product {
  id:                     string;
  name:                   string;
  brand:                  string;
  category?:              string;
  daysValidRefrigerated:  number;
  daysValidFrozen:        number;
  /** Dias após aberto em temperatura ambiente (0 = não se aplica). */
  daysValidAmbient:       number;
  unit?:                  string;
  notes?:                 string;
  active:                 boolean;
  createdAt:              string;
  updatedAt:              string;
  // computed
  nextExpiryDate:         string | null;
  daysUntilExpiry:        number | null;
  expiredLotCount:        number;
  pendingLotCount:        number;
  labelCount:             number;
  computedStatus:         'valid' | 'expiring' | 'expired' | 'no_lot';
  /** Lotes ativos, do mais próximo de vencer ao mais distante. Só em `getById`. */
  lots?:                  ProductLot[];
}

export interface CreateProductDTO {
  name:                   string;
  brand:                  string;
  /** `null` remove a categoria (edição). */
  category?:              string | null;
  daysValidRefrigerated:  number;
  daysValidFrozen:        number;
  /** Dias após aberto em temperatura ambiente (0 = não se aplica). */
  daysValidAmbient:       number;
  unit?:                  string;
  notes?:                 string;
}

export type ProductStorageFilter = 'refrigerado' | 'congelado' | 'ambiente';

export interface ProductFilters {
  search?:   string;
  status?:   ProductStatus;
  storage?:  ProductStorageFilter[];
  category?: string[];
  sort?:     'name' | 'brand' | 'date' | 'created';
  order?:    'asc' | 'desc';
  page?:     number;
  limit?:    number;
}

// ── Label ───────────────────────────────────────────────
export interface Label {
  id:          string;
  shortCode:   string;
  productId:   string;
  userId:      string;
  lot:         string;
  openedAt:    string;
  discardAt:   string;
  storageType: StorageType;
  /** Texto padronizado pelo servidor (ex.: "4,0 °C"); etiquetas antigas mantêm o texto original. */
  storageTemp: string;
  /** Número informado; nulo nas etiquetas antigas sem conversão possível. */
  storageTemperature?: number | null;
  ruleVersion?: number | null;
  /** Fonte da regra no momento da etiqueta (ou aviso de prazo sem regra validada). */
  ruleSource?: string | null;
  lotId?: string | null;
  /** Fornecedor do lote cadastrado, copiado na criação; nulo na validade informada na hora e nas etiquetas antigas. */
  lotSupplier?: string | null;
  /** Só vem em GET /labels (lista). Ausente em getById, /labels/due e nas respostas de criar/dividir/encerrar. */
  lotSource?: LotSource;
  ruleId?: string | null;
  shelfLifeDays?: number;
  originalExpiryDate?: string;
  cappedByOriginalExpiry?: boolean;
  productName?: string;
  productBrand?: string;
  responsibleName?: string | null;
  rule?: { id: string; shelfLifeDays: number; source: string; sourceType?: RuleSourceType | null; observation?: string | null } | null;
  printedAt?:  string;
  printCount:  number;
  createdAt:   string;
  product?:    Pick<Product, 'id' | 'name' | 'brand'>;
  user?:       { name: string };
  // Etapa F: destino e fracionamento
  status:        LabelStatus;
  outcome?:      LabelOutcome | null;
  discardReason?: DiscardReason | null;
  closeNote?:    string | null;
  closedAt?:     string | null;
  closedByName?: string | null;
  parentLabelId?: string | null;
  /** Dia em que a etiqueta foi dividida (YYYY-MM-DD); só nas filhas. */
  fractionedAt?: string | null;
  /** A data de descarte foi limitada pela etiqueta de origem. */
  cappedByParent?: boolean;
  /** Número de filhas (itens da lista). */
  childrenCount?: number;
  parent?:       { id: string; shortCode: string } | null;
  /** Só em GET /labels/:id. */
  children?:     LabelChild[];
  // Etapa G1: operador confirmado por PIN
  handlerId?:       string | null;
  /** O responsável foi confirmado por PIN no totem. */
  handlerVerified?: boolean;
  /** Tempo do fluxo no aparelho (ms), do toque no produto até imprimir; nulo nas etiquetas antigas. */
  flowMs?:            number | null;
  /** Origem da temperatura confirmada; nulo nas etiquetas antigas. */
  temperatureSource?: TemperatureSource | null;
}

export type LabelStatus  = 'ATIVA' | 'ENCERRADA';
export type LabelOutcome = 'USADO' | 'DESCARTADO' | 'CANCELADO';
export type DiscardReason = 'PRAZO_VENCIDO' | 'ALTERACAO_SENSORIAL' | 'EMBALAGEM_DANIFICADA' | 'OUTRO';

export interface LabelChild {
  id:        string;
  shortCode: string;
  status:    LabelStatus;
  discardAt: string;
}

export interface CloseLabelDTO {
  outcome:        LabelOutcome;
  /** Obrigatório se e só se DESCARTADO. */
  discardReason?: DiscardReason;
  /** Obrigatória (mín. 3) quando o motivo é OUTRO; até 300 caracteres. */
  note?:          string;
  /** Totem sem PIN: nome de quem encerrou (1..100). Sem ele, vale o nome da conta logada. */
  responsibleName?: string;
  /** Operador confirmado por PIN; o servidor usa o nome dele e ignora responsibleName. */
  handlerToken?:  string;
}

export interface CloseLabelResult {
  success: boolean;
  data:    Label;
  meta:    { activeChildren: Pick<LabelChild, 'id' | 'shortCode' | 'discardAt'>[] };
}

export interface SplitPreviewDTO {
  storageType:         StorageType;
  storageTemperature?: number;
}

export interface SplitPreview {
  discardAt: string;
  cappedByParent: boolean;
  cappedByOriginalExpiry: boolean;
  fractionedAt: string;
  rule: PreviewRule;
  storageTemperature: number | null;
  storageTemp: string | null;
}

export interface SplitLabelDTO {
  count:              number;
  storageType:        StorageType;
  /** Só em REFRIGERADO e CONGELADO; em AMBIENTE não se envia. */
  storageTemperature?: number;
  responsibleName:    string;
  closeParent?:       boolean;
  flowMs?:            number;
  temperatureSource?: TemperatureSource;
  requestId?:         string;
  handlerToken?:      string;
}

export interface SplitResult {
  parent:   Label;
  children: Label[];
}

/** Origem do lote: cadastrado, "Outra embalagem" (validade digitada) ou anterior ao cadastro de lotes. */
export type LotSource = 'cadastrado' | 'informado' | 'anterior';

export interface LabelListParams {
  productId?: string; userId?: string; page?: number; limit?: number;
  q?: string; from?: string; to?: string; storageType?: StorageType | StorageType[];
  status?: LabelStatus;
  /** Só com status ATIVA. */
  due?: 'expired' | 'today' | 'upcoming';
  lotSource?: LotSource;
  parentLabelId?: string;
}

/** Filtros da exportação CSV (ADMIN). `from`/`to` valem para a data de criação. */
export interface LabelExportParams {
  q?: string; from?: string; to?: string; storageType?: StorageType | StorageType[];
  status?: LabelStatus;
  due?: 'expired' | 'today' | 'upcoming';
  lotSource?: LotSource;
  productId?: string;
  parentLabelId?: string;
}

/** GET /labels/due: etiquetas ATIVAS agrupadas pela data da cozinha. */
export interface DueLabels {
  expired:  Label[];
  today:    Label[];
  tomorrow: Label[];
}

export interface DueLabelsMeta {
  counts: { expired: number; today: number; tomorrow: number };
  kitchenToday: string;
}

export interface DueLabelsResult {
  success: boolean;
  data:    DueLabels;
  meta:    DueLabelsMeta;
}

/** Operador com PIN, listado no totem. */
export interface TotemOperator {
  id:   string;
  name: string;
}

export interface VerifyOperatorResult {
  operator:     TotemOperator;
  handlerToken: string;
  /** ISO 8601; fim da validade do token (turno de até 10 h). */
  expiresAt:    string;
}

/** Datas da cozinha: limite para trás da abertura. */
export interface KitchenInfo {
  kitchenToday:    string;
  maxBackdateDays: number;
  requireValidatedRule?: boolean;
  /** Modelo de etiqueta padrão da cozinha; null = não definido. */
  labelTemplate?: LabelTemplateId | null;
  /** Nome da cozinha para o topo da etiqueta (A4 e 100×60); nulo = não configurado. */
  kitchenName?: string | null;
  /** Registro de temperatura dos equipamentos ligado (item 14); ausente = tratar como desligado. */
  equipmentTemperatureEnabled?: boolean;
  /** Fuso IANA da instalação; servidor antigo não envia. */
  kitchenTimeZone?: string;
}

export interface LabelPreview {
  product: Pick<Product, 'id' | 'name' | 'brand'>;
  storageType: StorageType;
  lot: { id: string; code: string } | null;
  openedAt: string;
  discardAt: string;
  rule: PreviewRule;
  /** Número informado (nulo se o preview rodou sem temperatura). */
  storageTemperature: number | null;
  storageTemp: string | null;
  originalExpiryDate: string;
  cappedByOriginalExpiry: boolean;
  /** Só com validade digitada (embalagem na mão); nulo com lote cadastrado. */
  expiryWarning?: ExpiryWarning | null;
}

export interface ExpiryWarning {
  reason: 'ABOVE_HISTORY' | 'ABOVE_LIMIT';
  typedDays: number;
  referenceDays: number;
  limitMonths: number | null;
}

export interface PreviewRule {
  id: string | null;
  shelfLifeDays: number;
  source: string;
  sourceType: RuleSourceType | null;
  observation: string | null;
  minTemperature: number | null;
  maxTemperature: number | null;
  version: number | null;
  validatedByName: string | null;
  validatedAt: string | null;
  /** false quando o prazo veio do cadastro do produto, sem regra validada. */
  validated: boolean;
}

/** A validade vem de um lote cadastrado ou da embalagem em mãos. */
export type ExpirySource =
  | { lotId: string; originalExpiryDate?: undefined }
  | { lotId?: undefined; originalExpiryDate: string };

interface LabelBaseDTO {
  productId:   string;
  /** Sem valor, o servidor usa a data atual da cozinha. */
  openedAt?:   string;
  storageType: StorageType;
}

export type LabelPreviewDTO = ExpirySource & LabelBaseDTO & {
  /** Opcional no preview; o servidor só valida a faixa da regra quando informada. */
  storageTemperature?: number;
};

export type CreateLabelDTO = ExpirySource & LabelBaseDTO & {
  /** Obrigatório em REFRIGERADO e CONGELADO (°C). Em AMBIENTE não se envia: o servidor responde 422 se vier. */
  storageTemperature?: number;
  /** Só para embalagem avulsa: lote cadastrado já traz o código. */
  lot?:        string;
  responsibleName: string;
  /** Igual em cada reenvio do mesmo pedido: o servidor devolve a etiqueta já criada. */
  requestId?:  string;
  /** Operador confirmado por PIN (totem). Quando válido, o servidor usa o nome dele. */
  handlerToken?: string;
  flowMs?: number;
  temperatureSource?: TemperatureSource;
};

// ── Regras de validade ──────────────────────────────────
export type RuleSourceType = 'NORMA_LEGAL' | 'REFERENCIA_TECNICA' | 'FABRICANTE' | 'PROCEDIMENTO_INTERNO';

export interface ShelfLifeRule {
  id:                string;
  productId:         string | null;
  category:          string | null;
  storageType:       StorageType;
  shelfLifeDays:     number;
  minTemperature:    number | null;
  maxTemperature:    number | null;
  sourceType:        RuleSourceType;
  source:            string;
  observation:       string | null;
  validatedByName:   string | null;
  validatedAt:       string | null;  // YYYY-MM-DD
  version:           number;
  previousVersionId: string | null;
  active:            boolean;
  deactivatedAt:     string | null;
  createdAt:         string;
  product:           Pick<Product, 'id' | 'name' | 'brand'> | null;
  createdBy:         { name: string } | null;
}

/** Produto ativo que ainda imprime etiqueta "sem regra validada" (GET /products/without-rule, ADMIN). */
export interface ProductWithoutRule {
  id:       string;
  name:     string;
  brand:    string;
  category: string | null;
  missing:  { storageType: StorageType; productDays: number }[];
}

export interface ProductsWithoutRuleMeta {
  total:        number;
  missingCount: number;
}

/** GET/PUT /settings: configuração da cozinha (PUT só ADMIN). */
export interface AppSettings {
  requireValidatedRule: boolean;
  /** Meses acima dos quais a validade digitada gera aviso; null = desligado. */
  expiryWarningMonths:  number | null;
  /** Modelo de etiqueta padrão da cozinha; null = não definido. */
  labelTemplate:        LabelTemplateId | null;
  /** Cabeçalho do relatório do período; null = não definido. */
  kitchenName:          string | null;
  technicalResponsible: string | null;
  /** Registro de temperatura por equipamento (desligado por padrão). */
  equipmentTemperatureEnabled: boolean;
  updatedAt:            string | null;
  updatedByName:        string | null;
}

/** meta do PUT /settings: o que fica bloqueado com a exigência ligada. */
export interface SettingsUpdateMeta {
  blockedProducts:     number | null;
  blockedCombinations: number | null;
}

export interface RuleFilters {
  productId?:       string;
  category?:        string | string[];
  storageType?:     StorageType | StorageType[];
  includeInactive?: boolean;
  page?:            number;
  limit?:           number;
}

/** Campos que mudam a cada versão. */
export interface RuleVersionDTO {
  shelfLifeDays:   number;
  minTemperature?: number | null;
  maxTemperature?: number | null;
  sourceType:      RuleSourceType;
  source:          string;
  observation?:    string | null;
  validatedByName: string;
  validatedAt:     string;
}

/** Exatamente um entre productId e category. */
export interface CreateRuleDTO extends RuleVersionDTO {
  productId?:  string;
  category?:   string;
  storageType: StorageType;
}

// ── Dashboard ───────────────────────────────────────────
export interface DashboardStats {
  products: {
    total:    number;
    expired:  number;
    expiring: number;
    valid:    number;
    recent:   number;
  };
  labels: {
    total:     number;
    today:     number;
    thisWeek:  number;
    byStorage: Record<string, number>;
  };
  topProducts: { id: string; name: string; brand: string; labelCount: number }[];
}

// ── Números da cozinha (GET /labels/metrics, ADMIN) ──────
export type TemperatureSource = 'SUGERIDO' | 'DIGITADO';

export interface LabelMetricsDay {
  date: string;
  total: number;
  flowMedianMs: number | null;
  suggestedCount: number;
  typedCount: number;
}

export interface LabelMetrics {
  from: string;
  to: string;
  total: number;
  /** Conta ações (um Dividir é 1), não etiquetas. */
  withFlow: number;
  /** Medições acima do teto (10 min) ignoradas pelo servidor; pode não vir em versões antigas. */
  discardedFlows?: number;
  flowMedianMs: number | null;
  flowP90Ms: number | null;
  withTemperatureSource: number;
  /** Etiquetas em temperatura ambiente no período (não têm origem de temperatura). */
  ambientCount?: number;
  suggestedCount: number;
  typedCount: number;
  byDay: LabelMetricsDay[];
}

export interface LabelMetricsParams { from?: string; to?: string }

/** GET /labels/report (ADMIN): relatório do período por data de criação. */
export interface ReportRow {
  id: string;
  shortCode: string;
  createdAt: string;
  productName: string;
  productBrand: string;
  lot: string;
  lotSource: LotSource;
  openedAt: string;
  discardAt: string;
  storageType: StorageType;
  storageTemp: string;
  shelfLifeDays: number;
  ruleVersion: number | null;
  noRule: boolean;
  responsibleName: string | null;
  handlerVerified: boolean;
  status: LabelStatus;
  outcome: LabelOutcome | null;
  discardReason: DiscardReason | null;
  closeNote: string | null;
  closedAt: string | null;
  closedByName: string | null;
  parentShortCode: string | null;
  /** Ativa criada antes de existir o encerramento (15/11): não havia como encerrar. */
  beforeClosing?: boolean;
}

export interface ReportSummary {
  total: number;
  active: number;
  activeExpired: number;
  activeBeforeClosing?: number;
  used: number;
  discarded: number;
  cancelled: number;
  discardedByReason: Record<DiscardReason, number>;
  handlerVerified: number;
  withoutRule: number;
  temperatureSuggested: number;
  temperatureTyped: number;
  temperatureUnknown?: number;
  /** Etiquetas em temperatura ambiente (sem temperatura; fora da conta sugerida/digitada). */
  temperatureAmbient?: number;
}

export interface LabelReport {
  kitchen: { name: string | null; technicalResponsible: string | null };
  from: string;
  to: string;
  today: string;
  generatedAt: string;
  summary: ReportSummary;
  rows: ReportRow[];
}

// ── Contingência (queda de rede) ────────────────────────
export type ContingencyOutcome = 'EM_USO' | 'USADO' | 'DESCARTADO';
/** Onde o registro nasceu: digitado no painel ou gravado no totem durante a queda. */
export type ContingencyOrigin = 'PAINEL' | 'TOTEM';

export interface ContingencyOutage {
  id:             string;
  durationMs:     number;
  startedAt:      string;
  reportedAt:     string;
  reportedByName: string | null;
  reviewedAt:     string | null;
  reviewedByName: string | null;
}

export interface ContingencyOutagesResponse {
  success: boolean;
  data:    ContingencyOutage[];
  meta:    { pendingCount: number };
}

export interface ContingencyRecordDTO {
  productId:        string;
  storageType:      StorageType;
  lot:              string;
  originalExpiryDate: string;   // YYYY-MM-DD
  openedAt:         string;     // ISO com hora
  responsibleName:  string;
  paperRef?:        string;
  note?:            string;
  outcome:          ContingencyOutcome;
  discardReason?:   DiscardReason;
  outageId?:        string;
}

export interface ContingencyPreview {
  shelfLifeDays:         number;
  discardAt:             string;
  cappedByOriginalExpiry: boolean;
  /** Dia da cozinha da abertura (dia 1), para conferir com a folha. */
  openedDate?:           string;
  rule:                  { id: string | null; version: number | null; source: string | null; validated: boolean };
  expired:               boolean;
}

export interface ContingencyRecord {
  id:                 string;
  productId:          string;
  productName:        string;
  productBrand:       string | null;
  lot:                string;
  originalExpiryDate: string;
  openedAt:           string;
  openedDate:         string;
  storageType:        StorageType;
  shelfLifeDays:      number;
  ruleId:             string | null;
  ruleVersion:        number | null;
  ruleSource:         string | null;
  discardAt:          string;
  cappedByOriginalExpiry: boolean;
  responsibleName:    string;
  paperRef:           string | null;
  note:               string | null;
  outcome:            ContingencyOutcome;
  discardReason:      DiscardReason | null;
  closedAt:           string | null;
  closedByName:       string | null;
  createdByName:      string | null;
  createdAt:          string;
  outageId:           string | null;
  expired:            boolean;
  /** Registros antigos (antes do totem) vêm como PAINEL ou sem o campo. */
  origin?:            ContingencyOrigin;
  /** Hora do relógio do tablet ao gravar (só registros do totem). */
  deviceRecordedAt?:  string | null;
  /** Relógio do tablet menos o do servidor no envio (ms); positivo = adiantado. Só registros do totem. */
  deviceClockSkewMs?: number | null;
}

/** Formato real de `GET /contingency/catalog` (um item). `services/index.ts` converte para `ContingencyCatalogItem`. */
export interface ContingencyCatalogApiItem {
  id:       string;
  name:     string;
  brand:    string | null;
  category: string | null;
  unit:     string | null;
  shelfLife: Record<StorageType, { shelfLifeDays: number; ruleValidated: boolean } | null>;
  lots:     { id: string; code: string; expiryDate: string }[];
}

export interface ContingencyCatalogMeta {
  generatedAt: string;
  /** Dia da cozinha segundo o servidor (YYYY-MM-DD). */
  today:       string;
  truncated:   boolean;
  limit:       number;
}

/** Cópia local de `GET /contingency/catalog`: o que o totem precisa para registrar sem servidor. */
export interface ContingencyCatalogItem {
  id:       string;
  name:     string;
  brand:    string | null;
  category: string | null;
  /** Dias por armazenamento; null = sem prazo. */
  days:     Record<StorageType, number | null>;
  /** Se o prazo veio de regra validada. */
  ruleValidated: Record<StorageType, boolean>;
  lots:     { id: string; code: string; expiryDate: string }[];
}

/** Corpo de `POST /contingency/records/sync` (strict): lotId OU lot + originalExpiryDate. */
export interface ContingencySyncDTO {
  requestId:        string;
  productId:        string;
  storageType:      StorageType;
  lotId?:           string;
  lot?:             string;
  originalExpiryDate?: string;
  openedAt:         string;
  responsibleName:  string;
  paperRef:         string;
  deviceRecordedAt: string;
  /** Hora do aparelho no momento do envio (o servidor devolve a diferença em `deviceClockSkewMs`). */
  deviceSentAt:     string;
}

export interface ContingencyCloseDTO {
  outcome:        'USADO' | 'DESCARTADO';
  discardReason?: DiscardReason;
  note?:          string;
}

// ── Temperatura por equipamento (item 14) ───────────────
export interface Equipment {
  id:             string;
  name:           string;
  storageType:    TemperatureStorageType;
  minTemperature: number;
  maxTemperature: number;
  active:         boolean;
  createdAt:      string;
  updatedAt:      string;
}

export interface EquipmentInput {
  name:           string;
  storageType:    TemperatureStorageType;
  minTemperature: number;
  maxTemperature: number;
}

/** Ação corretiva registrada para uma leitura fora da faixa. */
export type CorrectiveAction = 'AJUSTEI_TERMOSTATO' | 'TRANSFERI_ITENS' | 'DESCARTEI_ITENS' | 'CHAMEI_MANUTENCAO';

export interface EquipmentReadingDTO {
  temperature:      number;
  responsibleName?: string;
  handlerToken?:    string;
  note?:            string;
  requestId?:       string;
  correctiveAction?: CorrectiveAction;
  correctiveNote?:   string;
}

/** POST /equipment/readings/:id/corrective-action (ADMIN no painel pode omitir o responsável). */
export interface CorrectiveActionDTO {
  correctiveAction:  CorrectiveAction;
  correctiveNote?:   string;
  handlerToken?:     string;
  responsibleName?:  string;
}

export interface CorrectiveActionInfo {
  correctiveAction:       CorrectiveAction | null;
  correctiveNote:         string | null;
  correctiveActionAt:     string | null;
  correctiveActionByName: string | null;
  /** false = leitura de antes do recurso (nunca houve ação a esperar); ausente vale true. */
  correctiveActionExpected?: boolean;
}

export interface EquipmentReading extends CorrectiveActionInfo {
  id:              string;
  equipmentId:     string;
  temperature:     number;
  minTemperature:  number;
  maxTemperature:  number;
  outOfRange:      boolean;
  readAt:          string;
  kitchenDate:     string;
  responsibleName: string | null;
  handlerId:       string | null;
  note:            string | null;
}

/** Linha do histórico (ADMIN): a leitura com o nome do equipamento. */
export interface EquipmentReadingRow extends EquipmentReading {
  equipmentName?: string;           // nome na época da leitura
  equipmentCurrentName?: string;
  equipmentActive?: boolean;
  equipment?: { id: string; name: string };
}

export interface EquipmentReadingsMeta {
  total:      number;
  outOfRange: number;
  /** Fora da faixa sem ação corretiva no período inteiro. */
  withoutAction?: number;
}

export interface EquipmentToday {
  id:             string;
  name:           string;
  storageType:    TemperatureStorageType;
  minTemperature: number;
  maxTemperature: number;
  lastReading: ({
    id?:             string;
    temperature:     number;
    readAt:          string;
    responsibleName: string | null;
    outOfRange:      boolean;
  } & Partial<CorrectiveActionInfo>) | null;
  readingsToday:    number;
  outOfRangeToday:  number;
  /** Leituras do dia fora da faixa sem ação corretiva. */
  pendingActionToday?: number;
}
