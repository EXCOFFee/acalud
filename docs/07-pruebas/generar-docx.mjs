// V144 · Arma casos-de-prueba.docx desde casos-de-prueba.json, en el formato de caso de prueba
// que pidió la cátedra (ID, Título, Descripción, Precondiciones, Datos de Prueba, Pasos, Resultado
// Esperado, Postcondiciones, Prioridad, Resultado Real y Estado). El Word es para completar a mano:
// Resultado Real y Estado salen con el texto «A completar».
//
// Uso (desde esta carpeta): pnpm install --ignore-workspace && pnpm docx
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  HeadingLevel,
  LevelFormat,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';

const aqui = dirname(fileURLToPath(import.meta.url));
const fuente = JSON.parse(readFileSync(join(aqui, 'casos-de-prueba.json'), 'utf8'));
const salida = join(aqui, 'casos-de-prueba.docx');

// Paleta de casos-de-prueba.html.
const MARCA = '7A00AD';
const MARCA_CLARA = 'F3E6FA';
const BORDE = 'C9BED3';
const SUAVE = '5D5566';
const LETRA = 'Arial';

// A4 con márgenes de 2 cm: 11906 − 2 × 1134 = 9638 DXA de ancho útil.
const ANCHO = 9638;
const COL_ETIQUETA = 2700;
const COL_VALOR = ANCHO - COL_ETIQUETA;

const FECHA = '16/12/2026';
const VERSION = 'V144';

// ---------- texto ----------

const TIPO = { positivo: 'prueba positiva', negativo: 'prueba negativa', seguridad: 'prueba de seguridad', borde: 'caso borde' };

/** Traduce el campo `flujo` del JSON (Principal, A3, RN-03.2, V90…) a lenguaje claro. */
function origen(flujo) {
  if (flujo === 'Principal') return 'flujo principal';
  if (/^A\d/.test(flujo)) return `flujo alternativo ${flujo}`;
  if (/^RN-/.test(flujo)) return `regla de negocio ${flujo}`;
  if (/^V\d/.test(flujo)) return `control agregado en la versión ${flujo}`;
  return flujo.charAt(0).toLowerCase() + flujo.slice(1);
}

const nombreCu = new Map(fuente.cus.map((c) => [c.cu, c.nombre]));

function descripcion(c) {
  return `Comprobar «${c.titulo}» del caso de uso ${c.cu} «${nombreCu.get(c.cu)}» (${origen(c.flujo)}, ${TIPO[c.tipo] ?? c.tipo}).`;
}

/** Un run por tramo; lo que va entre comillas invertidas sale en letra monoespaciada. */
function runs(texto, extra = {}) {
  return String(texto)
    .split('`')
    .map((tramo, i) => new TextRun({ text: tramo, font: i % 2 ? 'Consolas' : LETRA, size: 19, ...extra }));
}

// ---------- celdas ----------

const borde = { style: BorderStyle.SINGLE, size: 4, color: BORDE };
const bordes = { top: borde, bottom: borde, left: borde, right: borde };
const margenes = { top: 70, bottom: 70, left: 110, right: 110 };

let lista = 0; // cada lista numerada reinicia en 1 con su propia instancia

/** Párrafos del valor: listas numeradas o con viñetas, o un texto suelto. `seguir` mantiene la tabla unida. */
function parrafos(valor, { numerar = false, vinetas = false, gris = false, seguir = true } = {}) {
  const items = Array.isArray(valor) ? valor : [valor];
  const instancia = ++lista;
  return items.map(
    (t) =>
      new Paragraph({
        keepNext: seguir,
        keepLines: true,
        spacing: { before: 0, after: 40 },
        ...(numerar && items.length > 1 ? { numbering: { reference: 'numerada', level: 0, instance: instancia } } : {}),
        ...(vinetas && items.length > 1 ? { numbering: { reference: 'vinetas', level: 0 } } : {}),
        children: runs(t, gris ? { italics: true, color: SUAVE } : {}),
      }),
  );
}

