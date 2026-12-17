import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';
import { cuerpoInstitucion } from './helpers/institucion';

// CU-16 (v2) · Registrar Institución Educativa, contra la app real + PostgreSQL real.
const PW = 'Correcta-bateria-caballo-grapa9';

let ctx: CtxApp;

beforeAll(async () => {
  ctx = await levantarApp();
});

afterAll(async () => {
  await ctx?.detener();
});

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

async function docente(): Promise<{ token: string; email: string; id: string }> {
  const email = `${randomUUID()}@escuela.edu.ar`;
  await ctx.request
    .post('/api/v1/auth/registro')
    .send({ email, contrasena: PW, confirmar_contrasena: PW, nombre_completo: 'Ana Gómez', acepta_terminos: true });
  await ctx.pg.query(`UPDATE users SET email_verified = true WHERE email = $1`, [email]);
  const login = await ctx.request.post('/api/v1/auth/sesion').send({ email, contrasena: PW });
  const r = await ctx.pg.query<{ id: string }>(`SELECT id FROM users WHERE email = $1`, [email]);
  return { token: login.body.token as string, email, id: r.rows[0]!.id };
}

const DOMICILIO = {
  calle: 'San Martín',
  numero: '450',
  localidad: 'La Plata',
  provincia: 'Buenos Aires',
  codigo_postal: '1900',
};

const cuerpo = (over: Record<string, unknown> = {}): Record<string, unknown> =>
  cuerpoInstitucion({ domicilio: DOMICILIO, ...over });

const registrar = (token: string, body: Record<string, unknown>) =>
  ctx.request.post('/api/v1/instituciones').set(bearer(token)).send(body);

const soloDigitos = (cuit: unknown): string => (cuit as string).replace(/\D/g, '');

