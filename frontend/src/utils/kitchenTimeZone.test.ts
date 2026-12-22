import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Label } from '@/types';

const KEY = 'gastrotag:kitchen-time-zone';

/** Módulos novos: o fuso fica em memória, como numa página recém-aberta. */
async function load() {
  vi.resetModules();
  return {
    zone: await import('./kitchenTimeZone'),
    date: await import('./date'),
    print: await import('./printLabel'),
    queue: await import('./contingencyQueue'),
    contingency: await import('./contingency'),
  };
}

afterEach(() => vi.restoreAllMocks());

describe('fuso guardado', () => {
  it('padrão é America/Manaus', async () => {
    const { zone } = await load();
    expect(zone.getKitchenTimeZone()).toBe('America/Manaus');
  });
  it('grava e vale depois de recarregar', async () => {
    (await load()).zone.setKitchenTimeZone('America/Sao_Paulo');
    expect(localStorage.getItem(KEY)).toBe('America/Sao_Paulo');
    expect((await load()).zone.getKitchenTimeZone()).toBe('America/Sao_Paulo');
  });
  it('ausente ou inválido mantém o atual', async () => {
    const { zone } = await load();
    zone.setKitchenTimeZone('America/Sao_Paulo');
    for (const value of [undefined, null, '', 'Marte/Olimpo', 42]) zone.setKitchenTimeZone(value);
    expect(zone.getKitchenTimeZone()).toBe('America/Sao_Paulo');
    expect(localStorage.getItem(KEY)).toBe('America/Sao_Paulo');
  });
  it('valor guardado inválido cai no padrão', async () => {
    localStorage.setItem(KEY, 'lixo');
    expect((await load()).zone.getKitchenTimeZone()).toBe('America/Manaus');
  });
  it('localStorage indisponível não quebra', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('bloqueado'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('cheio'); });
    const { zone, date } = await load();
    expect(zone.getKitchenTimeZone()).toBe('America/Manaus');
    zone.setKitchenTimeZone('America/Sao_Paulo');
    expect(zone.getKitchenTimeZone()).toBe('America/Sao_Paulo');
    expect(date.kitchenDayOf(new Date('2026-12-03T03:30:00Z'))).toBe('2026-12-03');
  });
});

describe('GET /auth/me', () => {
  it('grava o fuso de meta; servidor antigo mantém o atual', async () => {
    const { zone } = await load();
    const { api } = await import('@/services/api');
    const { authApi } = await import('@/services');
    const get = vi.spyOn(api, 'get').mockResolvedValue({ data: { data: {}, meta: { kitchenTimeZone: 'America/Sao_Paulo' } } });
    await authApi.me();
    expect(zone.getKitchenTimeZone()).toBe('America/Sao_Paulo');
    get.mockResolvedValue({ data: { data: {}, meta: {} } });
    await authApi.me();
    expect(zone.getKitchenTimeZone()).toBe('America/Sao_Paulo');
  });
});

describe.each([
  // 03:30 UTC = 23:30 do dia 02 em Manaus e 00:30 do dia 03 em São Paulo.
  ['America/Manaus', '2026-12-02', '23:30', '02/12 23:30'],
  ['America/Sao_Paulo', '2026-12-03', '00:30', '03/12 00:30'],
])('data e hora em %s', (timeZone, day, time, dayMonthTime) => {
  const instant = '2026-12-03T03:30:00.000Z';
  const label = { openedAt: day, createdAt: instant } as Label;

  it('dia, data e hora, fila e hora impressa', async () => {
    const { zone, date, print, queue } = await load();
    // Usa os formatadores no padrão antes de trocar: o cache precisa ser refeito.
    date.kitchenDayOf(new Date(instant));
    date.formatDateTimeBR(instant);
    queue.formatDayMonthTime(instant);
    zone.setKitchenTimeZone(timeZone);
    expect(date.kitchenDayOf(new Date(instant))).toBe(day);
    expect(date.formatDateTimeBR(instant)).toContain(time);
    expect(queue.formatDayMonthTime(instant)).toBe(dayMonthTime);
    expect(print.openingTime(label)).toBe(time);
    expect(print.buildTestLabel(new Date(instant)).openedAt).toBe(day);
  });

  it('abertura em outro dia não leva hora', async () => {
    const { zone, print } = await load();
    zone.setKitchenTimeZone(timeZone);
    expect(print.openingTime({ ...label, openedAt: '2026-12-01' })).toBeNull();
  });

  it('plano B: a hora digitada é a da cozinha', async () => {
    const { contingency } = await load();
    const wall = `${day}T${time}`;
    expect(contingency.localInputToIso(wall, timeZone)).toBe(instant);
    expect(contingency.toLocalInput(new Date(instant), timeZone)).toBe(wall);
    expect(contingency.localInputToIso('2026-13-45T99:99', timeZone)).toBeNull();
  });
});
