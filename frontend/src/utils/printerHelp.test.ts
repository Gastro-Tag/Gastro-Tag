import { describe, expect, it } from 'vitest';
import { getLabelTemplate } from './labelTemplates';
import { printerHelpItems } from './printerHelp';

describe('ajuda da impressora', () => {
  it('térmica: papel do tamanho do rolo e margens "Nenhuma"', () => {
    const items = printerHelpItems(getLabelTemplate('t60x40')).join(' | ');
    expect(items).toContain('60 × 40 mm');
    expect(items).toContain('Margens: "Nenhuma"');
    expect(items).toContain('--kiosk-printing');
  });
  it('A4: papel A4 e margens "Padrão", sem itens de rolo', () => {
    const items = printerHelpItems(getLabelTemplate('a4')).join(' | ');
    expect(items).toContain('A4');
    expect(items).toContain('Margens: "Padrão"');
    expect(items).not.toContain('Nenhuma');
    expect(items).not.toContain('rolo');
  });
});
