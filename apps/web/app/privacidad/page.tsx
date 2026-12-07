import Link from 'next/link';
import { DocumentoLegal, type SeccionLegal } from '@/components/documento-legal';
import { CORREO_LEGAL } from '@/lib/legal';

export const metadata = { title: 'Política de Privacidad — Acalud' };

const secciones: SeccionLegal[] = [
  {
    id: 'responsable',
    titulo: '1. Responsable del tratamiento',
    contenido: (
      <p>
        El responsable de tus datos personales es el equipo de Acalud. Para ejercer tus derechos o hacer consultas escribinos a {CORREO_LEGAL}. Esta política se rige por la Ley 25.326 de Protección de Datos Personales de la República Argentina y su normativa complementaria.
      </p>
    ),
  },
  {
    id: 'datos',
    titulo: '2. Qué datos recolectamos',
    contenido: (
      <ul>
        <li>
          <strong>De tu cuenta:</strong> nombre y apellido, correo electrónico, contraseña (guardada solo como un hash irreversible), niveles y materias que enseñás, preferencia de recibir ofertas y la fecha en que aceptaste estos textos.
        </li>
        <li>
          <strong>De tus compras:</strong> domicilio y código postal de entrega, productos, importes, medio de pago y, si pagás por transferencia, el comprobante que subís. Los datos de tu tarjeta los procesa Mercado Pago; Acalud no los ve ni los guarda.
        </li>
        <li>
          <strong>De tu escuela (si participás):</strong> datos de la institución (CUIT, nivel, domicilio), la lista de docentes, los préstamos de juegos y las sesiones de aula registradas.
        </li>
        <li>
          <strong>Técnicos:</strong> dirección IP, tipo de navegador y registros de acceso, que usamos para la seguridad y para limitar abusos.
        </li>
      </ul>
    ),
  },
  {
    id: 'menores',
    titulo: '3. Datos de alumnos y menores',
    contenido: (
      <p>
        Acalud <strong>no recolecta datos personales de alumnos</strong>. El formulario de sesión de aula solo acepta datos agregados, como la cantidad de alumnos presentes, la duración y observaciones pedagógicas, y bloquea los términos que permitirían identificar a un menor. No existen cuentas de menores.
      </p>
    ),
  },
  {
    id: 'finalidad',
    titulo: '4. Para qué usamos tus datos',
    contenido: (
      <ul>
        <li>Crear y proteger tu cuenta, y verificar tu correo.</li>
        <li>Procesar compras, envíos y reclamos, y emitir comprobantes.</li>
        <li>Gestionar el programa de escuelas: comodato, suscripciones, préstamos y reportes del Proyecto Institucional.</li>
        <li>Enviarte avisos del servicio (pedidos, seguridad, cambios de correo). Los correos de ofertas solo te llegan si los activaste en tu perfil, y podés desactivarlos cuando quieras.</li>
        <li>Mejorar la plataforma con estadísticas internas que no te identifican.</li>
      </ul>
    ),
  },
  {
    id: 'terceros',
    titulo: '5. Con quién compartimos datos',
    contenido: (
      <>
        <p>No vendemos tus datos. Los compartimos solo con proveedores que nos ayudan a prestar el servicio, y solo lo necesario:</p>
        <ul>
          <li>Render y Supabase: alojamiento de la aplicación y de la base de datos.</li>
          <li>Vercel: alojamiento del sitio web.</li>
          <li>Mercado Pago: procesamiento de pagos.</li>
          <li>Proveedor de correo electrónico: envío de los avisos del servicio.</li>
          <li>Servicio de correo y logística: tu nombre y domicilio, para entregar el pedido.</li>
        </ul>
        <p>Algunos de estos proveedores almacenan datos fuera de Argentina; trabajamos con proveedores que ofrecen medidas de seguridad adecuadas.</p>
      </>
    ),
  },
  {
    id: 'cookies',
    titulo: '6. Cookies y almacenamiento',
    contenido: (
      <p>
        Usamos una única cookie, <strong>estrictamente necesaria</strong>, para mantener tu sesión iniciada. Es de acceso restringido (HttpOnly) y solo viaja por conexión segura. También guardamos en tu navegador el carrito y la preferencia de tema claro u oscuro. No usamos cookies de publicidad ni de seguimiento de terceros.
      </p>
    ),
  },
  {
    id: 'seguridad',
    titulo: '7. Seguridad y conservación',
    contenido: (
      <>
        <p>Protegemos tus datos con conexiones cifradas, contraseñas con hash, límites de intentos de ingreso, sesiones que podés cerrar y un registro de auditoría de las acciones sensibles.</p>
        <p>Conservamos tus datos mientras tu cuenta esté activa y, después, durante los plazos que exige la ley (por ejemplo, la documentación de compras). Los comprobantes de pago se guardan en un espacio privado.</p>
      </>
    ),
  },
  {
    id: 'derechos',
    titulo: '8. Tus derechos',
    contenido: (
      <>
        <p>Podés pedir el <strong>acceso</strong>, la <strong>rectificación</strong>, la <strong>actualización</strong> y la <strong>supresión</strong> de tus datos, de forma gratuita a intervalos no menores a seis meses, salvo interés legítimo (art. 14 de la Ley 25.326). Parte de esto lo hacés vos mismo desde tu <Link href="/cuenta">cuenta</Link> (perfil y cambio de correo). Para lo demás escribí a {CORREO_LEGAL}; respondemos dentro de los plazos legales.</p>
        <p>
          La Agencia de Acceso a la Información Pública (AAIP) es el órgano de control de la Ley 25.326 y atiende denuncias y reclamos por incumplimiento de las normas de protección de datos personales.
        </p>
      </>
    ),
  },
  {
    id: 'cambios',
    titulo: '9. Cambios en esta política',
    contenido: <p>Si cambiamos esta política publicaremos la nueva versión con su fecha. Cuando el cambio afecte cómo usamos tus datos, te lo avisaremos por correo.</p>,
  },
];

export default function PrivacidadPage() {
  return (
    <DocumentoLegal
      titulo="Política de Privacidad"
      resumen="Acá explicamos qué datos tuyos guardamos, para qué los usamos, con quién los compartimos y cómo ejercer tus derechos."
      secciones={secciones}
    />
  );
}
