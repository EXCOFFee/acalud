#!/usr/bin/env node
// Genera docs/07-pruebas/casos-de-prueba.html a partir de casos-de-prueba.json (V121).
//
// Uso (desde la raíz del repo):
//   node docs/07-pruebas/generar.mjs [--resultados <carpeta con reportes JSON>]
//
// Qué hace:
//   1. Valida que cada test citado en «trazas» exista literalmente en su archivo de spec.
//      Si alguno no existe (se renombró o se borró), termina con código 1 y no escribe nada:
//      así la trazabilidad no puede quedar desactualizada sin que nadie lo note.
//   2. Si se le pasa --resultados, lee los reportes JSON de Vitest (--reporter=json) y de
//      Playwright (--reporter=json) y marca cada caso como Pasó / Falló / Sin ejecutar.
//   3. Escribe un HTML autocontenido: sin fuentes ni scripts externos, con modo claro/oscuro,
//      versión imprimible y filtros que solo aparecen si hay JavaScript.

import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join, basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, '..', '..');
const fuente = JSON.parse(readFileSync(join(aqui, 'casos-de-prueba.json'), 'utf8'));

const args = process.argv.slice(2);
const iRes = args.indexOf('--resultados');
const carpetaResultados = iRes >= 0 ? resolve(args[iRes + 1] ?? '') : null;

// ── 1. Trazabilidad: cada título citado tiene que existir en su spec ──────────────────────────────
const cacheSpecs = new Map();
const leerSpec = (ruta) => {
  if (!cacheSpecs.has(ruta)) {
    const abs = join(raiz, ruta);
    cacheSpecs.set(ruta, existsSync(abs) ? readFileSync(abs, 'utf8') : null);
  }
  return cacheSpecs.get(ruta);
};
// Un título puede estar escrito en el código con comillas escapadas.
const variantes = (t) => [t, t.replace(/"/g, '\\"'), t.replace(/'/g, "\\'")];

const huerfanos = [];
const ids = new Set();
for (const caso of fuente.casos) {
  if (ids.has(caso.id)) huerfanos.push(`${caso.id}: id repetido`);
  ids.add(caso.id);
  if (!fuente.cus.some((c) => c.cu === caso.cu)) huerfanos.push(`${caso.id}: ${caso.cu} no está en la lista de CU`);
  if (!caso.trazas?.length) huerfanos.push(`${caso.id}: no cita ningún test`);
  for (const [alias, titulo] of caso.trazas ?? []) {
    const ruta = fuente.specs[alias];
    if (!ruta) { huerfanos.push(`${caso.id}: alias de spec desconocido «${alias}»`); continue; }
    const codigo = leerSpec(ruta);
    if (codigo === null) { huerfanos.push(`${caso.id}: no existe ${ruta}`); continue; }
    if (!variantes(titulo).some((v) => codigo.includes(v))) huerfanos.push(`${caso.id}: «${titulo}» no está en ${ruta}`);
  }
}
const sinCasos = fuente.cus.filter((c) => !fuente.casos.some((x) => x.cu === c.cu)).map((c) => c.cu);
if (sinCasos.length) huerfanos.push(`CU sin casos: ${sinCasos.join(', ')}`);
if (huerfanos.length) {
  console.error(`Trazabilidad rota (${huerfanos.length}):\n- ${huerfanos.join('\n- ')}`);
  process.exit(1);
}

