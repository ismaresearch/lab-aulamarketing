// Cuenta (en todas las páginas): rótulo del enlace de cuenta («Entrar» / «Mi cuenta»), pie «Guardado solo en este
// navegador…» (solo sin sesión), arranque del guardado en la cuenta (nube.ts) y panel «Tu cuenta» de Mi progreso (§7.4).
import { api, comoError, haySesion, alumnoGuardado, guardarAlumno, olvidarCuenta, EVENTO_CUENTA, MENSAJES, type Alumno } from './api';
import { iniciarEntrarForm, iniciarConsentirForm, reiniciarEntrarForm, fijarConsentimiento, borrarAcceso } from './acceso';
import { observarNube, detenerNube, type EstadoNube } from './nube';
import { descargarBlob } from './estado';

// ---------- enlace de cuenta y pie ----------
function rotular(a: HTMLElement, texto: string) {
  // Cambia solo el texto visible (respeta iconos u otros elementos que ponga la barra).
  const walker = document.createTreeWalker(a, NodeFilter.SHOW_TEXT);
  let n: Node | null;
  while ((n = walker.nextNode())) {
    if (n.nodeValue && n.nodeValue.trim()) {
      n.nodeValue = n.nodeValue.replace(n.nodeValue.trim(), texto);
      return;
    }
  }
  a.append(texto);
}
function pintarEnlaces() {
  const dentro = haySesion();
  document.querySelectorAll<HTMLElement>('[data-js="cuenta-enlace"]').forEach((a) => {
    rotular(a, dentro ? 'Mi cuenta' : 'Entrar');
    a.dataset.sesion = String(dentro);
  });
  document.querySelectorAll<HTMLElement>('[data-js="pie-local"]').forEach((p) => (p.hidden = dentro));
}

// ---------- panel «Tu cuenta» ----------
const TEXTO_NUBE: Record<EstadoNube, string> = {
  inactiva: '',
  guardado: 'Guardado en tu cuenta',
  pendiente: 'Pendiente de guardar',
  error: 'No se ha podido guardar en tu cuenta. Lo volveremos a intentar.',
};

function iniciarPanel(raiz: HTMLElement) {
  const slot = <T extends HTMLElement = HTMLElement>(n: string) => raiz.querySelector<T>(`[data-slot="${n}"]`)!;
  const fuera = raiz.querySelector<HTMLElement>('[data-cuenta-vista="fuera"]')!;
  const dentro = raiz.querySelector<HTMLElement>('[data-cuenta-vista="dentro"]')!;
  const formEntrar = fuera.querySelector<HTMLFormElement>('[data-js="entrar-form"]');
  const formConsentir = dentro.querySelector<HTMLFormElement>('[data-js="consentir-form"]');
  const confirmar = slot('confirmar');
  const eliminar = slot<HTMLButtonElement>('eliminar');
  if (formEntrar) iniciarEntrarForm(formEntrar);

  const mensaje = (t: string | null) => {
    const m = slot('mensaje');
    m.textContent = t || '';
    m.hidden = !t;
  };
  const ocupado = (si: boolean) => dentro.querySelectorAll<HTMLButtonElement>('.c-cuenta__acciones button').forEach((b) => (b.disabled = si));
  const cerrarConfirmar = () => {
    confirmar.hidden = true;
    eliminar.setAttribute('aria-expanded', 'false');
  };

  const pintar = () => {
    const a = alumnoGuardado();
    const conSesion = haySesion();
    fuera.hidden = conSesion;
    dentro.hidden = !conSesion;
    if (!conSesion) {
      cerrarConfirmar();
      return;
    }
    slot('email').textContent = a?.email || '';
    const consiente = !!a?.consentimiento_rgpd;
    slot('consentir').hidden = !a || consiente;
    slot('retirar').hidden = !consiente;
  };

  observarNube((e) => {
    const s = slot('sync');
    s.dataset.estado = e;
    slot('sync-txt').textContent = TEXTO_NUBE[e];
    s.hidden = e === 'inactiva';
  });

  if (formConsentir)
    iniciarConsentirForm(formConsentir, () => {
      mensaje(null);
      pintar();
    });

  slot('descargar').addEventListener('click', async () => {
    mensaje(null);
    ocupado(true);
    try {
      const datos = await api<unknown>('GET', '/estado');
      const blob = new Blob([JSON.stringify(datos, null, 2)], { type: 'application/json' });
      descargarBlob(blob, `lab-aulamarketing-mis-datos-${new Date().toISOString().slice(0, 10)}.json`);
      mensaje('Datos descargados.');
    } catch (e) {
      const err = comoError(e);
      if (err.status !== 401) mensaje(err.message);
    } finally {
      ocupado(false);
    }
  });

  slot('retirar').addEventListener('click', async () => {
    mensaje(null);
    ocupado(true);
    try {
      await fijarConsentimiento(false);
      detenerNube();
      mensaje('Has retirado tu consentimiento. Dejamos de guardar tu trabajo en tu cuenta.');
      pintar();
    } catch (e) {
      const err = comoError(e);
      if (err.status !== 401) mensaje(err.message);
    } finally {
      ocupado(false);
    }
  });

  slot('salir').addEventListener('click', async () => {
    mensaje(null);
    ocupado(true);
    try {
      await api('POST', '/auth/logout');
    } catch {
      // aunque falle la red, la sesión se cierra en este navegador
    }
    ocupado(false);
    detenerNube();
    olvidarCuenta('salida');
    mensaje('Has cerrado la sesión.');
  });

  eliminar.addEventListener('click', () => {
    mensaje(null);
    confirmar.hidden = false;
    eliminar.setAttribute('aria-expanded', 'true');
    confirmar.querySelector<HTMLElement>('#cuenta-confirmar-t')?.focus();
  });
  slot('eliminar-no').addEventListener('click', () => {
    cerrarConfirmar();
    eliminar.focus();
  });
  slot('eliminar-si').addEventListener('click', async () => {
    const si = slot<HTMLButtonElement>('eliminar-si');
    si.disabled = true;
    ocupado(true);
    try {
      await api('DELETE', '/cuenta');
      detenerNube();
      borrarAcceso();
      olvidarCuenta('eliminada');
      mensaje('Hemos eliminado tu cuenta y todo lo guardado en ella. Lo guardado en este navegador sigue aquí.');
    } catch (e) {
      const err = comoError(e);
      if (err.status !== 401) mensaje(err.message);
    } finally {
      si.disabled = false;
      ocupado(false);
    }
  });

  window.addEventListener(EVENTO_CUENTA, (ev) => {
    const motivo = (ev as CustomEvent).detail?.motivo;
    if (motivo === 'caducada') mensaje(MENSAJES.sesion_invalida);
    if (!haySesion() && formEntrar) reiniciarEntrarForm(formEntrar);
    pintar();
  });

  pintar();
  // Refresca correo y consentimiento desde el servidor (puede haber cambiado en otro navegador).
  if (haySesion())
    api<{ alumno: Alumno }>('GET', '/auth/yo')
      .then((r) => r?.alumno && guardarAlumno(r.alumno))
      .catch(() => {});
}

pintarEnlaces();
window.addEventListener(EVENTO_CUENTA, pintarEnlaces);
const panel = document.querySelector<HTMLElement>('[data-js="cuenta-panel"] [data-js="cuenta-contenido"]');
if (panel) iniciarPanel(panel);
