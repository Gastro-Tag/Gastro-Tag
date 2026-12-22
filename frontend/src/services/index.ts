import { api } from './api';
import type {
  ApiResponse, StorageType, PaginatedResponse, AuthTokens, User, ManagedUser, CreateUserDTO,
  Product, ProductLot, CreateProductDTO, ProductFilters,
  Label, CreateLabelDTO, LabelPreview, LabelPreviewDTO,
  CloseLabelDTO, CloseLabelResult, SplitPreview, SplitPreviewDTO, SplitLabelDTO, SplitResult, LabelListParams,
  ShelfLifeRule, RuleFilters, AppSettings, SettingsUpdateMeta, ProductWithoutRule, ProductsWithoutRuleMeta, RuleVersionDTO, CreateRuleDTO,
  DashboardStats,
  ContingencyOutage, ContingencyOutagesResponse, ContingencyRecordDTO, ContingencyPreview, ContingencyRecord, ContingencyCloseDTO, ContingencyCatalogApiItem, ContingencyCatalogItem, ContingencyCatalogMeta, ContingencySyncDTO,
  DueLabelsResult, KitchenInfo, LabelMetrics, LabelMetricsParams, LabelReport, LabelExportParams, TotemOperator, VerifyOperatorResult,
  CorrectiveActionDTO, Equipment, EquipmentInput, EquipmentReading, EquipmentReadingDTO, EquipmentReadingRow, EquipmentReadingsMeta, EquipmentToday,
} from '@/types';
import type { LabelTemplateId } from '@/utils/labelTemplates';
import { exportFilename } from '@/utils/titular';
import type { ActiveLabelSummary } from '@/utils/fefo';
import { setKitchenTimeZone } from '@/utils/kitchenTimeZone';

// ── Auth ────────────────────────────────────────────────
export const authApi = {
  login: (email: string, password: string) =>
    api.post<ApiResponse<AuthTokens & { user: User }>>('/auth/login', { email, password }),

  refresh: (refreshToken: string) =>
    api.post<ApiResponse<AuthTokens>>('/auth/refresh', { refreshToken }),

  /** Usa o refresh token: encerra a sessão mesmo com o token de acesso vencido. */
  logout: (refreshToken: string) =>
    api.post<ApiResponse<null>>('/auth/logout', { refreshToken }),

  changePassword: (currentPassword: string, newPassword: string) =>
    api.patch<ApiResponse<null>>('/auth/password', { currentPassword, newPassword }),

  verifyAdmin: (email: string, password: string) =>
    api.post<ApiResponse<{ valid: boolean }>>('/auth/verify-admin', { email, password }),

  /** `meta` traz kitchenToday e maxBackdateDays (G1); pode vir também dentro de `data`. */
  me: async () => {
    const response = await api.get<ApiResponse<User & Partial<KitchenInfo>> & { meta?: Partial<KitchenInfo> }>('/auth/me');
    // Gravado aqui, antes de qualquer tela tratar a resposta: toda consulta ao /auth/me passa por este ponto.
    setKitchenTimeZone(response.data?.meta?.kitchenTimeZone);
    return response;
  },
};

// ── Users ───────────────────────────────────────────────
export const userApi = {
  list: () =>
    api.get<ApiResponse<ManagedUser[]>>('/users'),

  create: (data: CreateUserDTO) =>
    api.post<ApiResponse<ManagedUser>>('/users', data),

  update: (id: string, data: Partial<Omit<CreateUserDTO, 'password'>> & { active?: boolean }) =>
    api.put<ApiResponse<ManagedUser>>(`/users/${id}`, data),

  resetPassword: (id: string, password: string) =>
    api.patch<ApiResponse<null>>(`/users/${id}/password`, { password }),

  /** PIN de operador (4 a 6 dígitos); `null` remove. ADMIN. */
  setPin: (id: string, pin: string | null) =>
    api.patch<ApiResponse<ManagedUser>>(`/users/${id}/pin`, { pin }),

  unlockPin: (id: string) =>
    api.post<ApiResponse<ManagedUser>>(`/users/${id}/pin/unlock`),

  /** Arquivo JSON com os dados do titular (ADMIN). Devolve o arquivo e o nome sugerido. */
  exportData: async (id: string): Promise<{ blob: Blob; filename: string }> => {
    try {
      const response = await api.get<Blob>(`/users/${id}/export`, { responseType: 'blob', timeout: 60_000 });
      return { blob: response.data, filename: exportFilename(response.headers['content-disposition'], id) };
    } catch (err) {
      // Com responseType blob, o corpo do erro também vem como Blob: converte para o JSON da API.
      const body = (err as { response?: { data?: unknown } }).response?.data;
      if (body instanceof Blob) {
        try { (err as { response: { data: unknown } }).response.data = JSON.parse(await body.text()); } catch { /* corpo não é JSON */ }
      }
      throw err;
    }
  },

  /** Irreversível (ADMIN). 422 se o nome não confere; 409 se é o próprio, o último admin ou já removido. */
  pseudonymize: (id: string, confirmName: string) =>
    api.post<ApiResponse<ManagedUser>>(`/users/${id}/pseudonymize`, { confirmName }),
};

