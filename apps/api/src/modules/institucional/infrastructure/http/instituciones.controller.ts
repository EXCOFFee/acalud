import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import {
  type InstitucionRegistrada,
  RegistrarInstitucion,
} from '../../application/registrar-institucion';
import { type MiInstitucion, VerMiInstitucion } from '../../application/ver-mi-institucion';
import { CuitDuplicado, CuentaSinVerificar, EmailInstitucionalDuplicado, NivelNoHabilitadoB2B } from '../../domain/errores';
import { type RegistrarInstitucionInput, registrarInstitucionSchema } from './esquemas';

function mapearError(error: unknown): never {
  // CU-16 A5 y A6: CUIT o correo institucional ya registrados → 409 con su propio detalle.
  if (error instanceof CuitDuplicado || error instanceof EmailInstitucionalDuplicado) {
    throw new HttpException({ title: 'Conflicto', detail: error.message }, 409);
  }
  // CU-16 precondición + CU-01 RN-01.4: permiso faltante en la propia cuenta (no recurso ajeno).
  if (error instanceof CuentaSinVerificar) {
    throw new HttpException({ title: 'Cuenta sin verificar', detail: error.message }, 403);
  }
  if (error instanceof NivelNoHabilitadoB2B) {
    throw new HttpException({ title: 'Dato inválido', detail: error.message }, 422);
  }
  throw error;
}

/** BC Institucional · CU-16 (registrar institución) y "mi institución". */
@Controller('instituciones')
export class InstitucionesController {
  constructor(
    private readonly registrar: RegistrarInstitucion,
    private readonly verMiInstitucion: VerMiInstitucion,
  ) {}

  /** Frontend: a qué institución pertenece el usuario. `institucion_id: null` si no está vinculado. */
  @Get('mine')
  @UseGuards(AuthGuard)
  async mia(@Req() req: RequestAutenticada): Promise<MiInstitucion> {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    return this.verMiInstitucion.ejecutar(req.autenticado.id);
  }

  @Post()
  @UseGuards(AuthGuard)
  @HttpCode(201)
  async crear(
    @Req() req: RequestAutenticada,
    @Body(new ZodValidationPipe(registrarInstitucionSchema)) body: RegistrarInstitucionInput,
  ): Promise<InstitucionRegistrada> {
    if (req.autenticado === undefined) throw new UnauthorizedException(); // CU-16 A1
    try {
      return await this.registrar.ejecutar({
        encargadoId: req.autenticado.id,
        cuentaVerificada: req.autenticado.estado === 'verificada',
        nombreLegal: body.nombre_legal,
        identificadorTributario: body.identificador_tributario,
        tipoGestion: body.tipo_gestion,
        niveles: body.niveles,
        emailInstitucional: body.email_institucional,
        domicilio: {
          calle: body.domicilio.calle,
          numero: body.domicilio.numero,
          localidad: body.domicilio.localidad,
          provincia: body.domicilio.provincia,
          codigoPostal: body.domicilio.codigo_postal,
        },
        telefono: body.telefono ?? null,
        entidadFacturacion: body.entidad_facturacion ?? null,
      });
    } catch (error) {
      mapearError(error);
    }
  }
}