// ── 2. Resultados de la última corrida ─────────────────────────────────────────────────────────────
const resultados = new Map(); // «archivo::título» → passed | failed | skipped
const peor = (a, b) => (a === 'failed' || b === 'failed' ? 'failed' : a === 'passed' || b === 'passed' ? 'passed' : 'skipped');
const anotar = (archivo, titulo, estado) => {
  const clave = `${basename(archivo)}::${titulo}`;
  const normal = estado === 'passed' || estado === 'expected' ? 'passed' : estado === 'failed' || estado === 'unexpected' || estado === 'timedOut' ? 'failed' : 'skipped';
  resultados.set(clave, resultados.has(clave) ? peor(resultados.get(clave), normal) : normal);
};
const recorrerPlaywright = (suite, archivo) => {
  const file = suite.file ?? archivo;
  for (const spec of suite.specs ?? []) {
    const estados = (spec.tests ?? []).flatMap((t) => (t.results ?? []).map((r) => r.status));
    anotar(spec.file ?? file, spec.title, spec.ok === false ? 'failed' : estados.length ? (estados.every((s) => s === 'skipped') ? 'skipped' : 'passed') : 'skipped');
  }
  for (const hija of suite.suites ?? []) recorrerPlaywright(hija, file);
};
let fechaCorrida = null;
if (carpetaResultados) {
  for (const nombre of readdirSync(carpetaResultados).filter((n) => n.endsWith('.json'))) {
    const reporte = JSON.parse(readFileSync(join(carpetaResultados, nombre), 'utf8'));
    if (Array.isArray(reporte.testResults)) {
      for (const archivo of reporte.testResults) for (const t of archivo.assertionResults ?? []) anotar(archivo.name, t.title, t.status);
      if (reporte.startTime) fechaCorrida = Math.max(fechaCorrida ?? 0, reporte.startTime);
    } else if (Array.isArray(reporte.suites)) {
      for (const s of reporte.suites) recorrerPlaywright(s, s.file);
      const inicio = Date.parse(reporte.stats?.startTime ?? '');
      if (!Number.isNaN(inicio)) fechaCorrida = Math.max(fechaCorrida ?? 0, inicio);
    }
  }
}
const estadoTraza = (alias, titulo) => resultados.get(`${basename(fuente.specs[alias])}::${titulo}`) ?? 'sin';
const estadoCaso = (caso) => {
  const e = caso.trazas.map(([a, t]) => estadoTraza(a, t));
  if (e.includes('failed')) return 'fallo';
  if (e.every((x) => x === 'passed')) return 'paso';
  if (e.some((x) => x === 'passed')) return 'parcial';
  return 'sin';
};

// ── 3. HTML ────────────────────────────────────────────────────────────────────────────────────────
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const txt = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>');
const TIPOS = { positivo: 'Positivo', negativo: 'Negativo', borde: 'Borde', seguridad: 'Seguridad' };
const ESTADOS = { paso: 'Pasó', fallo: 'Falló', parcial: 'Parcial', sin: 'Sin ejecutar' };
const ETQ_TRAZA = { passed: 'pasó', failed: 'falló', skipped: 'omitido', sin: 'sin ejecutar' };
const capa = (ruta) => (ruta.includes('/e2e/') ? 'E2E' : ruta.includes('/integration/') ? 'Integración' : 'Unitario');

const casos = fuente.casos.map((c) => ({ ...c, estado: estadoCaso(c), bloque: fuente.cus.find((x) => x.cu === c.cu).bloque }));
const cuenta = (f) => casos.filter(f).length;
const bloques = [...new Set(fuente.cus.map((c) => c.bloque))];
const fechaTxt = fechaCorrida ? new Date(fechaCorrida).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', dateStyle: 'short', timeStyle: 'short' }) : null;

const filaMatriz = (cu) => {
  const de = casos.filter((c) => c.cu === cu.cu);
  const celdas = Object.keys(TIPOS).map((t) => `<td class="num">${de.filter((c) => c.tipo === t).length || '—'}</td>`).join('');
  const ok = de.filter((c) => c.estado === 'paso').length;
  return `<tr><th scope="row"><a href="#${cu.cu}">${cu.cu}</a></th><td>${esc(cu.nombre)}</td>${celdas}<td class="num">${de.length}</td><td class="num">${ok}/${de.length}</td></tr>`;
};

