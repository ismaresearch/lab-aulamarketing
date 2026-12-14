// Cliente de la API del tutor y la cuenta (https://api.aulamarketing.digital/v1, configurable en site.json → api_url).
// Contrato: ESPEC-IMPLEMENTACION §7. JSON; errores {error, mensaje}; Bearer en las rutas protegidas; sin cookies.
// Claves de localStorage propias (fuera del Estado versionado de estado.ts):
//   lab-aulamarketing:sesion  → token de sesión (texto, 64 hex)
//   lab-aulamarketing:cuenta  → copia del objeto `alumno` (email, consentimiento…) para no preguntar en cada página
import { api_url } from '../config/site.json';

export const API_URL: string = (api_url || 'https://api.aulamarketing.digital/v1').replace(/\/+$/, '');
export const CLAVE_SESION = 'lab-aulamarketing:sesion';
export const CLAVE_CUENTA = 'lab-aulamarketing:cuenta';
export const CLAVE_TUTOR = 'lab-aulamarketing:tutor';
export const EVENTO_CUENTA = 'lab:cuenta';

export interface Alumno {
  id: number;
  email: string;
  nombre: string | null;
  locale: string;
  consentimiento_rgpd: boolean;
  consentimiento_fecha: string | null;
  objetivos: string[];
  creado_en: string;
}

// Textos literales de la especificación para los códigos conocidos; el resto usa el `mensaje` del servidor.
export const MENSAJES: Record<string, string> = {
  enlace_caducado: 'El enlace ha caducado o ya se ha usado. Pide otro.',
  cuota_superada: 'Has alcanzado el límite de consultas al tutor por hoy. Vuelve mañana.',
  sesion_invalida: 'Tu sesión ha caducado. Vuelve a entrar.',
  no_autenticado: 'Tu sesión ha caducado. Vuelve a entrar.',
  red: 'No hemos podido conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.',
  tiempo: 'El servidor está tardando demasiado en responder. Inténtalo de nuevo.',
  servidor: 'El servicio no está disponible ahora mismo. Inténtalo de nuevo en unos minutos.',
};

export class ErrorApi extends Error {
  status: number;
  codigo: string;
  datos: unknown;
  constructor(status: number, codigo: string, mensaje: string, datos?: unknown) {
    super(mensaje);
    this.status = status;
    this.codigo = codigo;
    this.datos = datos;
  }
}

