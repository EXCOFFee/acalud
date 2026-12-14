#!/usr/bin/env node
// Genera los íconos de Acalud a partir del logo maestro `brand/acalud-marca.svg` (V122).
//
// Uso (desde apps/web):  node scripts/iconos.mjs [web] [android]
//   web      → app/icon.svg (favicon) y app/apple-icon.png
//   android  → íconos del launcher y splash de la APK (V123)
// Sin argumentos genera todo. `sharp` llega con `next` (no es dependencia directa de la web).

import { Buffer } from 'node:buffer';
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sharp = createRequire(createRequire(import.meta.url).resolve('next'))('sharp');

export const VIOLETA = '#8a00c2'; // token --marca (modo claro)
const BLANCO = '#ffffff';

const maestro = readFileSync(join(raiz, 'brand', 'acalud-marca.svg'), 'utf8');
const trazo = maestro.match(/ d="([^"]+)"/)[1];

/** SVG cuadrado: fondo opcional (con radio en % del lado) y el logo ocupando `escala` del lado. */
const componer = ({ fondo = null, radio = 0, color = BLANCO, escala = 0.74 }) => {
  const margen = (100 - escala * 100) / 2;
  const base = fondo ? `<rect width="100" height="100" rx="${radio}" fill="${fondo}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${base}<path transform="translate(${margen} ${margen}) scale(${escala})" fill="${color}" fill-rule="evenodd" d="${trazo}"/></svg>`;
};

const png = (svg, lado, destino, fondoPlano = null) => {
  mkdirSync(dirname(destino), { recursive: true });
  let img = sharp(Buffer.from(svg), { density: 72 * Math.max(1, lado / 100) }).resize(lado, lado);
  if (fondoPlano) img = img.flatten({ background: fondoPlano });
  return img.png({ compressionLevel: 9 }).toFile(destino);
};

async function web() {
  // Favicon: ficha violeta redondeada con el logo blanco. Se lee igual en pestañas claras y oscuras.
  writeFileSync(
    join(raiz, 'app', 'icon.svg'),
    `<!-- Favicon de Acalud (V122): generado por scripts/iconos.mjs a partir de brand/acalud-marca.svg. -->\n${componer({ fondo: VIOLETA, radio: 22, escala: 0.72 })}\n`,
  );
  // iOS recorta las esquinas solo: el fondo va a sangre.
  await png(componer({ fondo: VIOLETA, escala: 0.66 }), 180, join(raiz, 'app', 'apple-icon.png'));
}

const accion = { web };
const pedidos = process.argv.slice(2);
for (const nombre of pedidos.length ? pedidos : Object.keys(accion)) {
  if (!accion[nombre]) throw new Error(`Destino desconocido: ${nombre}`);
  await accion[nombre]();
  console.log(`iconos: ${nombre} listo`);
}
