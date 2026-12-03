import { describe, expect, it } from 'vitest';
import type { ContingencyCatalogItem } from '@/types';
import {
  CATALOG_STALE_MS, QUEUE_KEY, hasUnreadable, REJECTED_KEY, SEQ_KEY, asLabelCode, catalogStorages, classifySendFailure, counts, dismissRejected, enqueue,
  formatPaperRef, isCatalogStale, loadCatalog, loadQueue, loadRejected, moveToRejected, nextPaperRef, pendingText, rejectedText, removeSent,
  saveCatalog, searchCatalog, sendQueue, sentText, toSyncDTO, usableLots, validateOfflineEntry, type NewRecord,
} from './contingencyQueue';

function memoryStore(failWrites = false) {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { if (failWrites) throw new Error('cota cheia'); data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  };
}

const base = (id: string, extra: Partial<NewRecord> = {}): NewRecord => ({
  requestId: id, productId: 'p1', productName: 'Frango', storageType: 'REFRIGERADO', lot: 'L1', originalExpiryDate: '2026-12-30',
  openedAt: '2026-12-03T15:00:00.000Z', responsibleName: 'Ana', deviceRecordedAt: '2026-12-03T15:00:01.000Z', shelfLifeDays: 3, ...extra,
});

const product = (extra: Partial<ContingencyCatalogItem> = {}): ContingencyCatalogItem => ({
  id: 'p1', name: 'Frango Desfiado', brand: 'Seara', category: 'Carnes',
  days: { REFRIGERADO: 3, CONGELADO: null, AMBIENTE: null },
  ruleValidated: { REFRIGERADO: true, CONGELADO: false, AMBIENTE: false },
  lots: [{ id: 'l1', code: 'A1', expiryDate: '2026-12-10' }, { id: 'l2', code: 'B2', expiryDate: '2026-12-02' }],
  ...extra,
});

describe('fila de registros', () => {
  it('adiciona em ordem com códigos T-0001, T-0002…', () => {
    const store = memoryStore();
    expect(enqueue(base('a'), store)?.paperRef).toBe('T-0001');
    expect(enqueue(base('b'), store)?.paperRef).toBe('T-0002');
    expect(loadQueue(store).map((item) => item.requestId)).toEqual(['a', 'b']);
    expect(counts(store)).toEqual({ pending: 2, rejected: 0 });
  });

  it('a sequência não repete código nem depois de enviar a fila', () => {
    const store = memoryStore();
    enqueue(base('a'), store);
    removeSent('a', store);
    expect(nextPaperRef(store)).toBe('T-0002');
    expect(store.getItem(SEQ_KEY)).toBe('1');
  });

  it('não repete código ainda guardado mesmo se o contador se perdeu', () => {
    const store = memoryStore();
    enqueue(base('a'), store);
    enqueue(base('b'), store);
    store.removeItem(SEQ_KEY);
    expect(nextPaperRef(store)).toBe('T-0003');
  });

  it('sem conseguir guardar, devolve null e não inventa registro', () => {
    expect(enqueue(base('a'), memoryStore(true))).toBeNull();
    expect(enqueue(base('a'), null)).toBeNull();
  });

  it('o corpo do envio leva lotId OU lot + validade, sem campos de exibição', () => {
    const store = memoryStore();
    const typed = enqueue(base('a'), store)!;
    expect(toSyncDTO(typed, new Date('2026-12-04T10:00:00.000Z'))).toEqual({
      deviceSentAt: '2026-12-04T10:00:00.000Z',
      requestId: 'a', productId: 'p1', storageType: 'REFRIGERADO', lot: 'L1', originalExpiryDate: '2026-12-30',
      openedAt: '2026-12-03T15:00:00.000Z', responsibleName: 'Ana', paperRef: 'T-0001', deviceRecordedAt: '2026-12-03T15:00:01.000Z',
    });
    const withLot = enqueue(base('b', { lotId: 'l1', lot: undefined, originalExpiryDate: undefined }), store)!;
    const dto = toSyncDTO(withLot);
    expect(dto.lotId).toBe('l1');
    expect(dto).not.toHaveProperty('lot');
    expect(dto).not.toHaveProperty('originalExpiryDate');
    expect(dto).not.toHaveProperty('productName');
  });

  it('JSON ilegível vira cópia com carimbo, marca o aparelho e não é regravado sem cópia', () => {
    const store = memoryStore();
    store.setItem(QUEUE_KEY, '{quebrado');
    expect(loadQueue(store)).toEqual([]);
    const copies = [...store.data.keys()].filter((key) => key.startsWith(`${QUEUE_KEY}.corrompido.`));
    expect(copies).toHaveLength(1);
    expect(store.getItem(copies[0])).toBe('{quebrado');
    expect(hasUnreadable(store)).toBe(true);
    expect(enqueue(base('a'), store)?.paperRef).toBe('T-0001');
  });

  it('nova corrupção não sobrescreve a cópia anterior', () => {
    const store = memoryStore();
    store.setItem(QUEUE_KEY, '{um');
    loadQueue(store);
    store.setItem(QUEUE_KEY, '{dois');
    loadQueue(store);
    const copies = [...store.data.entries()].filter(([key]) => key.includes('.corrompido.')).map(([, value]) => value);
    expect(copies.sort()).toEqual(['{dois', '{um']);
  });

  it('sem conseguir copiar o dado ilegível, recusa gravar por cima', () => {
    const store = memoryStore();
    store.setItem(QUEUE_KEY, '{quebrado');
    const noBackup = { ...store, setItem: (key: string, value: string) => { if (key !== QUEUE_KEY) throw new Error('cheio'); store.setItem(key, value); } };
    expect(enqueue(base('a'), noBackup)).toBeNull();
    expect(store.getItem(QUEUE_KEY)).toBe('{quebrado');
  });
});