function fila(etiqueta, contenido, { cabecera = false, ultima = false } = {}) {
  const fondoEtiqueta = cabecera ? MARCA : MARCA_CLARA;
  return new TableRow({
    cantSplit: true,
    children: [
      new TableCell({
        width: { size: COL_ETIQUETA, type: WidthType.DXA },
        shading: { fill: fondoEtiqueta, type: ShadingType.CLEAR, color: 'auto' },
        borders: bordes,
        margins: margenes,
        children: [
          new Paragraph({
            keepNext: !ultima,
            children: [new TextRun({ text: etiqueta, bold: true, font: LETRA, size: 19, color: cabecera ? 'FFFFFF' : '2A1F33' })],
          }),
        ],
      }),
      new TableCell({
        width: { size: COL_VALOR, type: WidthType.DXA },
        shading: cabecera ? { fill: MARCA, type: ShadingType.CLEAR, color: 'auto' } : undefined,
        borders: bordes,
        margins: margenes,
        children: cabecera
          ? [new Paragraph({ keepNext: true, children: [new TextRun({ text: contenido, bold: true, font: LETRA, size: 19, color: 'FFFFFF' })] })]
          : contenido(ultima),
      }),
    ],
  });
}

function tablaCaso(c) {
  const pre = c.manual ? [...c.pre, `Nota: ${c.manual}`] : c.pre;
  return new Table({
    width: { size: ANCHO, type: WidthType.DXA },
    columnWidths: [COL_ETIQUETA, COL_VALOR],
    rows: [
      fila('ID del Caso de Prueba', c.id, { cabecera: true }),
      fila('Título', () => parrafos(c.titulo)),
      fila('Descripción', () => parrafos(descripcion(c))),
      fila('Precondiciones', () => parrafos(pre, { numerar: true })),
      fila('Datos de Prueba', () => parrafos(c.datos, { vinetas: true })),
      fila('Pasos', () => parrafos(c.pasos, { numerar: true })),
      fila('Resultado Esperado', () => parrafos(c.esperado, { numerar: true })),
      fila('Postcondiciones', () => parrafos(c.post)),
      fila('Prioridad', () => parrafos(c.prioridad)),
      fila('Resultado Real', () => parrafos('(A completar durante la ejecución de la prueba)', { gris: true })),
      fila('Estado', (u) => parrafos('(A completar durante la ejecución de la prueba: «Aprobado» o «Fallido»)', { gris: true, seguir: !u }), {
        ultima: true,
      }),
    ],
  });
}

// ---------- tablas chicas de la portada ----------

function tablaSimple(cabeceras, filas, anchos) {
  const celda = (texto, cab, ancho) =>
    new TableCell({
      width: { size: ancho, type: WidthType.DXA },
      shading: cab ? { fill: MARCA_CLARA, type: ShadingType.CLEAR, color: 'auto' } : undefined,
      borders: bordes,
      margins: margenes,
      children: [new Paragraph({ children: runs(texto, cab ? { bold: true } : {}) })],
    });
  return new Table({
    width: { size: anchos.reduce((a, b) => a + b, 0), type: WidthType.DXA },
    columnWidths: anchos,
    rows: [
      new TableRow({ tableHeader: true, children: cabeceras.map((t, i) => celda(t, true, anchos[i])) }),
      ...filas.map((f) => new TableRow({ cantSplit: true, children: f.map((t, i) => celda(t, false, anchos[i])) })),
    ],
  });
}

const p = (texto, extra = {}) => new Paragraph({ spacing: { after: 120 }, children: runs(texto, { size: 21, ...extra }) });
const vineta = (texto) => new Paragraph({ numbering: { reference: 'vinetas', level: 0 }, spacing: { after: 60 }, children: runs(texto, { size: 21 }) });

// ---------- documento ----------

const casosPorCu = fuente.cus.map((cu) => ({ ...cu, casos: fuente.casos.filter((c) => c.cu === cu.cu) }));
const cuentaTipo = (t) => fuente.casos.filter((c) => c.tipo === t).length;

const portada = [
  new Paragraph({ spacing: { before: 2400, after: 200 }, children: [new TextRun({ text: 'Acalud v2', font: LETRA, size: 28, color: MARCA, bold: true })] }),
  new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun({ text: 'Casos de prueba de los 37 casos de uso', font: LETRA })] }),
  p(`${fuente.casos.length} casos de prueba con entradas específicas, acciones a realizar y resultados esperados.`, { size: 24, color: SUAVE }),
  new Paragraph({ spacing: { before: 600 } }),
  p(`Versión: ${VERSION}, ${FECHA}.`),
  p('Proyecto: Trabajo final, Escuela Da Vinci (Ciudad de Buenos Aires).'),
  p(`Composición: ${cuentaTipo('positivo')} positivos, ${cuentaTipo('negativo')} negativos, ${cuentaTipo('seguridad')} de seguridad y ${cuentaTipo('borde')} casos borde.`),
  p(fuente.norma, { color: SUAVE }),
];

