/** Textos do card "Guarda dos registros" (Regras › Ajustes da cozinha). Só descrevem o que o sistema faz; não afirmam conformidade. */
export const GUARDA_TITLE = 'Guarda dos registros';

export const GUARDA_RETENTION_TEXT =
  'O GastroTag não apaga etiquetas, leituras de temperatura, registros de contingência nem versões de regra: produtos, lotes, regras e equipamentos são desativados, não apagados.';

/** 14 é o padrão de `BACKUP_RETENCAO` (docker-compose.yml); quem administra o servidor pode mudar. */
export const GUARDA_BACKUP_TEXT =
  'Os backups automáticos guardam os 14 dumps mais recentes (padrão, BACKUP_RETENCAO): um ao subir o serviço e um por dia no horário marcado. Se o servidor reinicia com frequência ou fica desligado no horário, isso cobre menos de 14 dias. Veja o README.';

export const GUARDA_NORM_TEXT =
  'A Portaria CVS 3/2026 (SP), com vigência adiada para 01/02/2027, pede guarda por 180 dias. Este aviso descreve o que o sistema faz e não afirma conformidade.';
