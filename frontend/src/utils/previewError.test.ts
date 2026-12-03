import { describe, expect, it } from 'vitest';
import { RULE_REQUIRED_CODE } from './semRegra';
import { previewBannerText, previewCardText, previewErrorMode } from './previewError';

describe('erro da prévia', () => {
  const temp = { message: 'Temperatura acima da faixa.', code: 'VALIDATION_ERROR' };
  it('erro comum vai para a faixa e o cartão só aponta para ela', () => {
    expect(previewErrorMode(temp)).toBe('faixa');
    expect(previewBannerText(temp)).toBe('Temperatura acima da faixa.');
    expect(previewCardText(temp)).toBe('Veja o aviso abaixo');
  });
  it('queda de rede não gera faixa e orienta o registro sem sistema', () => {
    const net = { message: 'Sem conexão com o servidor.', network: true };
    expect(previewErrorMode(net)).toBe('rede');
    expect(previewBannerText(net)).toBeNull();
    expect(previewCardText(net)).toBe('Sem conexão: registre a abertura sem sistema');
  });
  it('sem regra validada mantém a caixa própria', () => {
    const rule = { message: 'Sem regra.', code: RULE_REQUIRED_CODE };
    expect(previewErrorMode(rule)).toBe('regra');
    expect(previewBannerText(rule)).toBeNull();
    expect(previewCardText(rule)).toBe('Sem regra.');
  });
  it('sem erro, sem faixa', () => {
    expect(previewBannerText(null)).toBeNull();
  });
});