describe('envio', () => {
  const describeError = (err: unknown) => err as { status: number | undefined; message: string };

  it('remove só após 2xx, em ordem, um por vez', async () => {
    const store = memoryStore();
    enqueue(base('a'), store); enqueue(base('b'), store);
    const order: string[] = [];
    let running = 0; let maxRunning = 0;
    const result = await sendQueue(async (dto) => {
      running += 1; maxRunning = Math.max(maxRunning, running);
      await Promise.resolve();
      order.push(dto.requestId); running -= 1;
    }, describeError, store);
    expect(result).toEqual({ sent: 2, rejected: 0, stopped: false });
    expect(order).toEqual(['a', 'b']);
    expect(maxRunning).toBe(1);
    expect(loadQueue(store)).toEqual([]);
  });

  it.each([undefined, 500, 503, 401, 408, 429])('status %s mantém tudo na fila e para', async (status) => {
    const store = memoryStore();
    enqueue(base('a'), store); enqueue(base('b'), store);
    let calls = 0;
    const result = await sendQueue(async () => { calls += 1; throw { status, message: 'x' }; }, describeError, store);
    expect(result.stopped).toBe(true);
    expect(calls).toBe(1);
    expect(loadQueue(store)).toHaveLength(2);
    expect(loadRejected(store)).toHaveLength(0);
  });

  it('4xx de regra vai para "não aceitos" com a mensagem e a fila segue', async () => {
    const store = memoryStore();
    enqueue(base('a'), store); enqueue(base('b'), store);
    const result = await sendQueue(async (dto) => {
      if (dto.requestId === 'a') throw { status: 422, message: 'Produto sem prazo cadastrado.' };
    }, describeError, store);
    expect(result).toEqual({ sent: 1, rejected: 1, stopped: false });
    expect(loadQueue(store)).toEqual([]);
    const [rejected] = loadRejected(store);
    expect(rejected).toMatchObject({ requestId: 'a', reason: 'Produto sem prazo cadastrado.', paperRef: 'T-0001' });
  });

  it('sem espaço para os "não aceitos", o item continua na fila (nunca perde)', () => {
    const store = memoryStore();
    enqueue(base('a'), store);
    const full = { ...store, setItem: (key: string, value: string) => { if (key === REJECTED_KEY) throw new Error('cheio'); store.setItem(key, value); } };
    moveToRejected('a', 'recusado', new Date(), full);
    expect(loadQueue(store)).toHaveLength(1);
  });

  it('reenvio 200 conta como enviado (idempotente)', async () => {
    const store = memoryStore();
    enqueue(base('a'), store);
    await sendQueue(async () => undefined, describeError, store);
    expect(loadQueue(store)).toEqual([]);
  });

  it('classifica as falhas', () => {
    expect(classifySendFailure(undefined, 'x').kind).toBe('retry');
    expect(classifySendFailure(404, 'sumiu')).toEqual({ kind: 'reject', message: 'sumiu' });
    expect(classifySendFailure(400, 'm').kind).toBe('reject');
    expect(classifySendFailure(409, 'm').kind).toBe('reject');
  });

  it('só o gerente remove um não aceito', () => {
    const store = memoryStore();
    enqueue(base('a'), store);
    moveToRejected('a', 'm', new Date(), store);
    expect(loadRejected(store)).toHaveLength(1);
    dismissRejected('a', store);
    expect(loadRejected(store)).toHaveLength(0);
  });
});