// ── Totem: operador com PIN ─────────────────────────────
export const totemApi = {
  operators: () =>
    api.get<ApiResponse<TotemOperator[]>>('/totem/operators'),

  /** 401 com PIN incorreto; 429 após 5 falhas em 15 min. */
  verifyOperator: (userId: string, pin: string) =>
    api.post<ApiResponse<VerifyOperatorResult>>('/totem/operators/verify', { userId, pin }),
};

// ── Products ────────────────────────────────────────────
export const productApi = {
  list: (filters?: ProductFilters) =>
    api.get<PaginatedResponse<Product>>('/products', { params: filters }),

  /** Todos os produtos ativos por nome (a API pagina em até 100); para em `maxPages` páginas. */
  listAll: async (maxPages = 50): Promise<Product[]> => {
    const all: Product[] = [];
    for (let page = 1; page <= maxPages; page += 1) {
      const { data } = await api.get<PaginatedResponse<Product>>('/products', { params: { page, limit: 100, sort: 'name', order: 'asc' } });
      all.push(...data.data);
      if (!data.meta.hasNext) break;
    }
    return all;
  },

  getById: (id: string) =>
    api.get<ApiResponse<Product>>(`/products/${id}`),

  create: (data: CreateProductDTO) =>
    api.post<ApiResponse<Product>>('/products', data),

  update: (id: string, data: Partial<CreateProductDTO>) =>
    api.put<ApiResponse<Product>>(`/products/${id}`, data),

  remove: (id: string) =>
    api.delete<ApiResponse<null>>(`/products/${id}`),

  /** Sem opções: só as categorias em uso. Com `withDefaults`: lista padrão + em uso, sem duplicatas. */
  getCategories: (opts?: { withDefaults?: boolean }) =>
    api.get<ApiResponse<string[]>>('/products/categories', {
      params: opts?.withDefaults ? { withDefaults: true } : undefined,
    }),

  /** ADMIN: produtos ativos que ainda imprimem etiqueta sem regra validada. */
  withoutRule: () =>
    api.get<ApiResponse<ProductWithoutRule[]> & { meta: ProductsWithoutRuleMeta }>('/products/without-rule'),
};

// ── Lots ────────────────────────────────────────────────
export const lotApi = {
  create: (productId: string, data: { code: string; expiryDate: string; supplier?: string }) =>
    api.post<ApiResponse<ProductLot>>(`/products/${productId}/lots`, data),

  update: (productId: string, lotId: string, data: { code?: string; expiryDate?: string; supplier?: string }) =>
    api.put<ApiResponse<ProductLot>>(`/products/${productId}/lots/${lotId}`, data),

  remove: (productId: string, lotId: string) =>
    api.delete<ApiResponse<ProductLot>>(`/products/${productId}/lots/${lotId}`),
};