describe('CU-16 (v2) · Registrar institución educativa', () => {
  it('flujo principal: institución, niveles, encargado activo, plantilla base del PI y auditoría b2b', async () => {
    const { token, id: usuarioId } = await docente();
    const res = await registrar(
      token,
      cuerpo({
        tipo_gestion: 'estatal',
        niveles: ['Primaria', 'Secundaria'],
        telefono: '221-4567890',
        entidad_facturacion: 'Cooperadora Escuela N°1',
      }),
    );
    expect(res.status).toBe(201);
    const institucionId = res.body.institucion_id as string;

    const inst = await ctx.pg.query<{
      management_type: string;
      billing_entity_name: string;
      phone: string;
      street: string;
    }>(`SELECT management_type, billing_entity_name, phone, street FROM institutions WHERE id = $1`, [
      institucionId,
    ]);
    expect(inst.rows[0]).toEqual({
      management_type: 'estatal',
      billing_entity_name: 'Cooperadora Escuela N°1', // RN-16.3
      phone: '221-4567890',
      street: 'San Martín',
    });

    // Paso 8: niveles en institution_levels.
    const niveles = await ctx.pg.query<{ name: string }>(
      `SELECT l.name FROM institution_levels il JOIN levels l ON l.id = il.level_id
        WHERE il.institution_id = $1 ORDER BY l.name`,
      [institucionId],
    );
    expect(niveles.rows.map((f) => f.name)).toEqual(['Primaria', 'Secundaria']);

    // Paso 8: encargado activo.
    const miembro = await ctx.pg.query<{ id: string; is_admin: boolean; status: string }>(
      `SELECT id, (role = 'encargado') AS is_admin, status FROM institution_members WHERE institution_id = $1 AND user_id = $2`,
      [institucionId, usuarioId],
    );
    expect(miembro.rows[0]?.is_admin).toBe(true);
    expect(miembro.rows[0]?.status).toBe('active');

    // Decisión V9: plantilla base del PI, versión 1, activa, autor = el encargado.
    const plantilla = await ctx.pg.query<{ version_number: number; title: string; is_active: boolean; created_by_member_id: string }>(
      `SELECT version_number, title, is_active, created_by_member_id FROM pi_form_templates WHERE institution_id = $1`,
      [institucionId],
    );
    expect(plantilla.rows).toEqual([
      {
        version_number: 1,
        title: 'Seguimiento Estándar Acalud',
        is_active: true,
        created_by_member_id: miembro.rows[0]!.id,
      },
    ]);

    // Paso 8: module = 'b2b', entity_name = 'institutions', action = 'institution_registered'.
    const evento = await ctx.pg.query<{ module: string; entity_type: string; actor_user_id: string }>(
      `SELECT module, entity_type, actor_user_id FROM audit_log
        WHERE action = 'institution_registered' AND entity_id = $1`,
      [institucionId],
    );
    expect(evento.rows).toEqual([{ module: 'b2b', entity_type: 'institutions', actor_user_id: usuarioId }]);
  });

  it('RN-16.2: el mismo usuario puede registrar (y ser encargado de) una segunda institución', async () => {
    const { token, id } = await docente();
    expect((await registrar(token, cuerpo())).status).toBe(201);
    expect((await registrar(token, cuerpo({ tipo_gestion: 'privada' }))).status).toBe(201);

    const n = await ctx.pg.query<{ n: string }>(
      `SELECT count(*) AS n FROM institution_members WHERE user_id = $1 AND role = 'encargado' AND status = 'active'`,
      [id],
    );
    expect(Number(n.rows[0]!.n)).toBe(2);
  });

  it('precondición + RN-01.4: una cuenta sin verificar no registra → 403', async () => {
    const { token, email } = await docente();
    await ctx.pg.query(`UPDATE users SET email_verified = false WHERE email = $1`, [email]);
    const body = cuerpo();
    const res = await registrar(token, body);
    expect(res.status).toBe(403);
    expect(res.body.detail).toBe('Verificá tu correo electrónico para registrar una institución educativa.');
    const n = await ctx.pg.query<{ n: string }>(`SELECT count(*) AS n FROM institutions WHERE tax_id = $1`, [
      soloDigitos(body.identificador_tributario),
    ]);
    expect(Number(n.rows[0]!.n)).toBe(0);
  });

  it('A5: CUIT duplicado → 409 con el mensaje del CU, aunque venga escrito sin guiones', async () => {
    const body = cuerpo();
    expect((await registrar((await docente()).token, body)).status).toBe(201);

    const otro = await registrar(
      (await docente()).token,
      cuerpo({ identificador_tributario: soloDigitos(body.identificador_tributario) }),
    );
    expect(otro.status).toBe(409);
    expect(otro.body.detail).toBe(
      'Ya existe una institución registrada con ese CUIT. Si necesitás solicitar acceso como encargado, contactá al soporte de Acalud.',
    );
  });

  it('A6: correo institucional duplicado → 409 con el mensaje del CU', async () => {
    const email = `${randomUUID()}@institucion.edu.ar`;
    expect((await registrar((await docente()).token, cuerpo({ email_institucional: email }))).status).toBe(201);
    const otro = await registrar((await docente()).token, cuerpo({ email_institucional: email.toUpperCase() }));
    expect(otro.status).toBe(409);
    expect(otro.body.detail).toBe('El correo institucional ingresado ya está asociado a otra institución.');
  });

  it('A2/A3/A4: validaciones de entrada → 422', async () => {
    const { token } = await docente();
    // A2: obligatorio vacío, sin tipo de gestión o sin niveles
    expect((await registrar(token, cuerpo({ nombre_legal: '  ' }))).status).toBe(422);
    expect((await registrar(token, cuerpo({ tipo_gestion: 'mixta' }))).status).toBe(422);
    expect((await registrar(token, cuerpo({ niveles: [] }))).status).toBe(422);
    // A3: 11 dígitos pero dígito verificador incorrecto (30-71234567-1 es el válido)
    const cuitMal = await registrar(token, cuerpo({ identificador_tributario: '30-71234567-8' }));
    expect(cuitMal.status).toBe(422);
    expect(JSON.stringify(cuitMal.body)).toContain('el último dígito no coincide');
    // V148: el error de formato tiene su propio mensaje, con un ejemplo válido.
    const cuitCorto = await registrar(token, cuerpo({ identificador_tributario: '20-123-4' }));
    expect(cuitCorto.status).toBe(422);
    expect(JSON.stringify(cuitCorto.body)).toContain('El CUIT tiene 11 dígitos');
    // A4: email inválido
    expect((await registrar(token, cuerpo({ email_institucional: 'no-es-email' }))).status).toBe(422);
  });

  it('A7 / RN-08: nivel no habilitado para B2B o inexistente → 422 con el mensaje del CU, sin escribir nada', async () => {
    const { token } = await docente();
    for (const niveles of [['Primaria', 'Superior / Adultos'], ['Universitario']]) {
      const body = cuerpo({ niveles });
      const res = await registrar(token, body);
      expect(res.status).toBe(422);
      expect(res.body.detail).toBe(
        'El módulo de Ludotecas solo admite instituciones de nivel Inicial, Primaria o Secundaria.',
      );
      const n = await ctx.pg.query<{ n: string }>(`SELECT count(*) AS n FROM institutions WHERE tax_id = $1`, [
        soloDigitos(body.identificador_tributario),
      ]);
      expect(Number(n.rows[0]!.n)).toBe(0);
    }
  });

  it('A1: sin sesión no se puede registrar → 401, y nada queda escrito', async () => {
    const body = cuerpo();
    const res = await ctx.request.post('/api/v1/instituciones').send(body);
    expect(res.status).toBe(401);
    const n = await ctx.pg.query<{ n: string }>(`SELECT count(*) AS n FROM institutions WHERE tax_id = $1`, [
      soloDigitos(body.identificador_tributario),
    ]);
    expect(Number(n.rows[0]!.n)).toBe(0);
  });

  it('atomicidad (paso 8): si falla la membresía, no quedan ni institución ni niveles', async () => {
    const { token, id } = await docente();
    // Falla forzada SOLO para este usuario, después de que la institución ya se insertó.
    await ctx.pg.query(`
      CREATE FUNCTION fallar_membresia() RETURNS trigger LANGUAGE plpgsql AS $f$
      BEGIN
        IF NEW.user_id = '${id}' THEN RAISE EXCEPTION 'falla forzada'; END IF;
        RETURN NEW;
      END $f$;
      CREATE TRIGGER trg_fallar_membresia BEFORE INSERT ON institution_members
        FOR EACH ROW EXECUTE FUNCTION fallar_membresia();`);
    try {
      const body = cuerpo();
      const res = await registrar(token, body);
      expect(res.status).toBe(500);
      const n = await ctx.pg.query<{ n: string }>(
        `SELECT (SELECT count(*) FROM institutions WHERE tax_id = $1)
              + (SELECT count(*) FROM institution_levels il JOIN institutions i ON i.id = il.institution_id
                  WHERE i.tax_id = $1) AS n`,
        [soloDigitos(body.identificador_tributario)],
      );
      expect(Number(n.rows[0]!.n)).toBe(0);
    } finally {
      await ctx.pg.query(`DROP TRIGGER trg_fallar_membresia ON institution_members; DROP FUNCTION fallar_membresia();`);
    }
  });
});

