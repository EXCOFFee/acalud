/**
 * RNF-02 (CU-01 y CU-05): el nombre se guarda como texto plano. Se quitan caracteres de control y
 * `<` `>` (un nombre propio no los lleva) y se colapsan los espacios; además la pantalla y los
 * correos lo escapan al mostrarlo.
 */
export function normalizarNombreCompleto(crudo: string): string {
  return crudo.replace(/\p{Cc}/gu, ' ').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
}
