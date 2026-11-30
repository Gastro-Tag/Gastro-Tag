import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Label } from '@/types';
import { PRINTING_CLASS, compactLabel, fullLabel, printLabel } from './printLabel';
import { getLabelTemplate } from './labelTemplates';

const base = {
  id: '1', shortCode: 'AB12CD', productId: 'p', userId: 'u', lot: 'L1', openedAt: '2026-11-17',
  discardAt: '2026-11-20', storageType: 'REFRIGERADO', storageTemp: '4,0 °C', productName: 'Queijo <b>x</b>',
  productBrand: 'Marca', responsibleName: 'Maria', shelfLifeDays: 3, ruleId: 'r1', ruleSource: 'Bula',
  rule: { id: 'r1', shelfLifeDays: 3, source: 'Bula', sourceType: 'FABRICANTE' },
  originalExpiryDate: '2026-12-31', printCount: 0, createdAt: '2026-11-17', status: 'ATIVA',
} as unknown as Label;
const noRule = { ...base, ruleId: null, rule: null } as unknown as Label;
const noExpiry = { ...base, originalExpiryDate: undefined } as Label;

const t = (id: string) => getLabelTemplate(id);

describe('validade do fabricante (item 19)', () => {
  it('aparece em todos os modelos quando existe', () => {
    expect(fullLabel(base, '/logo.png')).toContain('31/12/2026');
    expect(compactLabel(base, t('t100x60'), '/logo.png')).toContain('31/12/2026');
    expect(compactLabel(base, t('t60x40'), '/logo.png')).toContain('Val. fab.');
    expect(compactLabel(base, t('t50x30'), '/logo.png')).toContain('31/12/2026');
  });
  it('é omitida quando não existe', () => {
    expect(fullLabel(noExpiry, '/logo.png')).not.toContain('Val. fab');
    for (const id of ['t100x60', 't60x40', 't50x30']) {
      expect(compactLabel(noExpiry, t(id), '/logo.png')).not.toContain('Val. fab');
    }
  });
});

describe('prazo e regra nos modelos pequenos (item 25)', () => {
  it('60x40 mostra prazo e tipo da fonte, não o texto livre', () => {
    const html = compactLabel(base, t('t60x40'), '/logo.png');
    expect(html).toContain('3 dias · Fabricante');
    expect(html).not.toContain('Bula');
  });
  it('60x40 sem regra avisa SEM REGRA VALIDADA; 50x30 avisa S/ REGRA', () => {
    expect(compactLabel(noRule, t('t60x40'), '/logo.png')).toContain('SEM REGRA VALIDADA');
    expect(compactLabel(noRule, t('t50x30'), '/logo.png')).toContain('S/ REGRA');
  });
  it('50x30 com regra não mostra aviso nem prazo', () => {
    const html = compactLabel(base, t('t50x30'), '/logo.png');
    expect(html).not.toContain('S/ REGRA');
    expect(html).not.toContain('dias');
  });
});

describe('data de descarte e escape', () => {
  it('a data não depende da escala automática nos modelos pequenos', () => {
    const html = compactLabel(base, t('t60x40'), '/logo.png', { scale: 0.5 });
    expect(html).toContain('<strong>20/11/2026</strong>');
    expect(html).toContain('--pt-scale:0.5');
  });
  it('escapa HTML vindo do usuário', () => {
    for (const id of ['t100x60', 't60x40', 't50x30']) {
      const html = compactLabel(base, t(id), '/logo.png');
      expect(html).not.toContain('<b>x</b>');
      expect(html).toContain('&lt;b&gt;');
    }
  });
});

describe('50x30: armazenamento e validade do fabricante na mesma linha', () => {
  it('mostra Refrig. com a temperatura e a validade, sem células largas', () => {
    const html = compactLabel(base, t('t50x30'), '/logo.png');
    expect(html).toContain('Refrig. 4,0 °C');
    expect(html).toContain('<dt>Val.</dt><dd>31/12/2026</dd>');
    expect(html).not.toContain('pt-wide');
  });
  it('sem armazenamento (último recurso) a validade continua', () => {
    const html = compactLabel(base, t('t50x30'), '/logo.png', { storage: false });
    expect(html).not.toContain('Refrig.');
    expect(html).toContain('31/12/2026');
  });
});

describe('piso da data de descarte', () => {
  it('passa o fator da data ao CSS, separado da escala dos demais textos', () => {
    const html = compactLabel(base, t('t60x40'), '/logo.png', { scale: 0.5, dateScale: 0.8 });
    expect(html).toContain('--pt-scale:0.5;--pt-ds:0.8');
  });
  it('60x40 com lote longo põe o lote em linha própria', () => {
    const html = compactLabel({ ...base, lot: 'LOTE-2026-0915-ABC' } as Label, t('t60x40'), '/logo.png');
    expect(html).toMatch(/<div class="pt-wide"><dt>Lote<\/dt>/);
  });
});

