import Link from 'next/link';
import { DocumentoLegal, type SeccionLegal } from '@/components/documento-legal';
import { CORREO_LEGAL } from '@/lib/legal';

export const metadata = { title: 'Términos y Condiciones — Acalud' };

const secciones: SeccionLegal[] = [
  {
    id: 'objeto',
    titulo: '1. Quiénes somos y qué ofrece Acalud',
    contenido: (
      <>
        <p>
          Acalud es una plataforma argentina de juegos de mesa educativos. Tiene dos servicios: una <strong>tienda</strong> donde cualquier persona registrada compra juegos con envío a domicilio o retiro, y un <strong>programa para escuelas</strong> en el que una institución recibe una ludoteca de juegos físicos en comodato, con una suscripción, y registra el uso de esos juegos en el aula.
        </p>
        <p>Al crear una cuenta o usar la plataforma aceptás estos Términos. Si no estás de acuerdo, no la uses.</p>
      </>
    ),
  },
  {
    id: 'cuenta',
    titulo: '2. Tu cuenta',
    contenido: (
      <ul>
        <li>Tenés que ser mayor de 18 años o actuar con autorización de tu representante legal. Las cuentas son de personas adultas (docentes, familias, encargados de escuelas); no hay cuentas de alumnos.</li>
        <li>Los datos que cargues tienen que ser verdaderos y estar actualizados. Verificamos tu correo con un enlace; hasta entonces algunas funciones quedan limitadas.</li>
        <li>Sos responsable de la confidencialidad de tu contraseña. Si sospechás un uso no autorizado, cambiala desde «Recuperar contraseña» y avisanos.</li>
        <li>Podemos desactivar una cuenta que incumpla estos Términos. La persona afectada puede pedir la revisión escribiendo a {CORREO_LEGAL}.</li>
      </ul>
    ),
  },
  {
    id: 'compras',
    titulo: '3. Compras en la tienda',
    contenido: (
      <>
        <ul>
          <li>Los precios están en pesos argentinos e incluyen impuestos. El costo de envío se calcula antes de confirmar y se suma al total.</li>
          <li>
            <strong>Mercado Pago:</strong> la orden se confirma cuando la pasarela acredita el pago. Si el pago no llega dentro de las 24 horas, la orden se cancela y el stock se libera.
          </li>
          <li>
            <strong>Transferencia bancaria:</strong> reservamos el stock por 48 horas hábiles (de lunes a viernes) para que subas el comprobante. Si no lo recibimos en ese plazo, la orden se cancela. Con el comprobante cargado, la orden espera la revisión de nuestro equipo.
          </li>
          <li>Podés seguir el estado de cada pedido y su código de seguimiento en «Mis pedidos».</li>
        </ul>
      </>
    ),
  },
  {
    id: 'arrepentimiento',
    titulo: '4. Derecho de arrepentimiento y garantía',
    contenido: (
      <>
        <p>
          Como consumidor, según la Ley 24.240 de Defensa del Consumidor y la Resolución 424/2020 de la Secretaría de Comercio Interior, podés revocar una compra hecha a distancia dentro de los <strong>10 días corridos</strong> desde que recibís el producto, sin costo y sin necesidad de explicar el motivo. Para ejercerlo escribí a {CORREO_LEGAL} indicando el número de pedido; el juego debe estar sin uso y en su caja original.
        </p>
        <p>Los juegos tienen la garantía legal de la Ley 24.240. Si llega dañado o incompleto, avisanos dentro de ese plazo y lo reponemos o reintegramos el importe.</p>
      </>
    ),
  },
  {
    id: 'escuelas',
    titulo: '5. Programa para escuelas: comodato y suscripción',
    contenido: (
      <>
        <ul>
          <li>La institución solicita un presupuesto. Si lo aprueba su encargado, Acalud entrega los juegos <strong>en comodato</strong>: la propiedad sigue siendo de Acalud y la escuela los usa y los cuida durante la suscripción.</li>
          <li>La suscripción se paga por período (mensual o anual) según el presupuesto aceptado. La falta de pago puede llevar a la suspensión del servicio y al retiro de los ejemplares.</li>
          <li>La escuela devuelve los juegos al cerrar la suscripción. Se deja constancia en un acta de recupero; los ejemplares faltantes o dañados más allá del uso normal pueden generar un reclamo.</li>
          <li>El encargado administra a los docentes de su escuela. Es responsable de dar de baja a quienes dejan de pertenecer a la institución.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'contenido-usuarios', // V157: «contenido» es el destino de «Saltar al contenido»
    titulo: '6. Reseñas y contenido de los usuarios',
    contenido: (
      <>
        <p>Podés publicar reseñas de los juegos que compraste o usaste. Al hacerlo nos das una licencia gratuita y no exclusiva para mostrarlas en la plataforma. Está prohibido publicar contenido ofensivo, discriminatorio, publicitario o que revele datos personales de terceros.</p>
        <p>Cualquier usuario puede reportar una reseña. Nuestro equipo la revisa y puede ocultarla si incumple estas reglas; te avisamos por correo cuando una reseña tuya se oculta.</p>
      </>
    ),
  },
  {
    id: 'menores',
    titulo: '7. Datos de alumnos y menores',
    contenido: (
      <p>
        Al registrar una sesión de juego en el aula <strong>no se cargan nombres ni datos que identifiquen a los alumnos</strong>. Solo se registran datos agregados (por ejemplo, cantidad de alumnos y aprendizajes observados). Los términos que permitirían identificar a un menor se rechazan al cargar el formulario. Más información en la <Link href="/privacidad">Política de Privacidad</Link>.
      </p>
    ),
  },
  {
    id: 'uso',
    titulo: '8. Uso aceptable',
    contenido: (
      <ul>
        <li>No intentes acceder a cuentas o datos de otras personas, ni vulnerar la seguridad de la plataforma.</li>
        <li>No uses programas automáticos para registrarte, comprar o extraer información. Aplicamos límites de uso para proteger el servicio.</li>
        <li>No copies ni redistribuyas el material de Acalud (imágenes, textos, plantillas) sin autorización.</li>
      </ul>
    ),
  },
  {
    id: 'responsabilidad',
    titulo: '9. Responsabilidad y disponibilidad',
    contenido: (
      <p>
        Hacemos lo razonable para que el servicio esté disponible, pero puede interrumpirse por mantenimiento o por causas ajenas (por ejemplo, fallas de proveedores de internet o de pago). No respondemos por daños indirectos. Nada de lo dicho limita los derechos que la ley reconoce al consumidor.
      </p>
    ),
  },
  {
    id: 'cambios',
    titulo: '10. Cambios en estos Términos',
    contenido: (
      <p>Podemos actualizar estos Términos. Publicaremos la nueva versión con su fecha de vigencia; si el cambio es importante, te avisaremos por correo. Seguir usando Acalud después de la fecha implica aceptarlos.</p>
    ),
  },
  {
    id: 'ley',
    titulo: '11. Ley aplicable y jurisdicción',
    contenido: (
      <p>
        Estos Términos se rigen por las leyes de la República Argentina. Como consumidor podés iniciar reclamos ante la autoridad de defensa del consumidor de tu domicilio o ante los tribunales ordinarios que correspondan. Para consultas: {CORREO_LEGAL}.
      </p>
    ),
  },
];

export default function TerminosPage() {
  return (
    <DocumentoLegal
      titulo="Términos y Condiciones"
      resumen="Estas son las reglas para usar Acalud, tanto si comprás en la tienda como si tu escuela participa del programa de ludoteca."
      secciones={secciones}
    />
  );
}