const comoCompletar = [
  new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: true, children: [new TextRun({ text: 'Cómo completar este documento', font: LETRA })] }),
  p('Cada caso de prueba ocupa una tabla. Las filas de la «ID del Caso de Prueba» a la «Prioridad» ya están completas; las dos últimas se llenan al ejecutar la prueba:'),
  vineta('Resultado Real: lo que pasó de verdad, con el mensaje que mostró el sistema o el dato que cambió.'),
  vineta('Estado: «Aprobado» si el resultado real coincide con el esperado; «Fallido» si no.'),
  p('Las palabras «409», «422» y similares del resultado esperado son el código de respuesta del servidor; en la pantalla se ve el mensaje del caso de uso que corresponde.'),
  new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun({ text: 'Entorno', font: LETRA })] }),
  vineta(`Web: ${fuente.entorno.web}`),
  vineta(`API: ${fuente.entorno.api}`),
  vineta(fuente.entorno.apk),
  vineta(fuente.entorno.datos),
  new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun({ text: 'Cuentas de demostración', font: LETRA })] }),
  p('La contraseña la entrega el equipo por separado; no figura en este documento.'),
  tablaSimple(
    ['Correo', 'Perfil'],
    Object.values(fuente.cuentas).map((c) => [c.email, c.rol]),
    [4200, ANCHO - 4200],
  ),
  new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun({ text: 'Casos por caso de uso', font: LETRA })] }),
  tablaSimple(
    ['Caso de uso', 'Nombre', 'Casos'],
    casosPorCu.map((c) => [c.cu, c.nombre, String(c.casos.length)]),
    [1500, ANCHO - 1500 - 1100, 1100],
  ),
];

const cuerpo = casosPorCu.flatMap((cu) => [
  new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: true, children: [new TextRun({ text: `${cu.cu} · ${cu.nombre}`, font: LETRA })] }),
  new Paragraph({ spacing: { after: 160 }, children: runs(`Módulo: ${cu.bloque}. ${cu.casos.length} caso(s) de prueba.`, { color: SUAVE, size: 20 }) }),
  ...cu.casos.flatMap((c) => [tablaCaso(c), new Paragraph({ spacing: { after: 240 } })]),
]);

const doc = new Document({
  creator: 'Equipo Acalud',
  title: 'Acalud v2 — Casos de prueba',
  description: 'Casos de prueba de los 37 casos de uso de Acalud v2, para completar al ejecutarlos.',
  styles: {
    default: { document: { run: { font: LETRA, size: 21 } } },
    paragraphStyles: [
      { id: 'Title', name: 'Title', basedOn: 'Normal', next: 'Normal', run: { font: LETRA, size: 52, bold: true, color: '1F1A24' }, paragraph: { spacing: { before: 0, after: 240 }, keepNext: true } },
      { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: LETRA, size: 32, bold: true, color: MARCA }, paragraph: { spacing: { before: 0, after: 120 }, keepNext: true, outlineLevel: 0 } },
      { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: LETRA, size: 25, bold: true, color: '1F1A24' }, paragraph: { spacing: { before: 280, after: 100 }, keepNext: true, outlineLevel: 1 } },
    ],
  },
  numbering: {
    config: [
      { reference: 'numerada', levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 340, hanging: 300 } } } }] },
      { reference: 'vinetas', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 340, hanging: 260 } } } }] },
    ],
  },
  sections: [
    {
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } },
      footers: {
        default: new Footer({
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              children: [
                new TextRun({ text: 'Casos de prueba Acalud v2 · Página ', font: LETRA, size: 16, color: SUAVE }),
                new TextRun({ children: [PageNumber.CURRENT], font: LETRA, size: 16, color: SUAVE }),
                new TextRun({ text: ' de ', font: LETRA, size: 16, color: SUAVE }),
                new TextRun({ children: [PageNumber.TOTAL_PAGES], font: LETRA, size: 16, color: SUAVE }),
              ],
            }),
          ],
        }),
      },
      children: [...portada, ...comoCompletar, ...cuerpo],
    },
  ],
});

const faltaPost = fuente.casos.filter((c) => !c.post).map((c) => c.id);
if (faltaPost.length) {
  console.error(`Casos sin postcondiciones: ${faltaPost.join(', ')}`);
  process.exit(1);
}

writeFileSync(salida, await Packer.toBuffer(doc));
console.log(`casos-de-prueba.docx: ${fuente.casos.length} casos en ${casosPorCu.length} CU.`);