// ---------- localStorage tolerante (modo privado, cuota, bloqueos) ----------
function almacen(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
export function leerLocal<T>(clave: string, def: T): T {
  try {
    const raw = almacen()?.getItem(clave);
    return raw ? (JSON.parse(raw) as T) : def;
  } catch {
    return def;
  }
}
export function escribirLocal(clave: string, valor: unknown) {
  try {
    almacen()?.setItem(clave, JSON.stringify(valor));
  } catch {}
}
export function borrarLocal(...claves: string[]) {
  for (const c of claves) {
    try {
      almacen()?.removeItem(c);
    } catch {}
  }
}

// ---------- sesión ----------
export function token(): string | null {
  try {
    const t = almacen()?.getItem(CLAVE_SESION) || '';
    return /^[0-9a-f]{16,128}$/i.test(t) ? t : null;
  } catch {
    return null;
  }
}
export const haySesion = () => token() !== null;
export const alumnoGuardado = (): Alumno | null => (haySesion() ? leerLocal<Alumno | null>(CLAVE_CUENTA, null) : null);

function avisar(motivo: string) {
  window.dispatchEvent(new CustomEvent(EVENTO_CUENTA, { detail: { motivo } }));
}
export function guardarSesion(t: string, alumno: Alumno) {
  try {
    almacen()?.setItem(CLAVE_SESION, t);
  } catch {}
  escribirLocal(CLAVE_CUENTA, alumno);
  avisar('entrada');
}
export function guardarAlumno(alumno: Alumno) {
  escribirLocal(CLAVE_CUENTA, alumno);
  avisar('perfil');
}
/** Sesión caducada o rechazada: se borra el token (los hilos del tutor se conservan por si vuelve a entrar). */
export function cerrarSesionLocal(motivo = 'caducada') {
  borrarLocal(CLAVE_SESION, CLAVE_CUENTA);
  avisar(motivo);
}
/** Cierre de sesión o cuenta eliminada: se olvida todo lo ligado a la cuenta en este navegador (no el Estado local). */
export function olvidarCuenta(motivo: string) {
  borrarLocal(CLAVE_SESION, CLAVE_CUENTA, CLAVE_TUTOR);
  avisar(motivo);
}

// ---------- petición ----------
interface Opciones { auth?: boolean; timeout?: number }

export async function api<T = unknown>(metodo: 'GET' | 'POST' | 'PUT' | 'DELETE', ruta: string, cuerpo?: unknown, opciones: Opciones = {}): Promise<T> {
  const { auth = true, timeout = 15000 } = opciones;
  const cabeceras: Record<string, string> = { Accept: 'application/json' };
  if (cuerpo !== undefined) cabeceras['Content-Type'] = 'application/json';
  if (auth) {
    const t = token();
    if (!t) throw new ErrorApi(401, 'no_autenticado', MENSAJES.no_autenticado);
    cabeceras.Authorization = `Bearer ${t}`;
  }
  const ctrl = new AbortController();
  const reloj = window.setTimeout(() => ctrl.abort(), timeout);
  let r: Response;
  try {
    // Sin `credentials`: la API no usa cookies y CORS solo admite el origen del lab.
    r = await fetch(API_URL + ruta, {
      method: metodo,
      headers: cabeceras,
      body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
      signal: ctrl.signal,
      cache: 'no-store',
    });
  } catch {
    throw ctrl.signal.aborted ? new ErrorApi(0, 'tiempo', MENSAJES.tiempo) : new ErrorApi(0, 'red', MENSAJES.red);
  } finally {
    window.clearTimeout(reloj);
  }
  if (r.status === 204) return undefined as T;
  let datos: any = null;
  try {
    const txt = await r.text();
    datos = txt ? JSON.parse(txt) : null;
  } catch {
    datos = null;
  }
  if (r.ok) return datos as T;
  const codigo: string = (datos && typeof datos.error === 'string' && datos.error) || (r.status >= 500 ? 'servidor' : `http_${r.status}`);
  const mensaje = MENSAJES[codigo] || (datos && typeof datos.mensaje === 'string' && datos.mensaje) || (r.status >= 500 ? MENSAJES.servidor : 'Algo no ha ido bien. Inténtalo de nuevo.');
  if (r.status === 401 && auth) cerrarSesionLocal('caducada');
  throw new ErrorApi(r.status, codigo, mensaje, datos);
}

// ---------- verificación del alumno con el servidor ----------
// El consentimiento manda en el servidor: antes de sincronizar o abrir el chat se comprueba GET /auth/yo
// una vez por carga de página (y de nuevo si han pasado 10 minutos), por si se retiró en otro navegador.
let verificado = 0;
let verificando: Promise<Alumno | null> | null = null;
export function refrescarAlumno(forzar = false): Promise<Alumno | null> {
  if (!haySesion()) return Promise.resolve(null);
  if (!forzar && verificado && Date.now() - verificado < 600000) return Promise.resolve(alumnoGuardado());
  if (verificando) return verificando;
  verificando = api<{ alumno: Alumno }>('GET', '/auth/yo')
    .then((r) => {
      verificado = Date.now();
      const antes = alumnoGuardado();
      if (!antes || JSON.stringify(antes) !== JSON.stringify(r.alumno)) guardarAlumno(r.alumno);
      return r.alumno;
    })
    .catch((e) => {
      if (comoError(e).status === 401) return null; // api() ya ha cerrado la sesión local
      throw e;
    })
    .finally(() => {
      verificando = null;
    });
  return verificando;
}

export const comoError = (e: unknown): ErrorApi => (e instanceof ErrorApi ? e : new ErrorApi(0, 'red', MENSAJES.red));
