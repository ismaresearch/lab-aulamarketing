// Formulario «Entrar con tu correo» (EntrarForm.astro) y casilla de consentimiento suelta (modo «consentir»).
// Al pedir el enlace se guarda aparte del Estado (clave lab-aulamarketing:acceso) lo que el alumno ha aceptado:
// {consentimiento: true, mayor18: true, fecha, volver, nombre?}. /entrar/ lo usa al canjear el enlace.
import { api, comoError, guardarAlumno, leerLocal, escribirLocal, borrarLocal, type Alumno } from './api';

export const CLAVE_ACCESO = 'lab-aulamarketing:acceso';
export interface Acceso { consentimiento: true; mayor18: true; fecha: string; volver: string | null; nombre?: string; email?: string }

/** Lo aceptado al pedir el enlace solo vale para ese correo y durante 30 minutos (el enlace caduca a los 15). */
export function accesoPara(email: string): Acceso | null {
  const a = leerAcceso();
  if (!a || !a.email || a.email.toLowerCase() !== email.toLowerCase()) return null;
  const t = Date.parse(a.fecha);
  if (!Number.isFinite(t) || Date.now() - t > 30 * 60 * 1000) return null;
  return a;
}

export const leerAcceso = () => leerLocal<Acceso | null>(CLAVE_ACCESO, null);
export const borrarAcceso = () => borrarLocal(CLAVE_ACCESO);

/** Solo rutas del propio sitio («/algo»), nunca otro origen ni la propia /entrar/. */
export function volverSeguro(v: string | null | undefined, def = '/mis-planes/'): string {
  if (!v || !v.startsWith('/') || v.startsWith('//') || v.startsWith('/\\') || v.startsWith('/entrar')) return def;
  return v;
}
const aqui = () => location.pathname + location.search;

const slot = <T extends HTMLElement = HTMLElement>(raiz: ParentNode, n: string) => raiz.querySelector<T>(`[data-slot="${n}"]`);

function mostrarError(form: HTMLElement, msg: string | null) {
  const e = slot(form, 'error');
  if (!e) return;
  e.textContent = msg || '';
  e.hidden = !msg;
}

/** Formulario completo: correo, nombre opcional, +18, consentimiento → POST /auth/solicitar-enlace. */
export function iniciarEntrarForm(form: HTMLFormElement) {
  if (form.dataset.listo) return;
  form.dataset.listo = '1';
  const campos = slot(form, 'campos')!;
  const enviado = slot(form, 'enviado')!;
  const boton = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!form.reportValidity()) return; // correo y las dos casillas son obligatorios (no premarcados)
    const fd = new FormData(form);
    const email = String(fd.get('email') || '').trim();
    const nombre = String(fd.get('nombre') || '').trim();
    mostrarError(form, null);
    boton.disabled = true;
    try {
      await api('POST', '/auth/solicitar-enlace', { email, ...(nombre ? { nombre } : {}) }, { auth: false });
      const acceso: Acceso = { consentimiento: true, mayor18: true, fecha: new Date().toISOString(), volver: location.pathname.startsWith('/entrar') ? null : aqui(), email, ...(nombre ? { nombre } : {}) };
      escribirLocal(CLAVE_ACCESO, acceso);
      slot(enviado, 'correo')!.textContent = email;
      campos.hidden = true;
      enviado.hidden = false;
      enviado.focus();
    } catch (e) {
      mostrarError(form, comoError(e).message);
    } finally {
      boton.disabled = false;
    }
  });
}

/** PUT /perfil {consentimiento_rgpd} y actualiza la copia local del alumno (el aviso de cuenta activa o para la nube). */
export async function fijarConsentimiento(valor: boolean, extra: { nombre?: string } = {}): Promise<Alumno> {
  const r = await api<{ alumno: Alumno }>('PUT', '/perfil', { consentimiento_rgpd: valor, ...extra });
  guardarAlumno(r.alumno);
  return r.alumno;
}

/** Formulario solo de consentimiento (sesión abierta sin consentimiento). */
export function iniciarConsentirForm(form: HTMLFormElement, alHecho?: (a: Alumno) => void) {
  if (form.dataset.listo) return;
  form.dataset.listo = '1';
  const boton = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!form.reportValidity()) return;
    mostrarError(form, null);
    boton.disabled = true;
    try {
      const a = await fijarConsentimiento(true);
      form.reset();
      alHecho?.(a);
    } catch (e) {
      mostrarError(form, comoError(e).message);
    } finally {
      boton.disabled = false;
    }
  });
}

/** Vuelve a dejar el formulario de entrada en su estado inicial (p. ej. tras cerrar sesión). */
export function reiniciarEntrarForm(form: HTMLFormElement) {
  const campos = slot(form, 'campos');
  const enviado = slot(form, 'enviado');
  if (campos) campos.hidden = false;
  if (enviado) enviado.hidden = true;
  mostrarError(form, null);
}
