import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Label } from '@/types';
import { PRINTING_CLASS, boxFits, buildTestLabel, compactLabel, discardLineFits, extrasLevels, fullLabel, openingTime, printLabel, printTestLabel, weekdayBlock } from './printLabel';
import { getLabelTemplate, saveLabelTemplateId, clearLabelTemplateId, setKitchenPrintName, getKitchenPrintName } from './labelTemplates';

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

describe('dia da semana do descarte', () => {
  // base.discardAt = 2026-11-20 (sexta-feira)
  const all = () => [fullLabel(base, '/logo.png'), ...['t100x60', 't60x40', 't50x30'].map((id) => compactLabel(base, t(id), '/logo.png'))];

  it('aparece nos 4 modelos, em SVG, ao lado da data', () => {
    for (const html of all()) {
      expect(html).toContain('<strong>20/11/2026</strong>');
      expect(html).toContain('<svg class="pt-wd print-wd"');
      expect(html).toContain('>SEX</text>');
    }
  });
  it('o preto e o texto branco são SVG (conteúdo), não background CSS', () => {
    const block = weekdayBlock('2026-11-20');
    expect(block).toContain('<rect width="30" height="20" rx="1.5" fill="#000"/>');
    expect(block).toContain('fill="#fff"');
    expect(block).not.toContain('background');
    expect(block).not.toContain('style=');
  });
  it('mostra o dia do descarte, não o da abertura', () => {
    const html = compactLabel({ ...base, openedAt: '2026-11-17', discardAt: '2026-11-21' } as Label, t('t60x40'), '/logo.png');
    expect(html).toContain('>SÁB</text>');
    expect(html).not.toContain('>TER</text>');
  });
  it('data inválida não gera bloco e a etiqueta continua saindo', () => {
    expect(weekdayBlock('xx')).toBe('');
    expect(compactLabel({ ...base, discardAt: 'xx' } as Label, t('t50x30'), '/logo.png')).not.toContain('<svg');
  });
  it('mantém a escala e o piso da data (--pt-scale / --pt-ds)', () => {
    expect(compactLabel(base, t('t50x30'), '/logo.png', { scale: 0.6, dateScale: 14 / 16 })).toContain('--pt-scale:0.6;--pt-ds:0.875');
  });
});

describe('Imprimir teste', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="root"></div><div id="print-root"></div>';
    vi.restoreAllMocks();
    clearLabelTemplateId();
  });

  it('monta a etiqueta fictícia com descarte em hoje + 2', () => {
    const label = buildTestLabel(new Date(Date.UTC(2026, 11, 2, 15, 0)));
    expect(label.openedAt).toBe('2026-12-02');
    expect(label.discardAt).toBe('2026-12-04');
    expect(label.productName).toBe('TESTE — NÃO USAR');
    expect(label.lot).toBe('TESTE');
    expect(label.shortCode).toBe('TESTE');
    expect(label.responsibleName).toBe('Teste de impressão');
    expect(label.ruleId).toBeNull();
  });
  it('virada de mês e ano', () => {
    expect(buildTestLabel(new Date(Date.UTC(2026, 11, 30, 15))).discardAt).toBe('2027-01-01');
  });
  it('usa o dia da cozinha (America/Manaus), não o do aparelho', () => {
    // 02:00 UTC de 03/12 ainda é 02/12 em Manaus (UTC-4)
    expect(buildTestLabel(new Date(Date.UTC(2026, 11, 3, 2, 0))).openedAt).toBe('2026-12-02');
    expect(buildTestLabel(new Date(Date.UTC(2026, 11, 3, 5, 0))).openedAt).toBe('2026-12-03');
  });
  it('imprime no modelo vigente e não chama a API', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.reject(new Error('rede')));
    const xhrSpy = vi.spyOn(XMLHttpRequest.prototype, 'open');
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});
    saveLabelTemplateId('t60x40');
    printTestLabel();
    const html = document.getElementById('print-root')!.innerHTML;
    expect(printSpy).toHaveBeenCalledTimes(1);
    expect(html).toContain('print-t60x40');
        expect(html).toContain('NÃO USAR');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(xhrSpy).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('afterprint'));
    clearLabelTemplateId();
  });
  it('sem modelo escolhido sai em A4', () => {
    vi.spyOn(window, 'print').mockImplementation(() => {});
    printTestLabel();
    expect(document.getElementById('print-root')!.innerHTML).toContain('print-label');
    expect(document.getElementById('print-root')!.innerHTML).not.toContain('print-thermal');
    window.dispatchEvent(new Event('afterprint'));
  });
});

