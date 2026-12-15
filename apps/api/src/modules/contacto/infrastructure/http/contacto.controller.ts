import { Body, Controller, HttpCode, HttpException, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { limiteDeTasa } from '../../../../platform/http/limite-de-tasa.guard';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import { DatosContactoInvalidos, EnviarContacto } from '../../application/enviar-contacto';

export const PROBLEMA_CONTACTO_INVALIDO = 'urn:acalud:problema:contacto-invalido';
export const MENSAJE_CONTACTO_OK = 'Recibimos tu mensaje. Te respondemos al correo que dejaste.';

// Los campos se validan en el dominio para devolver un mensaje por campo; acá solo se exige un objeto
// y se acota el tamaño de cada valor antes de que llegue a la lógica.
const contactoSchema = z.object({
  nombre: z.string().max(500).optional(),
  correo: z.string().max(500).optional(),
  motivo: z.string().max(50).optional(),
  mensaje: z.string().max(5000).optional(),
  sitio_web: z.unknown().optional(),
});
type ContactoInput = z.infer<typeof contactoSchema>;

/**
 * Tope de mensajes aceptados por IP y hora (ajustable con ACALUD_LIMITE_CONTACTO_POR_HORA): contiene el
 * spam. V140: 20 y no 5, porque una escuela entera sale por la misma IP; y solo cuentan los envíos que
 * salen bien (un 422 por datos inválidos no gasta el cupo).
 */
const limiteContacto = limiteDeTasa({
  nombre: 'contacto',
  variableMax: 'ACALUD_LIMITE_CONTACTO_POR_HORA',
  maxPorDefecto: 20,
  soloExitos: true,
  ventanaMs: 60 * 60 * 1000,
  detalle: 'Enviaste varios mensajes seguidos. Probá de nuevo en un rato o escribinos por correo.',
});

/** V136 · Formulario de contacto de la portada (público, sin sesión). */
@Controller('contacto')
export class ContactoController {
  constructor(private readonly enviar: EnviarContacto) {}

  @Post()
  @UseGuards(limiteContacto)
  @HttpCode(202)
  async recibir(@Body(new ZodValidationPipe(contactoSchema)) input: ContactoInput): Promise<{ mensaje: string }> {
    try {
      await this.enviar.ejecutar(input);
      return { mensaje: MENSAJE_CONTACTO_OK };
    } catch (error) {
      if (error instanceof DatosContactoInvalidos) {
        throw new HttpException(
          { type: PROBLEMA_CONTACTO_INVALIDO, title: 'Revisá los datos', detail: error.message, errores: error.errores },
          422,
        );
      }
      throw error;
    }
  }
}
