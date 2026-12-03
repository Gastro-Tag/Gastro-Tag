/** "PIN incorreto." não diz que existe bloqueio: acrescenta o aviso (5 erros em 15 min, como no servidor). */
export const PIN_LOCK_HINT = 'Depois de 5 erros em 15 minutos, o PIN fica bloqueado neste aparelho por 15 minutos; o administrador pode desbloquear.';

export function pinErrorText(message: string, code: string | undefined): string {
  return code === 'INVALID_PIN' ? `${message} ${PIN_LOCK_HINT}` : message;
}