describe('textos', () => {
  it('contadores', () => {
    expect(pendingText(1)).toBe('1 registro aguardando envio');
    expect(pendingText(3)).toBe('3 registros aguardando envio');
    expect(rejectedText(2)).toBe('2 não aceitos — avise o gerente');
    expect(sentText(1)).toBe('1 registro enviado');
    expect(sentText(4)).toBe('4 registros enviados');
    expect(formatPaperRef(412)).toBe('T-0412');
  });
});

describe('catálogo local', () => {
  it('guarda e lê com a hora; cópia velha é marcada', () => {
    const store = memoryStore();
    saveCatalog([product()], 1_000, store);
    const copy = loadCatalog(store)!;
    expect(copy.items).toHaveLength(1);
    expect(isCatalogStale(copy, 1_000 + CATALOG_STALE_MS - 1)).toBe(false);
    expect(isCatalogStale(copy, 1_000 + CATALOG_STALE_MS + 1)).toBe(true);
  });
  it('lixo guardado vira null', () => {
    const store = memoryStore();
    store.setItem('gastrotag:totem:catalog', '[1,2]');
    expect(loadCatalog(store)).toBeNull();
  });
  it('armazenamentos só com prazo e busca sem acento', () => {
    expect(catalogStorages(product())).toEqual(['REFRIGERADO']);
    const semPrazo = product({ id: 'p2', name: 'Sem prazo', days: { REFRIGERADO: null, CONGELADO: null, AMBIENTE: null } });
    expect(searchCatalog([product(), semPrazo], '')).toHaveLength(1);
    expect(searchCatalog([product()], 'frângo')).toHaveLength(1);
    expect(searchCatalog([product()], 'seara')).toHaveLength(1);
    expect(searchCatalog([product()], 'peixe')).toHaveLength(0);
    expect(searchCatalog([product()], '', 'Laticínios')).toHaveLength(0);
  });
  it('lote vencido na cópia não é oferecido', () => {
    expect(usableLots(product(), '2026-12-03').map((lot) => lot.code)).toEqual(['A1']);
    expect(usableLots(product(), '2026-12-10').map((lot) => lot.code)).toEqual(['A1']);
    expect(usableLots(product(), '2026-12-11')).toEqual([]);
  });
});

describe('busca única', () => {
  it('reconhece o código de 8 caracteres do alfabeto, com ou sem espaços e minúsculas', () => {
    expect(asLabelCode('abcd2345')).toBe('ABCD2345');
    expect(asLabelCode(' ABCD 2345 ')).toBe('ABCD2345');
  });
  it('não confunde produto com código', () => {
    expect(asLabelCode('frango')).toBeNull();
    expect(asLabelCode('ABCD234')).toBeNull();       // 7
    expect(asLabelCode('ABCD23456')).toBeNull();     // 9
    expect(asLabelCode('ABCD2310')).toBeNull();      // 1 e 0 não existem no alfabeto
    expect(asLabelCode('')).toBeNull();
  });
});

describe('validação local', () => {
  const ok = { product: product(), storage: 'REFRIGERADO' as const, typedExpiry: '2026-12-20', responsibleName: 'Ana' };
  it('aceita validade digitada ou lote da cópia', () => {
    expect(validateOfflineEntry(ok, '2026-12-03')).toBeNull();
    expect(validateOfflineEntry({ ...ok, typedExpiry: undefined, lotId: 'l1' }, '2026-12-03')).toBeNull();
  });
  it('aceita validade de hoje, recusa anterior a hoje da cozinha', () => {
    expect(validateOfflineEntry({ ...ok, typedExpiry: '2026-12-03' }, '2026-12-03')).toBeNull();
    expect(validateOfflineEntry({ ...ok, typedExpiry: '2026-12-02' }, '2026-12-03')).toMatch(/já passou/);
  });
  it('exige produto, armazenamento com prazo, validade e responsável', () => {
    expect(validateOfflineEntry({ ...ok, product: null })).toMatch(/produto/);
    expect(validateOfflineEntry({ ...ok, storage: null })).toMatch(/armazenamento/);
    expect(validateOfflineEntry({ ...ok, storage: 'CONGELADO' })).toMatch(/não tem prazo/);
    expect(validateOfflineEntry({ ...ok, typedExpiry: undefined })).toMatch(/lote ou digite/);
    expect(validateOfflineEntry({ ...ok, typedExpiry: '20/12/2026' })).toMatch(/data real/);
    expect(validateOfflineEntry({ ...ok, responsibleName: ' A ' }, '2026-12-03')).toMatch(/responsável/);
  });
  it('recusa lote vencido ou desconhecido', () => {
    expect(validateOfflineEntry({ ...ok, typedExpiry: undefined, lotId: 'l2' }, '2026-12-03')).toMatch(/venceu/);
    expect(validateOfflineEntry({ ...ok, typedExpiry: undefined, lotId: 'zzz' }, '2026-12-03')).toMatch(/não encontrado/);
  });
});
