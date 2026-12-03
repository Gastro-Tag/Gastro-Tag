import { RULE_REQUIRED_CODE } from '@/utils/semRegra';

/** Erro da prévia do descarte (etiqueta e Dividir) como o totem o guarda. */
export interface PreviewErrorInfo { message: string; code?: string; network?: boolean }

export const OFFLINE_PREVIEW_TEXT = 'Sem conexão: registre a abertura sem sistema';
export const SEE_ALERT_BELOW_TEXT = 'Veja o aviso abaixo';

/**
 * Como mostrar o erro: 'regra' (sem regra validada, tem caixa própria), 'rede' (só o texto curto no cartão,
 * sem faixa vermelha) ou 'faixa' (faixa vermelha no rodapé; o cartão só aponta para ela).
 */
export function previewErrorMode(error: PreviewErrorInfo): 'regra' | 'rede' | 'faixa' {
  if (error.code === RULE_REQUIRED_CODE) return 'regra';
  return error.network ? 'rede' : 'faixa';
}

/** Texto curto do cartão: a mensagem completa fica na faixa, para não aparecer duas vezes. */
export function previewCardText(error: PreviewErrorInfo): string {
  const mode = previewErrorMode(error);
  if (mode === 'rede') return OFFLINE_PREVIEW_TEXT;
  if (mode === 'faixa') return SEE_ALERT_BELOW_TEXT;
  return error.message;
}

/** Texto da faixa vermelha, ou null quando não há faixa (regra, rede ou sem erro). */
export function previewBannerText(error: PreviewErrorInfo | null | undefined): string | null {
  return error && previewErrorMode(error) === 'faixa' ? error.message : null;
}
