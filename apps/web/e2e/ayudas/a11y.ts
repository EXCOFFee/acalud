import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

const WCAG21_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

/**
 * Pasa axe sobre la pantalla actual: no debe haber violaciones serias ni críticas (WCAG 2.1 A/AA).
 * Con `wcag22`, suma las reglas de WCAG 2.2 AA (por ejemplo, el tamaño mínimo de los objetivos
 * táctiles, 2.5.8): la APK las exige porque se usa con el dedo (RNFM-01).
 */
export async function sinViolacionesGraves(page: Page, donde: string, opciones: { wcag22?: boolean } = {}): Promise<void> {
  const etiquetas = opciones.wcag22 ? [...WCAG21_AA, 'wcag22aa'] : WCAG21_AA;
  const r = await new AxeBuilder({ page }).withTags(etiquetas).analyze();
  const graves = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(
    graves.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`),
    `Accesibilidad en ${donde}`,
  ).toEqual([]);
}