const tarjeta = (c) => {
  const trazas = c.trazas
    .map(([a, t]) => {
      const ruta = fuente.specs[a];
      const e = estadoTraza(a, t);
      return `<li><span class="etq t-${e}">${ETQ_TRAZA[e]}</span> <span class="capa">${capa(ruta)}</span> <code>${esc(ruta)}</code><br><q>${esc(t)}</q></li>`;
    })
    .join('');
  const lista = (xs, tag = 'ul') => `<${tag}>${xs.map((x) => `<li>${txt(x)}</li>`).join('')}</${tag}>`;
  return `<article class="caso" id="${c.id}" data-cu="${c.cu}" data-bloque="${esc(c.bloque)}" data-tipo="${c.tipo}" data-estado="${c.estado}">
  <header>
    <h4><span class="id">${c.id}</span> ${esc(c.titulo)}</h4>
    <p class="meta"><span class="etq tipo-${c.tipo}">${TIPOS[c.tipo]}</span> <span class="etq prio">Prioridad ${esc(c.prioridad)}</span> <span>Flujo: ${esc(c.flujo)}</span> <span class="etq e-${c.estado}">${ESTADOS[c.estado]}</span></p>
  </header>
  <div class="cuerpo">
    <div><h5>Precondiciones</h5>${lista(c.pre)}</div>
    <div><h5>Datos de prueba</h5>${lista(c.datos)}</div>
    <div><h5>Pasos</h5>${lista(c.pasos, 'ol')}</div>
    <div><h5>Resultado esperado</h5>${lista(c.esperado)}</div>
  </div>
  ${c.manual ? `<p class="nota">${txt(c.manual)}</p>` : ''}
  <div class="trazas"><h5>Trazabilidad y resultado obtenido</h5><ul>${trazas}</ul></div>
</article>`;
};

const secciones = fuente.cus
  .map((cu) => `<section class="cu" id="${cu.cu}" data-cu="${cu.cu}" data-bloque="${esc(cu.bloque)}" aria-labelledby="t-${cu.cu}">
<h3 id="t-${cu.cu}">${cu.cu} · ${esc(cu.nombre)}</h3>
${casos.filter((c) => c.cu === cu.cu).map(tarjeta).join('\n')}
</section>`)
  .join('\n');

const cuentas = Object.values(fuente.cuentas).map((c) => `<tr><td><code>${esc(c.email)}</code></td><td>${esc(c.rol)}</td></tr>`).join('');
const opciones = (pares) => pares.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('');

