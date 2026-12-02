import type { LabelTemplate } from './labelTemplates';

// Texto único da ajuda "Como configurar a impressora" (painel, totem e docs/TOTEM.md usam o mesmo conteúdo).
// Sem alegação de compatibilidade com marcas: são só os ajustes do diálogo de impressão do navegador.
export const PRINTER_HELP_TITLE = 'Como configurar a impressora';

/** Itens da ajuda conforme o modelo vigente: térmica (papel = rolo, sem margem) ou folha A4 (papel e margens padrão). */
export function printerHelpItems(template: Pick<LabelTemplate, 'compact' | 'widthMm' | 'heightMm'>): string[] {
  const thermal = template.compact && !!template.widthMm && !!template.heightMm;
  const common = [
    'Escala: 100% ou "Padrão" (não use "Ajustar à página").',
    'Cabeçalhos e rodapés: desligados.',
  ];
  if (!thermal) {
    return [
      'Papel: A4 (ou o papel comum da impressora).',
      'Margens: "Padrão".',
      ...common,
      'Se o aparelho tiver impressora de etiquetas, deixe-a como padrão só quando o modelo escolhido for térmico.',
    ];
  }
  return [
    `Papel do driver: o mesmo tamanho do rolo de etiquetas (${template.widthMm} × ${template.heightMm} mm).`,
    'Margens: "Nenhuma".',
    ...common,
    'Deixe a impressora de etiquetas como impressora padrão do aparelho.',
    'No totem, o Chrome aberto com --kiosk-printing imprime sem mostrar o diálogo.',
  ];
}

export const PRINTER_HELP_NOTE = 'A impressão térmica ainda não foi testada em papel: confira a etiqueta de teste antes de usar.';
