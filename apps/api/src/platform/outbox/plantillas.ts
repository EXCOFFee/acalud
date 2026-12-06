export interface Plantilla {
  asunto: string;
  html: string;
}

function base(contenido: string): string {
  // Estilos inline: los clientes de email ignoran <style>.
  return `<!doctype html><html lang="es"><body style="margin:0;background:#f6f3f2;padding:24px;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1c1b1b;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
    <table role="presentation" width="480" cellpadding="0" cellspacing="0" style="background:#ffffff;border:1px solid #d2c1d5;border-radius:16px;overflow:hidden;">
      <tr><td style="background:#670092;padding:18px 28px;color:#ffffff;font-weight:700;font-size:18px;">Acalud</td></tr>
      <tr><td style="padding:28px;line-height:1.55;">${contenido}</td></tr>
    </table>
    <p style="color:#4f4253;font-size:12px;margin:16px 0 0;">Acalud · juegos educativos</p>
  </td></tr></table></body></html>`;
}

function boton(href: string, texto: string): string {
  return `<a href="${href}" style="display:inline-block;background:#8a00c2;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:9px;">${texto}</a>`;
}

const WEB = process.env.WEB_BASE_URL ?? 'http://localhost:3001';

/** Asunto en una sola línea: un salto de línea en un encabezado permitiría inyectar otros. */
function enLinea(texto: string): string {
  return texto.replace(/[\r\n]+/g, ' ').trim();
}

/**
 * Escapa texto que vino de un usuario (ej. nombre de una escuela) antes de meterlo en el HTML del
 * correo: sin esto, alguien podría registrar una institución con HTML/enlaces en el nombre y
 * colarlos en correos que manda Acalud.
 */
