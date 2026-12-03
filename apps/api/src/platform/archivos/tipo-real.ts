/**
 * Tipo REAL de un archivo por su firma (los primeros bytes), no por el `Content-Type` que manda el
 * navegador, que cualquiera puede falsificar (CU-18 RNF-02: "validación de tipo MIME real ...
 * evitando archivos ejecutables"). Solo reconoce los formatos que aceptamos como comprobante.
 */
export type TipoArchivo = 'application/pdf' | 'image/png' | 'image/jpeg';

const FIRMAS: { tipo: TipoArchivo; bytes: number[]; extension: string }[] = [
  { tipo: 'application/pdf', bytes: [0x25, 0x50, 0x44, 0x46, 0x2d], extension: 'pdf' }, // %PDF-
  { tipo: 'image/png', bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], extension: 'png' },
  { tipo: 'image/jpeg', bytes: [0xff, 0xd8, 0xff], extension: 'jpg' },
];

export function detectarTipoReal(contenido: Buffer): { tipo: TipoArchivo; extension: string } | null {
  const firma = FIRMAS.find((f) => contenido.length >= f.bytes.length && f.bytes.every((b, i) => contenido[i] === b));
  return firma ? { tipo: firma.tipo, extension: firma.extension } : null;
}
