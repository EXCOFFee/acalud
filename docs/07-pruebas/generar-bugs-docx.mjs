// V147 · Arma registro-de-bugs.docx desde registro-de-bugs.json: un informe por bug encontrado
// durante el desarrollo, con el mismo formato y estilo que casos-de-prueba.docx.
//
// Uso (desde esta carpeta): pnpm install --ignore-workspace && pnpm bugs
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
const fuente = JSON.parse(readFileSync(join(aqui, 'registro-de-bugs.json'), 'utf8'));
const salida = join(aqui, 'registro-de-bugs.docx');
const bugs = fuente.bugs;

// Misma paleta que casos-de-prueba.docx.
const MARCA = '7A00AD';
const MARCA_CLARA = 'F3E6FA';
const BORDE = 'C9BED3';
const SUAVE = '5D5566';
const LETRA = 'Arial';

// A4 con márgenes de 2 cm: 11906 − 2 × 1134 = 9638 DXA de ancho útil.
const ANCHO = 9638;
const COL_ETIQUETA = 2700;
const COL_VALOR = ANCHO - COL_ETIQUETA;

const FECHA = '17/12/2026';
const VERSION = 'V147';

const CAMPOS = ['id', 'titulo', 'fecha', 'modulo', 'origen', 'tipo', 'severidad', 'descripcion', 'pasos', 'esperado', 'obtenido', 'causa', 'solucion', 'verificacion', 'commit', 'estado'];
const SEVERIDADES = ['Crítica', 'Alta', 'Media', 'Baja'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

// ---------- controles: el Word no se genera con datos incompletos ----------

const problemas = [];
bugs.forEach((b, i) => {
  for (const c of CAMPOS) if (b[c] === undefined || b[c] === '' || (Array.isArray(b[c]) && b[c].length === 0)) problemas.push(`${b.id ?? `#${i}`}: falta «${c}»`);
  if (!SEVERIDADES.includes(b.severidad)) problemas.push(`${b.id}: severidad «${b.severidad}» desconocida`);
  if (b.id !== `BUG-${String(i + 1).padStart(3, '0')}`) problemas.push(`${b.id}: numeración fuera de orden`);
});
if (problemas.length) {
  console.error(problemas.join('\n'));
  process.exit(1);
}

// ---------- texto ----------

const fecha = (iso) => iso.split('-').reverse().join('/');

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

function parrafos(valor, { numerar = false, seguir = true, negrita = false } = {}) {
  const items = Array.isArray(valor) ? valor : [valor];
  const instancia = ++lista;
  return items.map(
    (t) =>
      new Paragraph({
        keepNext: seguir,
        keepLines: true,
        spacing: { before: 0, after: 40 },
        ...(numerar && items.length > 1 ? { numbering: { reference: 'numerada', level: 0, instance: instancia } } : {}),
        children: runs(t, negrita ? { bold: true } : {}),
      }),
  );
}

function fila(etiqueta, contenido, { cabecera = false, ultima = false } = {}) {
  return new TableRow({
    cantSplit: true,
    children: [
      new TableCell({
        width: { size: COL_ETIQUETA, type: WidthType.DXA },
        shading: { fill: cabecera ? MARCA : MARCA_CLARA, type: ShadingType.CLEAR, color: 'auto' },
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

function tablaBug(b) {
  return new Table({
    width: { size: ANCHO, type: WidthType.DXA },
    columnWidths: [COL_ETIQUETA, COL_VALOR],
    rows: [
      fila('ID del Bug', b.id, { cabecera: true }),
      fila('Título', () => parrafos(b.titulo, { negrita: true })),
      fila('Fecha de detección', () => parrafos(fecha(b.fecha))),
      fila('Módulo / Caso de uso', () => parrafos(b.modulo)),
      fila('Cómo se detectó', () => parrafos(b.origen)),
      fila('Tipo', () => parrafos(b.tipo)),
      fila('Severidad', () => parrafos(b.severidad)),
      fila('Descripción', () => parrafos(b.descripcion)),
      fila('Pasos para reproducir', () => parrafos(b.pasos, { numerar: true })),
      fila('Resultado Esperado', () => parrafos(b.esperado)),
      fila('Resultado Obtenido', () => parrafos(b.obtenido)),
      fila('Causa', () => parrafos(b.causa)),
      fila('Solución', () => parrafos(b.solucion)),
      fila('Verificación', () => parrafos(b.verificacion)),
      fila('Commit', () => parrafos(b.commit)),
      fila('Estado', (u) => parrafos(b.estado, { seguir: !u }), { ultima: true }),
    ],
  });
}

// ---------- tablas chicas ----------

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
const h1 = (texto, salto = true) => new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: salto, children: [new TextRun({ text: texto, font: LETRA })] });
const h2 = (texto) => new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun({ text: texto, font: LETRA })] });

/** Cuenta por un campo, de mayor a menor (o en el orden dado). */
function conteo(campo, orden) {
  const m = new Map();
  for (const b of bugs) m.set(b[campo], (m.get(b[campo]) ?? 0) + 1);
  const claves = orden ?? [...m.keys()].sort((a, b) => m.get(b) - m.get(a) || a.localeCompare(b, 'es'));
  return claves.filter((k) => m.has(k)).map((k) => [k, String(m.get(k))]);
}

/** Agrupa el origen en categorías generales para el resumen. */
function categoriaOrigen(o) {
  if (/^Equipo|celular real/i.test(o)) return 'Pruebas manuales del equipo';
  if (/^Auditoría técnica/i.test(o)) return 'Auditoría técnica del 09/12/2026';
  if (/accesibilidad/i.test(o)) return 'Auditoría de accesibilidad';
  if (/code review|Revisión|revisión/i.test(o)) return 'Revisión de código';
  if (/CI|Compilación|editor|despliegue|producción/i.test(o)) return 'Compilación, CI y despliegue';
  return 'Pruebas y uso durante el desarrollo';
}

// ---------- documento ----------

const desde = fecha(bugs[0].fecha);
const hasta = fecha(bugs.at(-1).fecha);

const portada = [
  new Paragraph({ spacing: { before: 2400, after: 200 }, children: [new TextRun({ text: 'Acalud v2', font: LETRA, size: 28, color: MARCA, bold: true })] }),
  new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun({ text: 'Registro de bugs', font: LETRA })] }),
  p(`${bugs.length} errores encontrados y corregidos durante el desarrollo, del ${desde} al ${hasta}.`, { size: 24, color: SUAVE }),
  new Paragraph({ spacing: { before: 600 } }),
  p(`Versión: ${VERSION}, ${FECHA}.`),
  p('Proyecto: Trabajo final, Escuela Da Vinci (Ciudad de Buenos Aires).'),
  p(`Fuente: ${fuente.fuente}.`, { color: SUAVE }),
];