// GET /instituciones/mine: sin esto el frontend no puede recuperar `institucion_id` fuera del
// instante de POST /instituciones (que lo devuelve una sola vez, al crearla).
describe('GET /instituciones/mine', () => {
  it('devuelve la institución propia y si el usuario es el encargado', async () => {
    const { token } = await docente();
    const body = cuerpo();
    const alta = await registrar(token, body);
    const institucionId = alta.body.institucion_id as string;

    const res = await ctx.request.get('/api/v1/instituciones/mine').set(bearer(token));
    expect(res.status).toBe(200);
    expect(res.body.institucion_id).toBe(institucionId);
    expect(res.body.es_encargado).toBe(true);
  });

  // CU-24 (precarga de checkout institucional): sin esto no hay de dónde precargar la dirección
  // ni los datos de facturación (RN-007) en /institucion/checkout.
  it('devuelve el domicilio y los datos de facturación de la institución registrada', async () => {
    const { token } = await docente();
    const body = cuerpo();
    await registrar(token, body);

    const res = await ctx.request.get('/api/v1/instituciones/mine').set(bearer(token));
    expect(res.status).toBe(200);
    expect(res.body.datos_facturacion_envio.nombre_legal).toBe(body.nombre_legal);
    // `RegistrarInstitucion` normaliza el CUIT a solo dígitos antes de guardarlo.
    expect(res.body.datos_facturacion_envio.identificador_tributario).toBe(
      (body.identificador_tributario as string).replace(/\D/g, ''),
    );
    expect(res.body.datos_facturacion_envio.domicilio).toEqual(DOMICILIO);
  });

  it('un docente sin institución recibe institucion_id: null y sin datos de facturación', async () => {
    const { token } = await docente();
    const res = await ctx.request.get('/api/v1/instituciones/mine').set(bearer(token));
    expect(res.status).toBe(200);
    expect(res.body.institucion_id).toBeNull();
    expect(res.body.es_encargado).toBe(false);
    expect(res.body.datos_facturacion_envio).toBeNull();
  });

  it('un docente vinculado pero sin ser encargado recibe es_encargado=false y SIN datos de facturación', async () => {
    const encargado = await docente();
    const alta = await registrar(encargado.token, cuerpo());
    const institucionId = alta.body.institucion_id as string;

    const otro = await docente();
    await ctx.pg.query(
      `INSERT INTO institution_members (institution_id, user_id, invited_email, role, status, joined_at)
       VALUES ($1, $2, $3, 'docente', 'active', now())`,
      [institucionId, otro.id, otro.email],
    );

    const res = await ctx.request.get('/api/v1/instituciones/mine').set(bearer(otro.token));
    expect(res.status).toBe(200);
    expect(res.body.institucion_id).toBe(institucionId);
    expect(res.body.es_encargado).toBe(false);
    // Mínimo privilegio: razón social, CUIT y domicilio solo los usa el encargado (checkout B2B,
    // CU-24). Un docente común no los necesita para nada.
    expect(res.body.datos_facturacion_envio).toBeNull();
  });

  it('sin sesión responde 401', async () => {
    const res = await ctx.request.get('/api/v1/instituciones/mine');
    expect(res.status).toBe(401);
  });
});