// ── Labels ──────────────────────────────────────────────
export const labelApi = {
  /** ADMIN. Sem from/to: últimos 7 dias da cozinha. */
  report: (params?: { from?: string; to?: string }) =>
    api.get<ApiResponse<LabelReport>>('/labels/report', { params }),

  list: (params?: LabelListParams) =>
    api.get<PaginatedResponse<Label>>('/labels', { params }),

  preview: (data: LabelPreviewDTO) =>
    api.post<ApiResponse<LabelPreview>>('/labels/preview', data),

  getById: (id: string) =>
    api.get<ApiResponse<Label>>(`/labels/${id}`),

  /** Acha a etiqueta pelo código curto (qualquer situação). 404 se não existir; 422 se o formato for inválido. */
  byCode: (code: string) =>
    api.get<ApiResponse<Label>>(`/labels/by-code/${encodeURIComponent(code)}`),

  /** Etiquetas ATIVAS do produto (até 20, descarte mais próximo primeiro) para o aviso FEFO. */
  activeByProduct: (productId: string, storageType?: StorageType) =>
    api.get<ApiResponse<ActiveLabelSummary[]> & { meta?: { total: number } }>(`/labels/active-by-product/${encodeURIComponent(productId)}`, { params: storageType ? { storageType } : undefined }),

  create: (data: CreateLabelDTO) =>
    api.post<ApiResponse<Label>>('/labels', data),

  registerPrint: (id: string) =>
    api.patch<ApiResponse<Label>>(`/labels/${id}/print`),

  /** Registra o destino (Usado/Descartado/Cancelado). Sem desfazer. */
  close: (id: string, data: CloseLabelDTO) =>
    api.post<CloseLabelResult>(`/labels/${id}/close`, data),

  /** Etiquetas ATIVAS vencidas, que vencem hoje e amanhã (data da cozinha). */
  due: () =>
    api.get<DueLabelsResult>('/labels/due'),

  /** Números da cozinha (ADMIN): tempo do fluxo e origem da temperatura. Sem datas, últimos 7 dias. */
  metrics: (params?: LabelMetricsParams) =>
    api.get<ApiResponse<LabelMetrics>>('/labels/metrics', { params }),

  /** CSV (ADMIN) com os filtros da lista + período de criação. Devolve o arquivo e o nome sugerido. */
  exportCsv: async (params: LabelExportParams): Promise<{ blob: Blob; filename: string }> => {
    try {
      const response = await api.get<Blob>('/labels/export.csv', { params, responseType: 'blob', timeout: 60_000 });
      const disposition = String(response.headers['content-disposition'] ?? '');
      const filename = /filename="?([^";]+)"?/i.exec(disposition)?.[1] ?? 'etiquetas.csv';
      return { blob: response.data, filename };
    } catch (err) {
      // Com responseType blob, o corpo do erro também vem como Blob: converte para o JSON da API.
      const body = (err as { response?: { data?: unknown } }).response?.data;
      if (body instanceof Blob) {
        try { (err as { response: { data: unknown } }).response.data = JSON.parse(await body.text()); } catch { /* corpo não é JSON */ }
      }
      throw err;
    }
  },

  splitPreview: (id: string, data: SplitPreviewDTO) =>
    api.post<ApiResponse<SplitPreview>>(`/labels/${id}/split/preview`, data),

  /** 201 na criação, 200 no reenvio com o mesmo requestId. */
  split: (id: string, data: SplitLabelDTO) =>
    api.post<ApiResponse<SplitResult>>(`/labels/${id}/split`, data),
};

// ── Regras de validade (ADMIN) ──────────────────────────
export const ruleApi = {
  list: (filters?: RuleFilters) =>
    api.get<PaginatedResponse<ShelfLifeRule>>('/shelf-life-rules', { params: filters }),

  /** Cadeia de versões da regra, da mais nova para a mais antiga. */
  versions: (id: string) =>
    api.get<ApiResponse<ShelfLifeRule[]>>(`/shelf-life-rules/${id}/versions`),

  create: (data: CreateRuleDTO) =>
    api.post<ApiResponse<ShelfLifeRule>>('/shelf-life-rules', data),

  /** PUT cria uma nova versão e desativa a anterior; nunca edita no lugar. */
  newVersion: (id: string, data: RuleVersionDTO) =>
    api.put<ApiResponse<ShelfLifeRule>>(`/shelf-life-rules/${id}`, data),

  deactivate: (id: string) =>
    api.delete<ApiResponse<ShelfLifeRule>>(`/shelf-life-rules/${id}`),
};

// ── Dashboard ────────────────────────────────────────────
export const dashboardApi = {
  getStats: () =>
    api.get<ApiResponse<DashboardStats>>('/dashboard/stats'),
};

// ── Configurações ───────────────────────────────────────
export const settingsApi = {
  get: () =>
    api.get<ApiResponse<AppSettings>>('/settings'),

  /** ADMIN. `meta` traz quantos produtos/combinações ficam bloqueados. */
  update: (changes: { requireValidatedRule?: boolean; expiryWarningMonths?: number | null; labelTemplate?: LabelTemplateId | null; kitchenName?: string | null; technicalResponsible?: string | null; equipmentTemperatureEnabled?: boolean }) =>
    api.put<ApiResponse<AppSettings> & { meta: SettingsUpdateMeta }>('/settings', changes),
};