describe('classe do body durante a impressão de etiqueta (item 27 F1)', () => {
  const label = { ...base } as Label;

  beforeEach(() => {
    document.body.innerHTML = '<div id="root"></div><div id="print-root"></div>';
    vi.restoreAllMocks();
  });

  it('adiciona printing-label ao imprimir e remove no afterprint', () => {
    vi.spyOn(window, 'print').mockImplementation(() => {});
    printLabel(label, null);
    expect(document.body.classList.contains(PRINTING_CLASS)).toBe(true);
    window.dispatchEvent(new Event('afterprint'));
    expect(document.body.classList.contains(PRINTING_CLASS)).toBe(false);
    expect(document.getElementById('print-root')!.children).toHaveLength(0);
  });

  it('remove a classe se print() lançar erro', () => {
    vi.spyOn(window, 'print').mockImplementation(() => { throw new Error('x'); });
    expect(() => printLabel(label, null)).toThrow();
    expect(document.body.classList.contains(PRINTING_CLASS)).toBe(false);
  });
});

describe('armazenamento Ambiente (sem temperatura)', () => {
  const ambiente = { ...base, storageType: 'AMBIENTE', storageTemp: 'Ambiente', storageTemperature: null } as unknown as Label;

  it('A4 (9 cm) mostra Ambiente e não tem linha de temperatura', () => {
    const html = fullLabel(ambiente, '/logo.png');
    expect(html).toContain('<dt>Armazenamento</dt><dd>Ambiente</dd>');
    expect(html).not.toContain('<dt>Temperatura</dt>');
    expect(html).not.toContain('°C');
    expect(html).not.toContain('Refrigerado');
  });
  it('100x60 mostra Ambiente e não tem linha de temperatura', () => {
    const html = compactLabel(ambiente, t('t100x60'), '/logo.png');
    expect(html).toContain('<dt>Armazenamento</dt><dd>Ambiente</dd>');
    expect(html).not.toContain('<dt>Temperatura</dt>');
    expect(html).not.toContain('°C');
  });
  it('60x40 mostra só "Ambiente", sem vírgula nem °C', () => {
    const html = compactLabel(ambiente, t('t60x40'), '/logo.png');
    expect(html).toContain('<dt>Armazenamento</dt><dd>Ambiente</dd>');
    expect(html).not.toContain('Ambiente,');
    expect(html).not.toContain('°C');
  });
  it('50x30 mostra só "Ambiente", sem °C nem célula vazia', () => {
    const html = compactLabel(ambiente, t('t50x30'), '/logo.png');
    expect(html).toContain('<div><dd>Ambiente</dd></div>');
    expect(html).not.toContain('°C');
    expect(html).not.toContain('<dd></dd>');
  });
  it('50x30 sem espaço (storage: false) segue omitindo o armazenamento', () => {
    expect(compactLabel(ambiente, t('t50x30'), '/logo.png', { storage: false })).not.toContain('Ambiente');
  });
  it('a data de descarte e o responsável continuam em todos os modelos', () => {
    const all = [fullLabel(ambiente, '/logo.png'), ...['t100x60', 't60x40', 't50x30'].map((id) => compactLabel(ambiente, t(id), '/logo.png'))];
    for (const html of all) {
      expect(html).toContain('20/11/2026');
      expect(html).toContain('Maria');
    }
  });
});

describe('Refrigerado e Congelado seguem iguais nos 4 modelos', () => {
  const congelado = { ...base, storageType: 'CONGELADO', storageTemp: '-18,0 °C' } as unknown as Label;

  it('A4 e 100x60: armazenamento e temperatura em linhas separadas', () => {
    for (const html of [fullLabel(base, '/logo.png'), compactLabel(base, t('t100x60'), '/logo.png')]) {
      expect(html).toContain('<dt>Armazenamento</dt><dd>Refrigerado</dd>');
      expect(html).toContain('<dt>Temperatura</dt><dd>4,0 °C</dd>');
    }
    expect(fullLabel(congelado, '/logo.png')).toContain('<dt>Armazenamento</dt><dd>Congelado</dd>');
    expect(compactLabel(congelado, t('t100x60'), '/logo.png')).toContain('<dt>Temperatura</dt><dd>-18,0 °C</dd>');
  });
  it('60x40: "Refrigerado, 4,0 °C" e "Congelado, -18,0 °C"', () => {
    expect(compactLabel(base, t('t60x40'), '/logo.png')).toContain('<dt>Armazenamento</dt><dd>Refrigerado, 4,0 °C</dd>');
    expect(compactLabel(congelado, t('t60x40'), '/logo.png')).toContain('<dt>Armazenamento</dt><dd>Congelado, -18,0 °C</dd>');
  });
  it('50x30: "Refrig. 4,0 °C" e "Congel. -18,0 °C"', () => {
    expect(compactLabel(base, t('t50x30'), '/logo.png')).toContain('<div><dd>Refrig. 4,0 °C</dd></div>');
    expect(compactLabel(congelado, t('t50x30'), '/logo.png')).toContain('<div><dd>Congel. -18,0 °C</dd></div>');
  });
});