describe('60x40: bloco na linha do "Descartar em"', () => {
  it('a data fica sozinha na linha própria e o bloco no topo', () => {
    const html = compactLabel(base, t('t60x40'), '/logo.png');
    expect(html).toContain('<div class="pt-dtop"><span>Descartar em</span><svg');
    expect(html).toContain('<div class="pt-dline"><strong>20/11/2026</strong></div>');
  });
});

describe('checagem de largura da linha do descarte', () => {
  it('boxFits respeita o padding da faixa', () => {
    expect(boxFits({ left: 10, right: 190 }, { left: 0, right: 200 }, 10, 10)).toBe(true);
    expect(boxFits({ left: 6, right: 212 }, { left: 0, right: 204 }, 8, 8)).toBe(false);
    expect(boxFits({ left: 8, right: 197 }, { left: 0, right: 204 }, 8, 8)).toBe(false);
  });
  it('discardLineFits compara os retângulos da linha e da faixa', () => {
    document.body.innerHTML = compactLabel(base, t('t60x40'), '/logo.png');
    const band = document.querySelector('.pt-discard') as HTMLElement;
    const line = document.querySelector('.pt-dline') as HTMLElement;
    band.style.paddingLeft = '8px'; band.style.paddingRight = '8px';
    const rect = (left: number, right: number) => () => ({ left, right }) as DOMRect;
    band.getBoundingClientRect = rect(0, 204);
    line.getBoundingClientRect = rect(8, 196);
    expect(discardLineFits(document.querySelector('article') as HTMLElement)).toBe(true);
    line.getBoundingClientRect = rect(4, 208);
    expect(discardLineFits(document.querySelector('article') as HTMLElement)).toBe(false);
  });
});

describe('hora da abertura (só quando verdadeira)', () => {
  // 12:11 UTC = 08:11 em Manaus (UTC-4), dia 02/12.
  const today = { ...base, openedAt: '2026-12-02', createdAt: '2026-12-02T12:11:00.000Z' } as Label;
  const retro = { ...today, openedAt: '2026-12-01' } as Label;

  it('abertura no dia do registro (fuso de Manaus) devolve HH:mm', () => {
    expect(openingTime(today)).toBe('08:11');
  });
  it('abertura retroativa não tem hora', () => {
    expect(openingTime(retro)).toBeNull();
  });
  it('02:00 UTC ainda é o dia anterior em Manaus (22:00)', () => {
    const night = { ...today, openedAt: '2026-12-01', createdAt: '2026-12-02T02:00:00.000Z' } as Label;
    expect(openingTime(night)).toBe('22:00');
    // abertura em 02/12 com registro às 02:00 UTC (dia 01 em Manaus) seria hora falsa: só a data.
    expect(openingTime({ ...night, openedAt: '2026-12-02' } as Label)).toBeNull();
  });
  it('registro sem hora (data pura) ou inválido nunca vira "00:00"', () => {
    expect(openingTime({ ...today, createdAt: '2026-12-02' } as Label)).toBeNull();
    expect(openingTime({ ...today, createdAt: 'lixo' } as Label)).toBeNull();
    expect(openingTime({ ...today, createdAt: undefined } as unknown as Label)).toBeNull();
  });
  it('aparece nos 4 modelos quando vale e some na retroativa', () => {
    expect(fullLabel(today, '/logo.png')).toContain('02/12/2026 <span class="pt-time">08:11</span>');
    for (const id of ['t100x60', 't60x40', 't50x30']) {
      expect(compactLabel(today, t(id), '/logo.png')).toContain('<span class="pt-time">08:11</span>');
      expect(compactLabel(retro, t(id), '/logo.png')).not.toContain('pt-time');
    }
    expect(fullLabel(retro, '/logo.png')).not.toContain('pt-time');
  });
  it('o ajuste pode negar a hora (time: false) e a data da abertura continua', () => {
    const html = compactLabel(today, t('t50x30'), '/logo.png', { time: false });
    expect(html).not.toContain('pt-time');
    expect(html).toContain('<dd>02/12/2026</dd>');
  });
  it('filha do Dividir não leva hora (createdAt é a hora do Dividir)', () => {
    for (const child of [{ parentLabelId: 'p1' }, { parent: { id: 'p1', shortCode: 'ZZ99ZZ' } }, { fractionedAt: '2026-12-02' }]) {
      const label = { ...today, ...child } as Label;
      expect(openingTime(label)).toBeNull();
      expect(fullLabel(label, '/logo.png')).not.toContain('pt-time');
      expect(compactLabel(label, t('t50x30'), '/logo.png')).not.toContain('pt-time');
    }
  });
  it('a etiqueta de teste leva a hora de agora (dia da cozinha), exercitando a linha com hora', () => {
    const test = buildTestLabel(new Date('2026-12-02T12:11:00Z'));
    expect(openingTime(test)).toBe('08:11');
    expect(fullLabel(test, '/logo.png')).toContain('<span class="pt-time">08:11</span>');
  });
});

