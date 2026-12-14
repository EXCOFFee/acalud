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

/** Densidades de Android: factor sobre 1 dp. */
const DENSIDADES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };

/** Splash: fondo violeta a sangre y el logo blanco centrado, al 30 % del lado corto. */
const splash = (ancho, alto) => {
  const lado = Math.min(ancho, alto) * 0.3;
  const x = (ancho - lado) / 2;
  const y = (alto - lado) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${ancho} ${alto}"><rect width="${ancho}" height="${alto}" fill="${VIOLETA}"/><path transform="translate(${x} ${y}) scale(${lado / 100})" fill="${BLANCO}" fill-rule="evenodd" d="${trazo}"/></svg>`;
};

/** Mismos tamaños que dejó Capacitor: genérico, vertical y horizontal por densidad. */
const SPLASHES = {
  drawable: [480, 320],
  'drawable-port-mdpi': [320, 480],
  'drawable-port-hdpi': [480, 800],
  'drawable-port-xhdpi': [720, 1280],
  'drawable-port-xxhdpi': [960, 1600],
  'drawable-port-xxxhdpi': [1280, 1920],
  'drawable-land-mdpi': [480, 320],
  'drawable-land-hdpi': [800, 480],
  'drawable-land-xhdpi': [1280, 720],
  'drawable-land-xxhdpi': [1600, 960],
  'drawable-land-xxxhdpi': [1920, 1280],
};

async function android() {
  const res = join(raiz, 'android', 'app', 'src', 'main', 'res');
  const circulo = componer({ escala: 0.62 }).replace('<path', `<circle cx="50" cy="50" r="50" fill="${VIOLETA}"/><path`);
  for (const [densidad, f] of Object.entries(DENSIDADES)) {
    const dir = join(res, `mipmap-${densidad}`);
    // Ícono adaptativo (Android 8+): capa delantera de 108 dp con el logo dentro de la zona
    // segura de 66 dp; el fondo violeta lo pone @color/ic_launcher_background.
    await png(componer({ escala: 0.5 }), 108 * f, join(dir, 'ic_launcher_foreground.png'));
    // Android 7 o anterior: ícono cuadrado redondeado y versión redonda, de 48 dp.
    await png(componer({ fondo: VIOLETA, radio: 18, escala: 0.7 }), 48 * f, join(dir, 'ic_launcher.png'));
    await png(circulo, 48 * f, join(dir, 'ic_launcher_round.png'));
  }
  for (const [carpeta, [ancho, alto]] of Object.entries(SPLASHES)) {
    await sharp(Buffer.from(splash(ancho, alto)))
      .resize(ancho, alto)
      .png({ compressionLevel: 9 })
      .toFile(join(res, carpeta, 'splash.png'));
  }
}

const accion = { web, android };
const pedidos = process.argv.slice(2);
for (const nombre of pedidos.length ? pedidos : Object.keys(accion)) {
  if (!accion[nombre]) throw new Error(`Destino desconocido: ${nombre}`);
  await accion[nombre]();
  console.log(`iconos: ${nombre} listo`);
}