// ── Contingência (queda de rede) ────────────────────────
export const contingencyApi = {
  /** Totem (qualquer usuário logado): 201 na criação, 200 no reenvio. `durationMs` de 60 000 a 7 dias. */
  reportOutage: (durationMs: number, endedAgoMs = 0) =>
    api.post<ApiResponse<ContingencyOutage>>('/contingency/outages', { durationMs, endedAgoMs }),

  /** Qualquer conta: produtos com prazos e lotes para o totem registrar sem servidor. Formato isolado aqui. */
  catalog: () =>
    api.get<ApiResponse<ContingencyCatalogApiItem[]> & { meta?: ContingencyCatalogMeta }>('/contingency/catalog'),

  /** Qualquer conta: 201 novo, 200 reenvio com o mesmo `requestId`. */
  sync: (data: ContingencySyncDTO) =>
    api.post<ApiResponse<ContingencyRecord>>('/contingency/records/sync', data),

  /** ADMIN. `meta.pendingCount` = quedas ainda não revisadas. */
  listOutages: (pending = true) =>
    api.get<ContingencyOutagesResponse>('/contingency/outages', { params: pending ? { pending: true } : undefined }),

  reviewOutage: (id: string) =>
    api.post<ApiResponse<ContingencyOutage>>(`/contingency/outages/${id}/review`),

  preview: (data: ContingencyRecordDTO) =>
    api.post<ApiResponse<ContingencyPreview>>('/contingency/records/preview', data),

  create: (data: ContingencyRecordDTO) =>
    api.post<ApiResponse<ContingencyRecord>>('/contingency/records', data),

  list: (status: 'open' | 'all' = 'open') =>
    api.get<ApiResponse<ContingencyRecord[]>>('/contingency/records', { params: { status } }),

  /** 409 se o registro não estiver mais em uso. */
  close: (id: string, data: ContingencyCloseDTO) =>
    api.post<ApiResponse<ContingencyRecord>>(`/contingency/records/${id}/close`, data),
};

/** Converte o item do catálogo da API (`shelfLife` por armazenamento) no formato guardado no aparelho. */
export function normalizeCatalogItem(item: ContingencyCatalogApiItem): ContingencyCatalogItem {
  const types: StorageType[] = ['REFRIGERADO', 'CONGELADO', 'AMBIENTE'];
  const days = { REFRIGERADO: null, CONGELADO: null, AMBIENTE: null } as ContingencyCatalogItem['days'];
  const ruleValidated = { REFRIGERADO: false, CONGELADO: false, AMBIENTE: false } as ContingencyCatalogItem['ruleValidated'];
  for (const type of types) {
    const entry = item.shelfLife?.[type];
    days[type] = entry && entry.shelfLifeDays > 0 ? entry.shelfLifeDays : null;
    ruleValidated[type] = Boolean(entry?.ruleValidated);
  }
  return { id: item.id, name: item.name, brand: item.brand, category: item.category, days, ruleValidated, lots: item.lots ?? [] };
}

// ── Temperatura por equipamento ─────────────────────────
export const equipmentApi = {
  /** Ativos; `all` (só ADMIN) inclui os desativados. */
  list: (all = false) =>
    api.get<ApiResponse<Equipment[]>>('/equipment', { params: all ? { all: true } : undefined }),

  create: (data: EquipmentInput) =>
    api.post<ApiResponse<Equipment>>('/equipment', data),

  update: (id: string, data: Partial<EquipmentInput> & { active?: boolean }) =>
    api.put<ApiResponse<Equipment>>(`/equipment/${id}`, data),

  /** Desativa (o histórico fica). */
  deactivate: (id: string) =>
    api.delete<ApiResponse<Equipment>>(`/equipment/${id}`),

  /** Reativa (ADMIN); já ativo → 200 como está; nome igual ao de um ativo → 409. */
  reactivate: (id: string) =>
    api.post<ApiResponse<Equipment>>(`/equipment/${id}/reactivate`),

  /** 201 na criação, 200 no reenvio com o mesmo `requestId`. */
  addReading: (id: string, data: EquipmentReadingDTO) =>
    api.post<ApiResponse<EquipmentReading>>(`/equipment/${id}/readings`, data),

  /** Registra a ação de uma leitura fora da faixa já gravada. 200 se a mesma ação já estava; 409 `CORRECTIVE_ACTION_EXISTS` se era outra. */
  addCorrectiveAction: (readingId: string, data: CorrectiveActionDTO) =>
    api.post<ApiResponse<EquipmentReading>>(`/equipment/readings/${readingId}/corrective-action`, data),

  today: () =>
    api.get<ApiResponse<EquipmentToday[]>>('/equipment/today'),

  /** ADMIN. */
  readings: (params: { from?: string; to?: string; equipmentId?: string }) =>
    api.get<ApiResponse<EquipmentReadingRow[]> & { meta: EquipmentReadingsMeta }>('/equipment/readings', { params }),
};