export function escaparHtml(texto: string): string {
  return texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Renderiza el email según su tipo + payload; null si el tipo no tiene plantilla. */
export function renderizar(tipo: string, payload: Record<string, unknown>): Plantilla | null {
  switch (tipo) {
    case 'verificacion_email': {
      const token = String(payload['token'] ?? '');
      const link = `${WEB}/verificar?token=${encodeURIComponent(token)}`;
      return {
        asunto: 'Verificá tu cuenta en Acalud',
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">Bienvenido/a a Acalud</h1>
           <p style="margin:0 0 20px;">Confirmá tu correo para verificar tu cuenta. El enlace vale 24 horas.</p>
           <p style="margin:0 0 20px;">${boton(link, 'Verificar mi cuenta')}</p>
           <p style="color:#4f4253;font-size:13px;margin:0;">Si el botón no anda, pegá este enlace en el navegador:<br>${link}</p>`,
        ),
      };
    }
    case 'recuperacion_password': {
      const token = String(payload['token'] ?? '');
      const link = `${WEB}/restablecer?token=${encodeURIComponent(token)}`;
      return {
        asunto: 'Restablecé tu contraseña de Acalud',
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">Restablecer contraseña</h1>
           <p style="margin:0 0 20px;">Pediste recuperar el acceso a tu cuenta. El enlace vence en 60 minutos y se usa una sola vez.</p>
           <p style="margin:0 0 20px;">${boton(link, 'Elegir una contraseña nueva')}</p>
           <p style="color:#4f4253;font-size:13px;margin:0;">Si no fuiste vos, ignorá este mail: tu contraseña sigue igual.<br>Enlace directo:<br>${link}</p>`,
        ),
      };
    }
    case 'recuperacion_confirmada':
      return {
        asunto: 'Tu contraseña de Acalud fue cambiada',
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">Contraseña actualizada</h1>
           <p style="margin:0 0 20px;">Tu contraseña se cambió correctamente y se cerraron todas las sesiones abiertas.</p>
           <p style="margin:0;">${boton(`${WEB}/login`, 'Ingresar')}</p>
           <p style="color:#4f4253;font-size:13px;margin:16px 0 0;">Si no fuiste vos, recuperá el acceso de inmediato y avisanos.</p>`,
        ),
      };
    case 'confirmacion_compra': {
      const numero = String(payload['numero'] ?? '');
      const total = Number(payload['total'] ?? 0).toLocaleString('es-AR', {
        style: 'currency',
        currency: 'ARS',
        maximumFractionDigits: 0,
      });
      return {
        asunto: `Tu compra en Acalud (${numero})`,
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">¡Gracias por tu compra! 🎲</h1>
           <p style="margin:0 0 8px;">Confirmamos el pago de tu pedido <strong>${numero}</strong>.</p>
           <p style="margin:0 0 20px;">Total: <strong>${total}</strong>. Te avisamos cuando lo despachemos.</p>
           <p style="margin:0;">${boton(`${WEB}/cuenta`, 'Ver mis pedidos')}</p>`,
        ),
      };
    }
    // CU-12 A2: pedido por transferencia registrado, con los datos para pagar (V50).
    case 'pedido_transferencia': {
      const numero = escaparHtml(String(payload['numero'] ?? ''));
      const total = Number(payload['total'] ?? 0).toLocaleString('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 2 });
      const dato = (etiqueta: string, clave: string): string =>
        payload[clave] ? `<li style="margin:0 0 4px;">${etiqueta}: <strong>${escaparHtml(String(payload[clave]))}</strong></li>` : '';
      return {
        asunto: enLinea(`Registramos tu pedido ${String(payload['numero'] ?? '')}: datos para la transferencia`),
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">¡Pedido ${numero} registrado!</h1>
           <p style="margin:0 0 12px;">Transferí <strong>${total}</strong> a esta cuenta de Acalud:</p>
           <ul style="margin:0 0 12px;padding-left:20px;">${dato('CBU', 'cbu')}${dato('Alias', 'alias')}${dato('CUIT', 'cuit')}${dato('Titular', 'titular')}</ul>
           <p style="margin:0 0 12px;">Reservamos los juegos durante ${escaparHtml(String(payload['vigencia_horas'] ?? 48))} horas hábiles. Si todavía no adjuntaste el comprobante, podés hacerlo desde tus pedidos.</p>
           <p style="margin:0 0 20px;">Verificaremos tu transferencia y te avisaremos en cuanto confirmemos el pago.</p>
           <p style="margin:0;">${boton(`${WEB}/cuenta/pedidos`, 'Ver mis pedidos')}</p>`,
        ),
      };
    }
    // CU-12 A2: aviso al Backoffice para validar la transferencia en CU-32.
    case 'transferencia_a_verificar': {
      const numero = escaparHtml(String(payload['numero'] ?? ''));
      const total = Number(payload['total'] ?? 0).toLocaleString('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 2 });
      return {
        asunto: enLinea(`Transferencia a verificar · Pedido ${String(payload['numero'] ?? '')}`),
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">Nueva compra por transferencia</h1>
           <p style="margin:0 0 20px;">El pedido <strong>${numero}</strong> por <strong>${total}</strong> espera la verificación del pago.</p>
           <p style="margin:0;">${boton(`${WEB}/admin/ordenes`, 'Ir a Órdenes')}</p>`,
        ),
      };
    }
    // CU-13 A3: el comprador cargó (o reemplazó) el comprobante de su transferencia.
    case 'comprobante_pedido_cargado': {
      const numero = escaparHtml(String(payload['numero'] ?? ''));
      return {
        asunto: enLinea(`Comprobante recibido · Pedido ${String(payload['numero'] ?? '')}`),
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">Comprobante de transferencia cargado</h1>
           <p style="margin:0 0 20px;">El comprador adjuntó el comprobante del pedido <strong>${numero}</strong>. Verificá la acreditación.</p>
           <p style="margin:0;">${boton(`${WEB}/admin/ordenes`, 'Ir a Órdenes')}</p>`,
        ),
      };
    }
    case 'cuenta-existente':
      return {
        asunto: 'Ya tenés una cuenta en Acalud',
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">Ya existe una cuenta con este email</h1>
           <p style="margin:0 0 20px;">Alguien intentó registrarse con tu email. Si fuiste vos, ingresá con tu contraseña.</p>
           <p style="margin:0;">${boton(`${WEB}/login`, 'Ingresar')}</p>`,
        ),
      };
    case 'licencia-asignada': {
      // CU-26 RN-008: el docente recibe los detalles de la asignación.
      const nombre = String(payload['nombre'] ?? '');
      const producto = String(payload['producto'] ?? '');
      const cantidad = Number(payload['cantidad'] ?? 0);
      return {
        asunto: `Te asignaron licencias de ${producto}`,
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">Tenés nuevas licencias 🎲</h1>
           <p style="margin:0 0 8px;">Hola ${nombre}, tu institución te asignó
             <strong>${cantidad}</strong> licencia(s) de <strong>${producto}</strong>.</p>
           <p style="margin:0 0 20px;">Ya podés usarlas y cargar tus sesiones de uso.</p>
           <p style="margin:0;">${boton(`${WEB}/cuenta`, 'Ver mis licencias')}</p>`,
        ),
      };
    }
    case 'licencia-revocada': {
      // CU-27 RN-005 / p19: el docente recibe los detalles de la revocación y las razones.
      const nombre = String(payload['nombre'] ?? '');
      const producto = String(payload['producto'] ?? '');
      const cantidad = Number(payload['cantidad'] ?? 0);
      const razon = String(payload['razon'] ?? '');
      const motivo = razon !== '' ? `<p style="margin:0 0 8px;">Motivo: ${razon}</p>` : '';
      return {
        asunto: `Se revocaron licencias de ${producto}`,
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">Revocación de licencias</h1>
           <p style="margin:0 0 8px;">Hola ${nombre}, tu institución revocó
             <strong>${cantidad}</strong> licencia(s) de <strong>${producto}</strong> que tenías asignadas.</p>
           ${motivo}
           <p style="margin:0 0 20px;">Si tenés dudas, contactá a tu encargado institucional.</p>`,
        ),
      };
    }
    case 'propuesta-recibida': {
      // CU-15 RN-005: el equipo editorial recibe una notificación de cada propuesta nueva.
      const docente = String(payload['docente'] ?? '');
      const titulo = String(payload['titulo'] ?? '');
      return {
        asunto: `Nueva propuesta de juego: ${titulo}`,
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">Nueva propuesta de co-creación 💡</h1>
           <p style="margin:0 0 8px;">${docente} envió una propuesta: <strong>${titulo}</strong>.</p>
           <p style="margin:0;">${boton(`${WEB}/admin/propuestas`, 'Revisar propuesta')}</p>`,
        ),
      };
    }
    case 'propuesta-revisada': {
      // CU-21 RN-005: el docente autor recibe el nuevo estado y el feedback del admin.
      const nombre = String(payload['nombre'] ?? '');
      const titulo = String(payload['titulo'] ?? '');
      const estado = String(payload['estado'] ?? '');
      const feedback = String(payload['feedback'] ?? '');
      const bloqueFeedback =
        feedback !== '' ? `<p style="margin:0 0 8px;">Comentario del equipo: "${feedback}"</p>` : '';
      return {
        asunto: `Tu propuesta "${titulo}" fue revisada`,
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">Novedades sobre tu propuesta 📋</h1>
           <p style="margin:0 0 8px;">Hola ${nombre}, tu propuesta <strong>${titulo}</strong> pasó a estado <strong>${estado}</strong>.</p>
           ${bloqueFeedback}
           <p style="margin:0;">${boton(`${WEB}/cuenta/propuestas`, 'Ver mis propuestas')}</p>`,
        ),
      };
    }
    case 'cambio_email_verificacion': {
      // CU-34 RN-001/RNF-001: el testigo se transmite exclusivamente al correo nuevo.
      const token = String(payload['token'] ?? '');
      const link = `${WEB}/confirmar-correo?token=${encodeURIComponent(token)}`;
      return {
        asunto: 'Confirmá tu nuevo correo en Acalud',
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">Confirmá tu nuevo correo</h1>
           <p style="margin:0 0 20px;">Pediste cambiar el correo de tu cuenta de Acalud a esta dirección. El enlace vence en 24 horas y se usa una sola vez.</p>
           <p style="margin:0 0 20px;">${boton(link, 'Confirmar mi nuevo correo')}</p>
           <p style="color:#4f4253;font-size:13px;margin:0;">Si no fuiste vos, ignorá este mail: tu correo actual sigue igual.<br>Enlace directo:<br>${link}</p>`,
        ),
      };
    }
    case 'cambio_email_aviso_actual': {
      // CU-06 RN-06.4/paso 7: aviso de seguridad al correo VIGENTE; el cambio todavía no se hizo.
      const emailNuevo = String(payload['email_nuevo'] ?? '');
      return {
        asunto: 'Pediste cambiar el correo de tu cuenta de Acalud',
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">Se pidió cambiar tu correo</h1>
           <p style="margin:0 0 20px;">Alguien con tu sesión abierta pidió cambiar el correo de tu cuenta a <strong>${emailNuevo}</strong>. Tu correo actual sigue vigente hasta que se confirme el enlace enviado a esa dirección.</p>
           <p style="margin:0 0 20px;">Si no fuiste vos, cambiá tu contraseña ahora: ${boton(`${WEB}/recuperar`, 'Cambiar mi contraseña')}</p>`,
        ),
      };
    }
    case 'cambio_email_confirmado_anterior': {
      // CU-34 RN-009/paso 21: aviso a título informativo al correo viejo.
      const emailNuevo = String(payload['email_nuevo'] ?? '');
      return {
        asunto: 'Tu correo de Acalud fue cambiado',
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">Tu correo fue cambiado</h1>
           <p style="margin:0 0 20px;">La cuenta de Acalud asociada a este correo ahora usa <strong>${emailNuevo}</strong> para iniciar sesión.</p>
           <p style="margin:0;">Si no realizaste esta acción, contactá a soporte inmediatamente.</p>`,
        ),
      };
    }
    case 'cambio_email_confirmado_nuevo':
      // CU-34 RN-010/paso 22: confirmación de éxito al correo nuevo.
      return {
        asunto: '¡Tu correo de Acalud fue confirmado!',
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">Correo actualizado ✅</h1>
           <p style="margin:0 0 20px;">A partir de ahora, usá este correo para iniciar sesión en Acalud.</p>
           <p style="margin:0;">${boton(`${WEB}/login`, 'Ingresar')}</p>`,
        ),
      };
    case 'aviso-bloqueo':
      return {
        asunto: 'Alerta de seguridad en tu cuenta de Acalud',
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">Actividad inusual en tu cuenta</h1>
           <p style="margin:0;">Detectamos varios intentos fallidos de inicio de sesión. Por seguridad, tu cuenta se bloqueó temporalmente (15 minutos). Si no fuiste vos, cambiá tu contraseña al recuperar el acceso.</p>`,
        ),
      };
    // CU-21 paso 10: invitación a una cuenta existente → acepta/rechaza tras iniciar sesión (A3).
    case 'invitacion_plantel': {
      const escuela = escaparHtml(String(payload['institucion'] ?? ''));
      const rol = payload['rol'] === 'encargado' ? 'encargado/a' : 'docente';
      const link = `${WEB}/invitaciones`;
      return {
        asunto: `Te invitaron a la ludoteca de ${enLinea(String(payload['institucion'] ?? ''))}`.slice(0, 180),
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">Te invitaron a una ludoteca escolar</h1>
           <p style="margin:0 0 20px;"><strong>${escuela}</strong> te invitó a sumarte a su ludoteca como <strong>${rol}</strong>.</p>
           <p style="margin:0 0 20px;">${boton(link, 'Aceptar o rechazar la invitación')}</p>
           <p style="color:#4f4253;font-size:13px;margin:0;">Vas a tener que iniciar sesión. Sumarte no afecta las otras escuelas donde ya participás.</p>`,
        ),
      };
    }
    // CU-21 A2 + decisión V8: el correo no tiene cuenta → se lo invita a registrarse (CU-01).
    case 'invitacion_plantel_sin_cuenta': {
      const escuela = escaparHtml(String(payload['institucion'] ?? ''));
      const email = String(payload['email'] ?? '');
      const link = `${WEB}/registro?email=${encodeURIComponent(email)}`;
      return {
        asunto: `Te invitaron a la ludoteca de ${enLinea(String(payload['institucion'] ?? ''))}`.slice(0, 180),
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">Te invitaron a una ludoteca escolar</h1>
           <p style="margin:0 0 20px;"><strong>${escuela}</strong> te invitó a sumarte a su ludoteca en Acalud. Primero creá tu cuenta con este mismo correo.</p>
           <p style="margin:0 0 20px;">${boton(link, 'Crear mi cuenta')}</p>
           <p style="color:#4f4253;font-size:13px;margin:0;">Cuando verifiques tu correo, vas a ver la invitación en Acalud para aceptarla.</p>`,
        ),
      };
    }
    // CU-17 paso 10: acuse de recibo de la solicitud de cotización.
    case 'cotizacion_solicitada': {
      const numero = escaparHtml(String(payload['numero'] ?? ''));
      const escuela = escaparHtml(String(payload['institucion'] ?? ''));
      return {
        asunto: `Recibimos tu solicitud de cotización #${enLinea(String(payload['numero'] ?? ''))}`,
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">Solicitud de cotización #${numero}</h1>
           <p style="margin:0 0 20px;">Recibimos la solicitud de ludoteca de <strong>${escuela}</strong>. El equipo de Acalud preparará tu presupuesto formal personalizado en PDF.</p>
           <p style="margin:0;">${boton(`${WEB}/institucion`, 'Ir a mi institución')}</p>`,
        ),
      };
    }
    // CU-33 paso 12 (y A3): presupuesto formal emitido o actualizado. El enlace lleva al panel de
    // la institución hasta que exista la pantalla de aprobación (CU-18).
    case 'presupuesto_emitido': {
      const numero = escaparHtml(String(payload['numero'] ?? ''));
      const escuela = escaparHtml(String(payload['institucion'] ?? ''));
      const vigencia = escaparHtml(String(payload['vigencia'] ?? ''));
      const revision = payload['revision'] === true;
      const importe = Number(payload['importe']);
      const monto = Number.isFinite(importe)
        ? escaparHtml(new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' }).format(importe))
        : '';
      const periodo = payload['ciclo'] === 'monthly' ? 'por mes' : 'por año';
      return {
        asunto: `${revision ? 'Presupuesto actualizado' : 'Tu presupuesto formal'} #${enLinea(String(payload['numero'] ?? ''))} de Acalud`,
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">Presupuesto Formal #${numero}${revision ? ' (actualizado)' : ''}</h1>
           <p style="margin:0 0 12px;">${revision ? 'Actualizamos' : 'Preparamos'} el presupuesto de la ludoteca de <strong>${escuela}</strong>.</p>
           <p style="margin:0 0 20px;">Importe acordado: <strong>${monto} ${periodo}</strong>. Vigente hasta el <strong>${vigencia}</strong>.</p>
           <p style="margin:0 0 20px;">Ingresá para descargar el PDF, presentarlo ante la Dirección o la Cooperadora y aprobarlo.</p>
           <p style="margin:0;">${boton(`${WEB}/institucion`, 'Ver el presupuesto')}</p>`,
        ),
      };
    }
    // CU-33 A4: el Backoffice desestima la solicitud (con motivo).
    case 'cotizacion_rechazada': {
      const numero = escaparHtml(String(payload['numero'] ?? ''));
      const escuela = escaparHtml(String(payload['institucion'] ?? ''));
      const motivo = escaparHtml(String(payload['motivo'] ?? ''));
      return {
        asunto: `Sobre tu solicitud de cotización #${enLinea(String(payload['numero'] ?? ''))}`,
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">Solicitud de cotización #${numero}</h1>
           <p style="margin:0 0 12px;">Gracias por el interés de <strong>${escuela}</strong> en la ludoteca de Acalud. Revisamos la solicitud y por ahora no podemos avanzar con ella.</p>
           <p style="margin:0 0 20px;"><strong>Motivo:</strong> ${motivo}</p>
           <p style="margin:0;">${boton(`${WEB}/institucion`, 'Ir a mi institución')}</p>`,
        ),
      };
    }
    // CU-18 paso 10: confirmación al Encargado de la aprobación y el pago registrado.
    case 'presupuesto_aprobado': {
      const numero = escaparHtml(String(payload['numero'] ?? ''));
      const escuela = escaparHtml(String(payload['institucion'] ?? ''));
      const metodo = escaparHtml(String(payload['metodo'] ?? ''));
      return {
        asunto: `Presupuesto #${enLinea(String(payload['numero'] ?? ''))} aprobado`,
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">¡Presupuesto #${numero} aprobado!</h1>
           <p style="margin:0 0 12px;">Registramos la aprobación de <strong>${escuela}</strong> y el pago por ${metodo}.</p>
           <p style="margin:0 0 20px;">Te avisaremos en cuanto Acalud valide el pago y coordine la entrega de tu ludoteca.</p>
           <p style="margin:0;">${boton(`${WEB}/institucion`, 'Ir a mi institución')}</p>`,
        ),
      };
    }
    // CU-37 paso 9: acuse del comprobante de un período de la suscripción.
    case 'pago_b2b_informado': {
      const escuela = escaparHtml(String(payload['institucion'] ?? ''));
      const periodo = escaparHtml(String(payload['periodo'] ?? ''));
      return {
        asunto: 'Recibimos tu comprobante de pago',
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">Recibimos tu comprobante</h1>
           <p style="margin:0 0 12px;">Registramos el comprobante de <strong>${escuela}</strong> para el período ${periodo}.</p>
           <p style="margin:0 0 20px;">Acalud lo va a validar y te avisaremos por correo.</p>
           <p style="margin:0;">${boton(`${WEB}/institucion/suscripcion`, 'Ver mi suscripción')}</p>`,
        ),
      };
    }
    // CU-34 paso 10: activación de la ludoteca con el remito de ejemplares asignados.
    case 'suscripcion_activada': {
      const escuela = escaparHtml(String(payload['institucion'] ?? ''));
      const proximo = escaparHtml(String(payload['proximo'] ?? ''));
      const codigos = Array.isArray(payload['codigos']) ? (payload['codigos'] as unknown[]).map((c) => escaparHtml(String(c))) : [];
      return {
        asunto: 'Tu ludoteca de Acalud está activa',
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">¡Tu ludoteca está activa!</h1>
           <p style="margin:0 0 12px;">Acalud activó la suscripción de <strong>${escuela}</strong>. Próxima facturación: <strong>${proximo}</strong>.</p>
           <p style="margin:0 0 8px;">Remito de ejemplares en comodato (${codigos.length}):</p>
           <ul style="margin:0 0 20px;padding-left:20px;font-family:monospace;">${codigos.map((c) => `<li>${c}</li>`).join('')}</ul>
           <p style="margin:0;">${boton(`${WEB}/institucion/suscripcion`, 'Ver mi suscripción')}</p>`,
        ),
      };
    }
    // CU-34 A2 / A6: comprobante rechazado con motivo.
    case 'pago_b2b_rechazado': {
      const escuela = escaparHtml(String(payload['institucion'] ?? ''));
      const motivo = escaparHtml(String(payload['motivo'] ?? ''));
      return {
        asunto: 'Revisá tu comprobante de pago',
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">No pudimos validar tu comprobante</h1>
           <p style="margin:0 0 12px;">Revisamos el comprobante de <strong>${escuela}</strong> y no pudimos validarlo.</p>
           <p style="margin:0 0 20px;"><strong>Motivo:</strong> ${motivo}</p>
           <p style="margin:0;">${boton(`${WEB}/institucion/suscripcion`, 'Subir un nuevo comprobante')}</p>`,
        ),
      };
    }
    // CU-34 A6: renovación acreditada.
    case 'pago_b2b_aprobado': {
      const escuela = escaparHtml(String(payload['institucion'] ?? ''));
      const proximo = escaparHtml(String(payload['proximo'] ?? ''));
      return {
        asunto: 'Pago de la suscripción acreditado',
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">Pago acreditado</h1>
           <p style="margin:0 0 12px;">Validamos el pago de la ludoteca de <strong>${escuela}</strong>.${payload['reactivada'] === true ? ' La suscripción vuelve a estar al día.' : ''}</p>
           <p style="margin:0 0 20px;">Próximo vencimiento: <strong>${proximo}</strong>.</p>
           <p style="margin:0;">${boton(`${WEB}/institucion/suscripcion`, 'Ver mi suscripción')}</p>`,
        ),
      };
    }
    // CU-34 A6: paso a mora.
    case 'suscripcion_en_mora': {
      const escuela = escaparHtml(String(payload['institucion'] ?? ''));
      return {
        asunto: 'Tu suscripción tiene un pago pendiente',
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">Suscripción con pago pendiente</h1>
           <p style="margin:0 0 12px;">No registramos el pago del último período de la ludoteca de <strong>${escuela}</strong>.</p>
           <p style="margin:0 0 20px;">Los préstamos quedan suspendidos hasta regularizar el pago; las devoluciones siguen habilitadas.</p>
           <p style="margin:0;">${boton(`${WEB}/institucion/suscripcion`, 'Informar el pago')}</p>`,
        ),
      };
    }
    // CU-34 A3 / A4: novedades de un ticket de servicio (agenda o resolución).
    // CU-19 paso 11: acuse de recibo de la solicitud de servicio, con su número.
    case 'ticket_solicitado': {
      const escuela = escaparHtml(String(payload['institucion'] ?? ''));
      const numero = escaparHtml(String(payload['numero'] ?? ''));
      const detalle = escaparHtml(String(payload['detalle'] ?? ''));
      return {
        asunto: enLinea(`Recibimos tu solicitud #${String(payload['numero'] ?? '')}`),
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">Solicitud #${numero} registrada</h1>
           <p style="margin:0 0 12px;">Registramos el pedido de <strong>${escuela}</strong>: ${detalle}.</p>
           <p style="margin:0 0 20px;">El equipo de Acalud coordinará la atención a la brevedad.</p>
           <p style="margin:0;">${boton(`${WEB}/institucion/ludoteca/servicios`, 'Ver mis solicitudes')}</p>`,
        ),
      };
    }
    // CU-35 paso 9: aviso al autor de una reseña ocultada, con el motivo.
    // CU-15 A3 + V6: el autor editó una reseña con Aval Institucional; el aval se retiró y el Backoffice puede volver a otorgarlo (CU-35).
    case 'resena_aval_a_revisar': {
      const numero = escaparHtml(String(payload['numero'] ?? ''));
      const juego = escaparHtml(String(payload['juego'] ?? ''));
      return {
        asunto: enLinea(`Reseña #${String(payload['numero'] ?? '')} editada: el Aval Institucional se retiró`),
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">Una reseña con Aval fue editada</h1>
           <p style="margin:0 0 12px;">El autor editó la reseña <strong>#${numero}</strong> sobre <strong>${juego}</strong>. Por la regla de edición, el Aval Institucional se retiró.</p>
           <p style="margin:0 0 20px;">Revisala y, si corresponde, volvé a otorgarlo.</p>
           <p style="margin:0;">${boton(`${WEB}/admin/resenas`, 'Ir a Reseñas')}</p>`,
        ),
      };
    }
    case 'resena_ocultada': {
      const numero = escaparHtml(String(payload['numero'] ?? ''));
      const juego = escaparHtml(String(payload['juego'] ?? ''));
      const motivo = escaparHtml(String(payload['motivo'] ?? ''));
      return {
        asunto: enLinea(`Tu reseña sobre ${String(payload['juego'] ?? 'un juego')} fue ocultada`),
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">Ocultamos tu reseña #${numero}</h1>
           <p style="margin:0 0 12px;">Tu reseña pedagógica sobre <strong>${juego}</strong> dejó de mostrarse en el catálogo público porque no cumple las pautas de la comunidad.</p>
           <p style="margin:0 0 12px;">Motivo: ${motivo}</p>
           <p style="margin:0;">Si tenés dudas, respondé este correo y lo revisamos.</p>`,
        ),
      };
    }
    // CU-32: cada cambio de la orden B2C (pago, preparación, despacho con tracking, entrega,
    // cancelación, corrección del tracking), con acceso al historial y seguimiento (CU-13/CU-14).
    case 'orden_actualizada': {
      const numero = escaparHtml(String(payload['numero'] ?? ''));
      const titulo = escaparHtml(String(payload['titulo'] ?? 'Novedades de tu pedido'));
      const mensaje = escaparHtml(String(payload['mensaje'] ?? ''));
      const tracking = payload['tracking'] ? escaparHtml(String(payload['tracking'])) : null;
      // CU-14: el correo de despacho lleva directo a la pantalla de seguimiento del pedido.
      const pedidoId = /^[0-9a-f-]{36}$/i.test(String(payload['pedido_id'] ?? '')) ? String(payload['pedido_id']) : null;
      const destino = tracking && pedidoId ? `${WEB}/cuenta/pedidos/seguimiento?id=${pedidoId}` : `${WEB}/cuenta/pedidos`;
      return {
        asunto: enLinea(`${String(payload['titulo'] ?? 'Novedades de tu pedido')} · Pedido ${String(payload['numero'] ?? '')}`),
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">${titulo}</h1>
           <p style="margin:0 0 12px;">Pedido <strong>${numero}</strong>.</p>
           <p style="margin:0 0 ${tracking ? '12' : '20'}px;">${mensaje}</p>
           ${tracking ? `<p style="margin:0 0 20px;">Código de seguimiento: <strong style="font-family:monospace;">${tracking}</strong></p>` : ''}
           <p style="margin:0;">${boton(destino, tracking ? 'Seguir mi envío' : 'Ver mis pedidos')}</p>`,
        ),
      };
    }
    // CU-20 paso 10: constancia de la baja al Encargado, con el inventario a restituir.
    case 'baja_solicitada': {
      const escuela = escaparHtml(String(payload['institucion'] ?? ''));
      const numero = escaparHtml(String(payload['numero'] ?? ''));
      const fecha = String(payload['fecha'] ?? '');
      const fechaAr = /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? `${fecha.slice(8, 10)}/${fecha.slice(5, 7)}/${fecha.slice(0, 4)}` : '';
      const lista = Array.isArray(payload['ejemplares']) ? (payload['ejemplares'] as unknown[]).map((e) => `<li>${escaparHtml(String(e))}</li>`).join('') : '';
      return {
        asunto: enLinea(`Solicitud de cancelación registrada (Ticket #${String(payload['numero'] ?? '')})`),
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">Solicitud de cancelación #${numero}</h1>
           <p style="margin:0 0 12px;">Registramos la baja del servicio de ludoteca de <strong>${escuela}</strong>. Desde ahora no se pueden registrar nuevos préstamos.</p>
           ${fechaAr ? `<p style="margin:0 0 12px;">Fecha sugerida para el retiro: <strong>${escaparHtml(fechaAr)}</strong>.</p>` : ''}
           ${lista ? `<p style="margin:0 0 8px;">Ejemplares a restituir:</p><ul style="margin:0 0 16px;padding-left:20px;">${lista}</ul>` : '<p style="margin:0 0 16px;">La escuela no tiene ejemplares asignados para restituir.</p>'}
           <p style="margin:0 0 20px;">Acalud se pondrá en contacto para confirmar el retiro y emitir el acta de cierre.</p>
           <p style="margin:0;">${boton(`${WEB}/institucion/suscripcion/cancelacion`, 'Ver el estado de la baja')}</p>`,
        ),
      };
    }
    case 'ticket_actualizado': {
      const escuela = escaparHtml(String(payload['institucion'] ?? ''));
      const titulo = escaparHtml(String(payload['titulo'] ?? 'Novedades de tu solicitud'));
      const mensaje = escaparHtml(String(payload['mensaje'] ?? ''));
      return {
        asunto: enLinea(String(payload['titulo'] ?? 'Novedades de tu solicitud')),
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">${titulo}</h1>
           <p style="margin:0 0 12px;">Ludoteca de <strong>${escuela}</strong>.</p>
           <p style="margin:0 0 20px;">${mensaje}</p>
           <p style="margin:0;">${boton(`${WEB}/institucion/ludoteca/servicios`, 'Ver mis solicitudes')}</p>`,
        ),
      };
    }
    // CU-34 A5: Acta de Recupero al cerrar la suscripción.
    case 'acta_recupero': {
      const escuela = escaparHtml(String(payload['institucion'] ?? ''));
      const condiciones: Record<string, string> = { intact: 'Intacto', incomplete: 'Incompleto', damaged: 'Dañado', missing: 'Faltante' };
      const pesos = (n: number) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' }).format(n);
      const items = Array.isArray(payload['items']) ? (payload['items'] as Record<string, unknown>[]) : [];
      const filas = items
        .map(
          (i) =>
            `<tr><td style="padding:4px 8px;font-family:monospace;">${escaparHtml(String(i['codigo'] ?? ''))}</td>` +
            `<td style="padding:4px 8px;">${escaparHtml(String(i['titulo'] ?? ''))}</td>` +
            `<td style="padding:4px 8px;">${escaparHtml(condiciones[String(i['condicion'])] ?? String(i['condicion'] ?? ''))}</td>` +
            `<td style="padding:4px 8px;text-align:right;">${escaparHtml(pesos(Number(i['cargo'] ?? 0)))}</td></tr>`,
        )
        .join('');
      const total = Number(payload['cargo_total'] ?? 0);
      return {
        asunto: 'Acta de Recupero y cierre de la suscripción',
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">Acta de Recupero</h1>
           <p style="margin:0 0 12px;">Se cerró la suscripción de la ludoteca de <strong>${escuela}</strong> con la conciliación de todos los ejemplares en comodato.</p>
           <table style="border-collapse:collapse;margin:0 0 12px;font-size:14px;">
             <thead><tr><th style="text-align:left;padding:4px 8px;">Código</th><th style="text-align:left;padding:4px 8px;">Juego</th><th style="text-align:left;padding:4px 8px;">Estado</th><th style="text-align:right;padding:4px 8px;">Cargo</th></tr></thead>
             <tbody>${filas}</tbody>
           </table>
           <p style="margin:0 0 20px;">Total de cargos por reposición: <strong>${escaparHtml(pesos(total))}</strong>.</p>`,
        ),
      };
    }
    // CU-23 paso 8: el docente retiró un juego de la ludoteca (habilita CU-26).
    case 'prestamo_registrado': {
      const escuela = escaparHtml(String(payload['institucion'] ?? ''));
      const titulo = escaparHtml(String(payload['titulo'] ?? ''));
      const codigo = escaparHtml(String(payload['codigo'] ?? ''));
      const curso = escaparHtml(String(payload['curso'] ?? ''));
      return {
        asunto: `Retiraste ${enLinea(String(payload['titulo'] ?? 'un juego'))} de la ludoteca`,
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">Préstamo registrado</h1>
           <p style="margin:0 0 12px;">Retiraste <strong>${titulo}</strong> (${codigo}) de la ludoteca de ${escuela} para <strong>${curso}</strong>.</p>
           <p style="margin:0 0 20px;">Después de usarlo en clase, cargá la sesión áulica para el Proyecto Institucional.</p>
           <p style="margin:0;">${boton(`${WEB}/institucion/ludoteca`, 'Ir a la ludoteca')}</p>`,
        ),
      };
    }
    // CU-24 paso 10: recordatorio para cargar la sesión del PI de un préstamo devuelto.
    case 'recordatorio_sesion': {
      const escuela = escaparHtml(String(payload['institucion'] ?? ''));
      const titulo = escaparHtml(String(payload['titulo'] ?? ''));
      const codigo = escaparHtml(String(payload['codigo'] ?? ''));
      return {
        asunto: `Cargá la sesión de ${enLinea(String(payload['titulo'] ?? 'tu clase'))}`,
        html: base(
          `<h1 style="font-size:22px;margin:0 0 12px;">¿Cómo fue la clase?</h1>
           <p style="margin:0 0 12px;">Devolviste <strong>${titulo}</strong> (${codigo}) a la ludoteca de ${escuela}.</p>
           <p style="margin:0 0 20px;">Cargá la sesión áulica para el Proyecto Institucional: te lleva un par de minutos.</p>
           <p style="margin:0;">${boton(
             `${WEB}/institucion/ludoteca/sesiones/nueva?institucion=${encodeURIComponent(String(payload['institucion_id'] ?? ''))}&amp;prestamo=${encodeURIComponent(String(payload['prestamo'] ?? ''))}`,
             'Cargar la sesión',
           )}</p>`,
        ),
      };
    }
    default:
      return null;
  }
}
