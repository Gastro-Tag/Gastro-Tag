import { describe, expect, it } from 'vitest';
import { GUARDA_BACKUP_TEXT, GUARDA_NORM_TEXT, GUARDA_RETENTION_TEXT } from './guarda';

describe('texto da guarda dos registros', () => {
  it('diz o que não é apagado e o que é desativado', () => {
    expect(GUARDA_RETENTION_TEXT).toContain('não apaga etiquetas');
    expect(GUARDA_RETENTION_TEXT).toContain('desativados, não apagados');
  });
  it('cita a retenção padrão e o README', () => {
    expect(GUARDA_BACKUP_TEXT).toContain('14 dumps mais recentes');
    expect(GUARDA_BACKUP_TEXT).toContain('README');
    expect(GUARDA_BACKUP_TEXT).toContain('menos de 14 dias');
    expect(GUARDA_BACKUP_TEXT).not.toContain('um por dia,');
  });
  it('não alega conformidade', () => {
    const all = `${GUARDA_RETENTION_TEXT} ${GUARDA_BACKUP_TEXT} ${GUARDA_NORM_TEXT}`;
    expect(all).toContain('não afirma conformidade');
    expect(all).not.toMatch(/conforme|certificad|100%/i);
  });
});