const html = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>Acalud — Casos de prueba (${esc(fuente.version)})</title>
<style>
  :root {
    --fondo: #faf8fc; --superficie: #ffffff; --tinta: #1f1a24; --suave: #5d5566; --borde: #ddd6e3;
    --marca: #7a00ad; --marca-clara: #f3e6fa; --verde: #1d6b3a; --verde-clara: #e5f3ea;
    --ambar: #8a5300; --ambar-clara: #fff1d6; --rojo: #a11d1d; --rojo-clara: #fdeaea; --codigo: #f0ecf3;
  }
  @media (prefers-color-scheme: dark) {
    :root:not([data-tema="claro"]) {
      --fondo: #141117; --superficie: #1d1922; --tinta: #ece6f0; --suave: #b0a7b9; --borde: #3a3242;
      --marca: #e0a6ff; --marca-clara: #2c1d36; --verde: #8fd6a8; --verde-clara: #17291e;
      --ambar: #f2bd62; --ambar-clara: #2e2414; --rojo: #f39a9a; --rojo-clara: #321b1b; --codigo: #272130;
    }
  }
  :root[data-tema="oscuro"] {
    --fondo: #141117; --superficie: #1d1922; --tinta: #ece6f0; --suave: #b0a7b9; --borde: #3a3242;
    --marca: #e0a6ff; --marca-clara: #2c1d36; --verde: #8fd6a8; --verde-clara: #17291e;
    --ambar: #f2bd62; --ambar-clara: #2e2414; --rojo: #f39a9a; --rojo-clara: #321b1b; --codigo: #272130;
  }
  * { box-sizing: border-box; }
  html, body { overflow-x: clip; }
  body { margin: 0; background: var(--fondo); color: var(--tinta); font: 16px/1.6 "Segoe UI", system-ui, -apple-system, Arial, sans-serif; }
  .contenedor { max-width: 1040px; margin: 0 auto; padding: 0 16px 64px; }
  header.portada { padding: 40px 0 24px; border-bottom: 3px solid var(--marca); margin-bottom: 24px; }
  h1 { font-size: clamp(1.8rem, 4.5vw, 2.5rem); margin: 0 0 .4rem; line-height: 1.15; overflow-wrap: break-word; }
  h2 { font-size: 1.45rem; margin: 2.4rem 0 .8rem; padding-bottom: .3rem; border-bottom: 2px solid var(--borde); }
  h3 { font-size: 1.2rem; margin: 2rem 0 .6rem; color: var(--marca); scroll-margin-top: 12px; }
  h4 { font-size: 1.04rem; margin: 0; }
  h5 { font-size: .9rem; margin: .2rem 0 .2rem; color: var(--suave); }
  p { margin: 0 0 .8rem; }
  .sub { color: var(--suave); }
  a { color: var(--marca); }
  a:focus-visible, button:focus-visible, select:focus-visible, input:focus-visible { outline: 3px solid var(--marca); outline-offset: 2px; }
  code { font-family: Consolas, "Cascadia Mono", monospace; font-size: .86em; background: var(--codigo); padding: .05em .35em; border-radius: 4px; overflow-wrap: anywhere; }
  q { quotes: "«" "»"; }
  .metricas { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin: 16px 0; }
  .metrica { background: var(--superficie); border: 1px solid var(--borde); border-radius: 10px; padding: 14px; }
  .metrica b { display: block; font-size: 1.7rem; color: var(--marca); font-variant-numeric: tabular-nums; line-height: 1.1; }
  .metrica span { font-size: .88rem; color: var(--suave); }
  .caja { background: var(--marca-clara); border: 1px solid var(--borde); border-left: 5px solid var(--marca); border-radius: 8px; padding: 14px 16px; margin: 14px 0; }
  .caja.aviso { background: var(--ambar-clara); border-left-color: var(--ambar); }
  .caja > :last-child { margin-bottom: 0; }
  .tabla { overflow-x: auto; margin: 10px 0 16px; border: 1px solid var(--borde); border-radius: 8px; background: var(--superficie); }
  table { width: 100%; border-collapse: collapse; font-size: .92rem; }
  caption { text-align: left; padding: 10px 11px 0; color: var(--suave); }
  th, td { padding: 8px 11px; border-bottom: 1px solid var(--borde); text-align: left; vertical-align: top; }
  thead th { background: var(--codigo); font-weight: 600; white-space: nowrap; }
  tbody tr:last-child > * { border-bottom: 0; }
  .num { font-variant-numeric: tabular-nums; text-align: right; white-space: nowrap; }
  .etq { display: inline-block; font-size: .78rem; font-weight: 600; padding: .05em .6em; border-radius: 999px; border: 1px solid var(--borde); background: var(--codigo); color: var(--tinta); white-space: nowrap; }
  .tipo-positivo { background: var(--verde-clara); color: var(--verde); border-color: currentColor; }
  .tipo-negativo { background: var(--ambar-clara); color: var(--ambar); border-color: currentColor; }
  .tipo-borde { background: var(--marca-clara); color: var(--marca); border-color: currentColor; }
  .tipo-seguridad { background: var(--rojo-clara); color: var(--rojo); border-color: currentColor; }
  .e-paso, .t-passed { background: var(--verde); color: var(--superficie); border-color: var(--verde); }
  .e-fallo, .t-failed { background: var(--rojo); color: var(--superficie); border-color: var(--rojo); }
  .e-parcial { background: var(--ambar); color: var(--superficie); border-color: var(--ambar); }
  .caso { background: var(--superficie); border: 1px solid var(--borde); border-radius: 10px; padding: 14px 16px; margin: 12px 0; }
  .caso .id { font-family: Consolas, "Cascadia Mono", monospace; color: var(--marca); margin-right: .3rem; }
  .meta { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; margin: .4rem 0 .6rem; font-size: .9rem; color: var(--suave); }
  .cuerpo { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr)); gap: 4px 18px; }
  .cuerpo ul, .cuerpo ol, .trazas ul { margin: 0 0 .4rem; padding-left: 1.2rem; }
  .trazas { border-top: 1px dashed var(--borde); margin-top: 6px; padding-top: 6px; font-size: .9rem; }
  .trazas ul { list-style: none; padding-left: 0; }
  .trazas li { margin: .35rem 0; }
  .capa { font-size: .8rem; color: var(--suave); }
  .nota { font-size: .9rem; color: var(--ambar); margin: .4rem 0 0; }
  form.filtros { display: flex; flex-wrap: wrap; gap: 10px 16px; align-items: end; background: var(--superficie); border: 1px solid var(--borde); border-radius: 10px; padding: 12px 14px; }
  form.filtros label { display: grid; gap: 2px; font-size: .88rem; color: var(--suave); }
  select, input[type="search"], button { font: inherit; color: var(--tinta); background: var(--fondo); border: 1px solid var(--borde); border-radius: 6px; padding: 5px 8px; min-height: 36px; }
  button { cursor: pointer; }
  #conteo { margin: .6rem 0; color: var(--suave); }
  .tema { float: right; margin-top: 4px; }
  .pie { margin-top: 3rem; padding-top: 1rem; border-top: 1px solid var(--borde); color: var(--suave); font-size: .86rem; }
  [hidden] { display: none !important; }
  @media print {
    .tema, form.filtros, #conteo { display: none !important; }
    body { background: #fff; color: #000; font-size: 11pt; }
    .caso, tr, .metrica { break-inside: avoid; }
    h2, h3 { break-after: avoid; }
    a { color: inherit; text-decoration: none; }
  }
</style>
</head>
<body>
<div class="contenedor">
<header class="portada">
  <button class="tema" type="button" id="tema" hidden>Cambiar a modo oscuro</button>
  <h1>Casos de prueba de Acalud</h1>
  <p class="sub">Los 37 casos de uso v2, con los datos de demostración de la base y el test automático que respalda cada caso. Versión ${esc(fuente.version)}, ${esc(fuente.fecha)}.</p>
</header>

<main>
<h2 id="resumen">Resumen</h2>
<div class="metricas">
  <div class="metrica"><b>${casos.length}</b><span>casos de prueba</span></div>
  <div class="metrica"><b>${new Set(casos.map((c) => c.cu)).size}/${fuente.cus.length}</b><span>casos de uso cubiertos</span></div>
  <div class="metrica"><b>${cuenta((c) => c.estado === 'paso')}</b><span>pasaron en la última corrida</span></div>
  <div class="metrica"><b>${cuenta((c) => c.estado === 'fallo')}</b><span>fallaron</span></div>
  <div class="metrica"><b>${cuenta((c) => c.estado === 'sin' || c.estado === 'parcial')}</b><span>sin ejecutar o parciales</span></div>
  <div class="metrica"><b>${new Set(casos.flatMap((c) => c.trazas.map(([a, t]) => a + t))).size}</b><span>tests automáticos citados</span></div>
</div>
<p>${fechaTxt ? `Resultados de la corrida del ${esc(fechaTxt)} (hora argentina).` : 'Este documento se generó sin reportes de ejecución: todos los casos figuran «Sin ejecutar».'}
Positivos: ${cuenta((c) => c.tipo === 'positivo')} · negativos: ${cuenta((c) => c.tipo === 'negativo')} · de borde: ${cuenta((c) => c.tipo === 'borde')} · de seguridad: ${cuenta((c) => c.tipo === 'seguridad')}.</p>

<div class="caja">
  <p><strong>Cómo leer cada caso.</strong> Sigue la estructura de ISO/IEC/IEEE 29119-3 (antes IEEE 829): identificador, objetivo, precondiciones, datos de prueba, pasos, resultado esperado y resultado obtenido.</p>
  <p>Los pasos se pueden hacer a mano en ${esc(fuente.entorno.web)} con las cuentas demo. El «resultado obtenido» sale del test automático citado: el generador falla si alguno de esos tests deja de existir.</p>
</div>

<h2 id="entorno">Entorno y datos de prueba</h2>
<ul>
  <li>Web: <a href="${esc(fuente.entorno.web)}">${esc(fuente.entorno.web)}</a> · API: <code>${esc(fuente.entorno.api)}</code> · ${esc(fuente.entorno.apk)}.</li>
  <li>${txt(fuente.entorno.datos)}</li>
</ul>
<div class="tabla"><table>
  <caption>Cuentas de demostración</caption>
  <thead><tr><th scope="col">Correo</th><th scope="col">Rol y situación</th></tr></thead>
  <tbody>${cuentas}</tbody>
</table></div>
<div class="caja aviso"><p>Hay acciones que modifican los datos demo, como aprobar, prestar, devolver o cancelar. Para volver al estado inicial: <code>pnpm --filter @acalud/api seed:demo:limpiar</code> y después <code>seed:demo</code>. Los PDF de los presupuestos del seed no existen en el almacenamiento: para mostrar un PDF en vivo, emitilo antes desde el Backoffice (CP-33-A).</p></div>

<h2 id="matriz">Matriz de cobertura</h2>
<div class="tabla"><table>
  <caption>Casos por caso de uso y tipo</caption>
  <thead><tr><th scope="col">CU</th><th scope="col">Nombre</th>${Object.values(TIPOS).map((t) => `<th scope="col" class="num">${t}</th>`).join('')}<th scope="col" class="num">Total</th><th scope="col" class="num">Pasaron</th></tr></thead>
  <tbody>${fuente.cus.map(filaMatriz).join('')}</tbody>
</table></div>

<h2 id="casos">Casos</h2>
<form class="filtros" id="filtros" hidden aria-label="Filtrar casos">
  <label>Bloque<select id="f-bloque"><option value="">Todos</option>${opciones(bloques.map((b) => [b, b]))}</select></label>
  <label>Caso de uso<select id="f-cu"><option value="">Todos</option>${opciones(fuente.cus.map((c) => [c.cu, `${c.cu} · ${c.nombre}`]))}</select></label>
  <label>Tipo<select id="f-tipo"><option value="">Todos</option>${opciones(Object.entries(TIPOS))}</select></label>
  <label>Resultado<select id="f-estado"><option value="">Todos</option>${opciones(Object.entries(ESTADOS))}</select></label>
  <label>Buscar<input type="search" id="f-texto" placeholder="Correo, juego, flujo…"></label>
  <button type="reset">Limpiar</button>
</form>
<p id="conteo" role="status" aria-live="polite"></p>
${secciones}
</main>

<footer class="pie">
  <p>Generado con <code>node docs/07-pruebas/generar.mjs</code> desde <code>docs/07-pruebas/casos-de-prueba.json</code>. No edites este HTML a mano: cambiá el JSON y volvé a generar.</p>
</footer>
</div>
<script>
(() => {
  const raiz = document.documentElement;
  const boton = document.getElementById('tema');
  const oscuro = () => raiz.dataset.tema ? raiz.dataset.tema === 'oscuro' : matchMedia('(prefers-color-scheme: dark)').matches;
  const rotular = () => { boton.textContent = oscuro() ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'; };
  boton.hidden = false; rotular();
  boton.addEventListener('click', () => { raiz.dataset.tema = oscuro() ? 'claro' : 'oscuro'; rotular(); });

  const form = document.getElementById('filtros');
  form.hidden = false;
  const casos = [...document.querySelectorAll('.caso')];
  const secciones = [...document.querySelectorAll('section.cu')];
  const conteo = document.getElementById('conteo');
  const valor = (id) => document.getElementById(id).value;
  const aplicar = () => {
    const f = { bloque: valor('f-bloque'), cu: valor('f-cu'), tipo: valor('f-tipo'), estado: valor('f-estado'), texto: valor('f-texto').trim().toLowerCase() };
    let visibles = 0;
    for (const c of casos) {
      const ok = (!f.bloque || c.dataset.bloque === f.bloque) && (!f.cu || c.dataset.cu === f.cu) && (!f.tipo || c.dataset.tipo === f.tipo)
        && (!f.estado || c.dataset.estado === f.estado) && (!f.texto || c.textContent.toLowerCase().includes(f.texto));
      c.hidden = !ok; if (ok) visibles++;
    }
    for (const s of secciones) s.hidden = !s.querySelector('.caso:not([hidden])');
    conteo.textContent = visibles === casos.length ? 'Se muestran los ' + casos.length + ' casos.' : 'Se muestran ' + visibles + ' de ' + casos.length + ' casos.';
  };
  form.addEventListener('input', aplicar);
  form.addEventListener('reset', () => setTimeout(aplicar));
  form.addEventListener('submit', (e) => e.preventDefault());
  aplicar();
})();
</script>
</body>
</html>
`;

writeFileSync(join(aqui, 'casos-de-prueba.html'), html, 'utf8');
console.log(`casos-de-prueba.html: ${casos.length} casos, ${fuente.cus.length} CU, ${resultados.size} resultados leídos${fechaTxt ? ` (corrida ${fechaTxt})` : ''}.`);