const resumen = [
  h1('Cómo leer este registro'),
  p('Cada bug ocupa una tabla con el formato de un informe de defecto: qué pasaba, cómo reproducirlo, qué se esperaba y qué se obtuvo, la causa, la solución y cómo se comprobó que quedó resuelto. El «Commit» identifica el cambio en el repositorio de GitHub donde se corrigió.'),
  p('Todos los bugs del registro están resueltos. Los códigos como «404», «409», «422» o «500» son las respuestas del servidor: 4xx es un pedido rechazado y 500 es un error interno.'),
  h2('Escala de severidad'),
  vineta('Crítica: pérdida de datos o de dinero, un problema de seguridad grave o la aplicación no funciona.'),
  vineta('Alta: una función importante falla y no hay forma de evitarlo.'),
  vineta('Media: la función falla en parte o tiene una alternativa.'),
  vineta('Baja: detalle visual, de mantenimiento o sin impacto directo para el usuario.'),
  p('La severidad se estimó al documentar cada bug, según su impacto.', { color: SUAVE }),
  h2('Resumen por severidad'),
  tablaSimple(['Severidad', 'Bugs'], conteo('severidad', SEVERIDADES), [ANCHO - 1500, 1500]),
  h2('Resumen por tipo'),
  tablaSimple(['Tipo', 'Bugs'], conteo('tipo'), [ANCHO - 1500, 1500]),
  h2('Cómo se detectaron'),
  tablaSimple(
    ['Origen', 'Bugs'],
    (() => {
      const m = new Map();
      for (const b of bugs) m.set(categoriaOrigen(b.origen), (m.get(categoriaOrigen(b.origen)) ?? 0) + 1);
      return [...m].sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, String(v)]);
    })(),
    [ANCHO - 1500, 1500],
  ),
  h1('Índice de bugs'),
  tablaSimple(
    ['ID', 'Título', 'Severidad', 'Fecha'],
    bugs.map((b) => [b.id, b.titulo, b.severidad, fecha(b.fecha)]),
    [1100, ANCHO - 1100 - 1250 - 1250, 1250, 1250],
  ),
];

// Un capítulo por mes, en orden cronológico.
const meses = [];
for (const b of bugs) {
  const clave = b.fecha.slice(0, 7);
  if (meses.at(-1)?.clave !== clave) meses.push({ clave, bugs: [] });
  meses.at(-1).bugs.push(b);
}

const cuerpo = meses.flatMap((m) => {
  const [anio, mes] = m.clave.split('-');
  const nombre = MESES[Number(mes) - 1];
  return [
    h1(`${nombre.charAt(0).toUpperCase()}${nombre.slice(1)} de ${anio}`),
    new Paragraph({ spacing: { after: 160 }, children: runs(`${m.bugs.length} bug(s): ${m.bugs[0].id} a ${m.bugs.at(-1).id}.`, { color: SUAVE, size: 20 }) }),
    ...m.bugs.flatMap((b) => [tablaBug(b), new Paragraph({ spacing: { after: 240 } })]),
  ];
});

const doc = new Document({
  creator: 'Equipo Acalud',
  title: 'Acalud v2 — Registro de bugs',
  description: 'Bugs encontrados y corregidos durante el desarrollo de Acalud v2.',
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
                new TextRun({ text: 'Registro de bugs Acalud v2 · Página ', font: LETRA, size: 16, color: SUAVE }),
                new TextRun({ children: [PageNumber.CURRENT], font: LETRA, size: 16, color: SUAVE }),
                new TextRun({ text: ' de ', font: LETRA, size: 16, color: SUAVE }),
                new TextRun({ children: [PageNumber.TOTAL_PAGES], font: LETRA, size: 16, color: SUAVE }),
              ],
            }),
          ],
        }),
      },
      children: [...portada, ...resumen, ...cuerpo],
    },
  ],
});

writeFileSync(salida, await Packer.toBuffer(doc));
console.log(`registro-de-bugs.docx: ${bugs.length} bugs en ${meses.length} meses.`);
