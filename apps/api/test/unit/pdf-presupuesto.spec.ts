import pdfParse from 'pdf-parse';
import { describe, expect, it } from 'vitest';
import { type DatosPresupuestoPdf, generarPdfPresupuesto } from '../../src/modules/institucional/application/generar-pdf-presupuesto';

// CU-33 paso 10 · contenido del Presupuesto Formal (RN-03, RNF-01, decisión de datos fiscales configurables).
const base: DatosPresupuestoPdf = {
  numero: 42,
  fechaEmision: '2026-12-03',
  validaHasta: '2027-01-15',
  emisor: { razonSocial: null, cuit: null, domicilio: null, condicionIva: null },
  institucion: {
    razonSocial: 'Escuela Normal N°1',
    cuit: '30-12345678-1',
    domicilio: 'San Martín 450, La Plata, Buenos Aires, CP 1900',
    entidadFacturacion: 'Cooperadora Escolar Normal 1',
  },
  items: [
    { titulo: 'Ajedrez escolar', cantidad: 2 },
    { titulo: 'Fracciones en juego', cantidad: 3 },
  ],
  jornadas: 3,
  precio: 52500.5,
  ciclo: 'monthly',
  notas: 'Incluye 10% de descuento por ciclo lectivo completo.',
};

const texto = async (d: DatosPresupuestoPdf): Promise<string> => (await pdfParse(await generarPdfPresupuesto(d))).text.replace(/\s+/g, ' ');

describe('CU-33 · PDF del Presupuesto Formal', () => {
  it('trae número, fechas, destinatario, detalle en comodato, importe, ciclo, medios de pago, comodato y notas', async () => {
    const t = await texto(base);
    for (const esperado of [
      'Presupuesto Formal #42',
      'Fecha de emisión: 03/12/2026',
      'Válido hasta: 15/01/2027',
      'Escuela Normal N°1',
      '30-12345678-1',
      'San Martín 450, La Plata',
      'Cooperadora Escolar Normal 1',
      'Ajedrez escolar',
      'Fracciones en juego',
      'Total de ejemplares: 5',
      'Jornadas especiales incluidas: 3',
      'mantenimiento y reposición',
      'por mes',
      'Mensual',
      'Transferencia, Orden de Compra, Mercado Pago',
      'comodato',
      'propiedad de Acalud',
      'recupero',
      'Incluye 10% de descuento',
    ]) {
      expect(t, esperado).toContain(esperado);
    }
    expect(t).not.toContain('BORRADOR');
  });

  it('el membrete muestra solo los datos fiscales cargados (sin inventar ninguno)', async () => {
    const sin = await texto(base);
    expect(sin).not.toMatch(/CUIT 3/); // el único CUIT es el de la escuela
    const con = await texto({ ...base, emisor: { razonSocial: 'Acalud S.R.L.', cuit: '30-11111111-7', domicilio: null, condicionIva: 'IVA Responsable Inscripto' } });
    expect(con).toContain('Acalud S.R.L.');
    expect(con).toContain('CUIT 30-11111111-7');
    expect(con).toContain('IVA Responsable Inscripto');
  });

  it('la vista previa lleva la marca BORRADOR; ciclo anual dice "por año"', async () => {
    const t = await texto({ ...base, borrador: true, ciclo: 'annual', notas: null });
    expect(t).toContain('BORRADOR');
    expect(t).toContain('por año');
    expect(t).toContain('Anual');
    expect(t).not.toContain('Observaciones'.toUpperCase());
  });
});
