import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  Param,
  Post,
  Put,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import {
  type AjusteFusion,
  CotizarCarrito,
  FusionarCarrito,
  OperarCarrito,
  QuitarLinea,
  VerCarrito,
} from '../../application/carrito';
import type { CarritoView } from '../../domain/carrito';
import { JuegoNoDisponible, ProductoSinStock, StockInsuficienteCarrito } from '../../domain/errores';
import {
  type AgregarInput,
  agregarSchema,
  type CantidadInput,
  cantidadSchema,
  type CotizarInput,
  cotizarSchema,
  type FusionarInput,
  fusionarSchema,
} from './esquemas';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const PROBLEMA_JUEGO_NO_DISPONIBLE = 'urn:acalud:problema:juego-no-disponible';
export const PROBLEMA_SIN_STOCK = 'urn:acalud:problema:sin-stock';
export const PROBLEMA_STOCK_INSUFICIENTE = 'urn:acalud:problema:stock-insuficiente';

function mapearError(error: unknown): never {
  if (error instanceof JuegoNoDisponible) {
    throw new HttpException({ type: PROBLEMA_JUEGO_NO_DISPONIBLE, title: 'No disponible', detail: error.message }, 404);
  }
  if (error instanceof ProductoSinStock) {
    throw new HttpException({ type: PROBLEMA_SIN_STOCK, title: 'Sin stock', detail: error.message }, 409);
  }
  if (error instanceof StockInsuficienteCarrito) {
    throw new HttpException(
      {
        type: PROBLEMA_STOCK_INSUFICIENTE,
        title: 'Stock insuficiente',
        detail: error.message,
        // A2: con esto la pantalla ofrece "ajustar al máximo disponible".
        stock: { disponible: error.disponible, en_carrito: error.enCarrito },
      },
      409,
    );
  }
  throw error;
}

async function intentar(fn: () => Promise<CarritoView>): Promise<CarritoView> {
  try {
    return await fn();
  } catch (error) {
    mapearError(error);
  }
}

/**
 * BC Compras · Carrito B2C (CU-10). Un carrito por cuenta; el institucional (`contexto`) quedó
 * oculto como Fase 2 (V45). `POST /carrito/cotizar` es la única ruta pública: cotiza el carrito
 * del visitante anónimo sin guardarlo (A1, V44).
 */
@Controller('carrito')
export class CarritoController {
  constructor(
    private readonly ver: VerCarrito,
    private readonly operar: OperarCarrito,
    private readonly quitar: QuitarLinea,
    private readonly cotizar: CotizarCarrito,
    private readonly fusionar: FusionarCarrito,
  ) {}

  @Get()
  @UseGuards(AuthGuard)
  verCarrito(@Req() req: RequestAutenticada): Promise<CarritoView> {
    return this.ver.ejecutar(this.cuentaId(req));
  }

  /** Paso 1–8: agrega sumando a lo que ya había, validando stock (A2) y disponibilidad (A3). */
  @Post('lineas')
  @HttpCode(200)
  @UseGuards(AuthGuard)
  agregar(
    @Req() req: RequestAutenticada,
    @Body(new ZodValidationPipe(agregarSchema)) body: AgregarInput,
  ): Promise<CarritoView> {
    const cuentaId = this.cuentaId(req);
    return intentar(() =>
      this.operar.ejecutar(cuentaId, { tipo: 'agregar', producto_id: body.producto_id, cantidad: body.cantidad }),
    );
  }

  /** A4: fija la cantidad (0 = quitar) y recalcula el descuento por volumen. */
  @Put('lineas/:juego_id')
  @HttpCode(200)
  @UseGuards(AuthGuard)
  fijar(
    @Req() req: RequestAutenticada,
    @Param('juego_id') juegoId: string,
    @Body(new ZodValidationPipe(cantidadSchema)) body: CantidadInput,
  ): Promise<CarritoView> {
    const cuentaId = this.cuentaId(req);
    return intentar(() => {
      if (!UUID_RE.test(juegoId)) throw new JuegoNoDisponible();
      return this.operar.ejecutar(cuentaId, { tipo: 'fijar', producto_id: juegoId, cantidad: body.cantidad });
    });
  }

  /** A4: eliminar el juego del carrito (idempotente). */
  @Delete('lineas/:juego_id')
  @HttpCode(200)
  @UseGuards(AuthGuard)
  quitarLinea(@Req() req: RequestAutenticada, @Param('juego_id') juegoId: string): Promise<CarritoView> {
    const cuentaId = this.cuentaId(req);
    return intentar(() => {
      if (!UUID_RE.test(juegoId)) throw new JuegoNoDisponible();
      return this.quitar.ejecutar(cuentaId, juegoId);
    });
  }

  /** A1: cotiza el carrito del navegador (sin sesión, sin guardar nada). */
  @Post('cotizar')
  @HttpCode(200)
  cotizarCarrito(@Body(new ZodValidationPipe(cotizarSchema)) body: CotizarInput): Promise<CarritoView> {
    return intentar(() => this.cotizar.ejecutar(body.lineas, body.operacion));
  }

  /** A1: al iniciar sesión o registrarse, suma el carrito del navegador al de la cuenta. */
  @Post('fusionar')
  @HttpCode(200)
  @UseGuards(AuthGuard)
  async fusionarCarrito(
    @Req() req: RequestAutenticada,
    @Body(new ZodValidationPipe(fusionarSchema)) body: FusionarInput,
  ): Promise<CarritoView & { ajustes: AjusteFusion[] }> {
    // CU-02 RN-02.4 / A5: una cuenta admin no absorbe el carrito anónimo del navegador.
    if (req.autenticado?.es_admin === true) {
      return { ...(await this.ver.ejecutar(this.cuentaId(req))), ajustes: [] };
    }
    return this.fusionar.ejecutar(this.cuentaId(req), body.lineas);
  }

  private cuentaId(req: RequestAutenticada): string {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    return req.autenticado.id;
  }
}