describe('fornecedor e nome da cozinha (só A4 e 100x60)', () => {
  const withSupplier = { ...base, lotSupplier: 'Laticínios <i>Boa</i> Vista' } as Label;
  it('A4 mostra o fornecedor e o nome da cozinha, com escape', () => {
    const html = fullLabel(withSupplier, '/logo.png', 'Cozinha <b>X</b>');
    expect(html).toContain('<dt>Fornecedor</dt><dd>Laticínios &lt;i&gt;Boa&lt;/i&gt; Vista</dd>');
    expect(html).toContain('<div class="print-kitchen">Cozinha &lt;b&gt;X&lt;/b&gt;</div>');
  });
  it('100x60 mostra o fornecedor e o nome da cozinha', () => {
    const html = compactLabel(withSupplier, t('t100x60'), '/logo.png', { kitchenName: 'Cozinha Central' });
    expect(html).toContain('<dt>Fornecedor</dt><dd>Laticínios');
    expect(html).toContain('<p class="pt-kitchen">Cozinha Central</p>');
  });
  it('60x40 e 50x30 não mudam: sem fornecedor nem cozinha', () => {
    for (const id of ['t60x40', 't50x30']) {
      const html = compactLabel(withSupplier, t(id), '/logo.png', { kitchenName: 'Cozinha Central' });
      expect(html).not.toContain('Fornecedor');
      expect(html).not.toContain('Cozinha Central');
      expect(html).toBe(compactLabel(base, t(id), '/logo.png'));
    }
  });
  it('sem fornecedor ou sem nome configurado, nada é impresso', () => {
    expect(fullLabel(base, '/logo.png')).not.toContain('Fornecedor');
    expect(fullLabel(base, '/logo.png')).not.toContain('print-kitchen');
    expect(compactLabel({ ...base, lotSupplier: '  ' } as Label, t('t100x60'), '/logo.png', { kitchenName: null })).not.toContain('Fornecedor');
    expect(compactLabel(base, t('t100x60'), '/logo.png')).not.toContain('pt-kitchen');
  });
  it('o ajuste pode negar fornecedor/cozinha (supplier/kitchen: false)', () => {
    const html = compactLabel(withSupplier, t('t100x60'), '/logo.png', { kitchenName: 'C', kitchen: false, supplier: false });
    expect(html).not.toContain('Fornecedor');
    expect(html).not.toContain('pt-kitchen');
  });
  it('nome da cozinha em memória: vazio vira nulo', () => {
    setKitchenPrintName('  Casa  ');
    expect(getKitchenPrintName()).toBe('Casa');
    setKitchenPrintName('   ');
    expect(getKitchenPrintName()).toBeNull();
    setKitchenPrintName(undefined);
    expect(getKitchenPrintName()).toBeNull();
  });
});

describe('ordem de cessão dos acréscimos', () => {
  const full = { ...base, openedAt: '2026-12-02', createdAt: '2026-12-02T12:11:00.000Z', lotSupplier: 'F' } as Label;
  const keys = (label: Label, id: string, kitchen: string | null) =>
    extrasLevels(label, t(id), kitchen).map((e) => [e.time, e.kitchen, e.supplier].map((v) => (v ? 'T' : 'F')).join(''));
  it('100x60: tudo, sem hora, sem cozinha; o fornecedor é o último a sair', () => {
    expect(keys(full, 't100x60', 'K')).toEqual(['TTT', 'FTT', 'FFT']);
  });
  it('50x30 e 60x40: só a hora, sem fornecedor nem cozinha', () => {
    expect(keys(full, 't50x30', 'K')).toEqual(['TFF']);
    expect(keys(full, 't60x40', 'K')).toEqual(['TFF']);
  });
  it('sem acréscimos não há nível: vale o caminho de sempre', () => {
    const retro = { ...base, createdAt: '2026-11-17' } as Label;
    for (const id of ['t100x60', 't60x40', 't50x30']) expect(keys(retro, id, null)).toEqual([]);
  });
});
