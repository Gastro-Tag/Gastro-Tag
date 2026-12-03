// A volta ao início por inatividade não pode apagar a tela "Escreva na etiqueta": é o único lugar com o código
// do papel antes de a pessoa escrevê-lo. Enquanto a tela está aberta, o totem segura a volta automática,
// mas só por 5 minutos (um totem esquecido nessa tela não fica parado para sempre).
export const IDLE_HOLD_MS = 5 * 60_000;

let heldAt: number | null = null;

export function holdIdleReturn(value: boolean, now: number = Date.now()): void {
  heldAt = value ? now : null;
}

export function isIdleReturnHeld(now: number = Date.now()): boolean {
  return heldAt !== null && now >= heldAt && now - heldAt < IDLE_HOLD_MS;
}
