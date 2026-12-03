import { describe, expect, it } from 'vitest';
import { detectarTipoReal } from '../../src/platform/archivos/tipo-real';

describe('detectarTipoReal (CU-18 RNF-02)', () => {
  it('reconoce PDF, PNG y JPG por su firma', () => {
    expect(detectarTipoReal(Buffer.from('%PDF-1.7\n...'))).toEqual({ tipo: 'application/pdf', extension: 'pdf' });
    expect(detectarTipoReal(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]))).toEqual({ tipo: 'image/png', extension: 'png' });
    expect(detectarTipoReal(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]))).toEqual({ tipo: 'image/jpeg', extension: 'jpg' });
  });

  it('rechaza ejecutables, texto disfrazado y archivos vacíos', () => {
    expect(detectarTipoReal(Buffer.from('MZ\x90\x00'))).toBeNull(); // .exe de Windows
    expect(detectarTipoReal(Buffer.from('<html>comprobante.pdf</html>'))).toBeNull();
    expect(detectarTipoReal(Buffer.alloc(0))).toBeNull();
    expect(detectarTipoReal(Buffer.from('%PD'))).toBeNull(); // firma incompleta
  });
});
