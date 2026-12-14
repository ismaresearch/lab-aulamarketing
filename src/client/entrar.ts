// /entrar/ (ESPEC §7.2): canjea el enlace mágico (#t=<64 hex>), guarda la sesión, registra el consentimiento
// pendiente, sube el estado local a la cuenta y vuelve a la página desde la que se pidió el enlace.
import { api, comoError, guardarSesion, guardarAlumno, type Alumno } from './api';
import { iniciarEntrarForm, leerAcceso, accesoPara, borrarAcceso, volverSeguro } from './acceso';
import { nubeActiva, esperarNube } from './nube';

const raiz = document.querySelector<HTMLElement>('[data-js="entrar"]');

function ver(nombre: 'comprobando' | 'exito' | 'formulario', texto?: string) {
  if (!raiz) return;
  raiz.querySelectorAll<HTMLElement>('[data-entrar-vista]').forEach((el) => (el.hidden = el.dataset.entrarVista !== nombre));
  if (nombre === 'formulario') {
    const motivo = raiz.querySelector<HTMLElement>('[data-slot="motivo"]')!;
    if (texto) motivo.textContent = texto;
  }
}

function ofrecerReintento(t: string) {
  const motivo = raiz?.querySelector<HTMLElement>('[data-slot="motivo"]');
  if (!motivo || motivo.parentElement?.querySelector('[data-js="reintentar"]')) return;
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'c-btn c-btn--peq';
  b.dataset.js = 'reintentar';
  b.textContent = 'Reintentar';
  b.addEventListener('click', () => {
    b.remove();
    void canjear(t);
  });
  motivo.insertAdjacentElement('afterend', b);
}

async function canjear(t: string) {
  ver('comprobando');
  let alumno: Alumno;
  try {
    const r = await api<{ session_token: string; alumno: Alumno }>('POST', '/auth/canjear', { token: t }, { auth: false });
    guardarSesion(r.session_token, r.alumno);
    alumno = r.alumno;
  } catch (e) {
    const err = comoError(e);
    ver('formulario', err.codigo === 'token_invalido' ? 'El enlace no es válido. Pide otro.' : err.message);
    // Fallo de red o del servidor: el enlace sigue sin usar, así que se puede reintentar sin pedir otro.
    if (err.status === 0 || err.status >= 500) ofrecerReintento(t);
    return;
  }
  const volver = volverSeguro(leerAcceso()?.volver);
  const acceso = accesoPara(alumno.email); // solo si se pidió en este navegador para este mismo correo
  if (!acceso) borrarAcceso();
  if (acceso?.consentimiento) {
    try {
      const r = await api<{ alumno: Alumno }>('PUT', '/perfil', { consentimiento_rgpd: true, ...(acceso.nombre ? { nombre: acceso.nombre } : {}) });
      guardarAlumno(r.alumno); // con el consentimiento activo, nube.ts sube todo lo local
      alumno = r.alumno;
      borrarAcceso();
    } catch {
      // Sin consentimiento registrado no se sube nada; «Tu cuenta» y el tutor lo volverán a pedir.
    }
  }
  const email = raiz?.querySelector<HTMLElement>('[data-slot="email"]');
  if (email) email.textContent = alumno.email;
  const subiendo = raiz?.querySelector<HTMLElement>('[data-slot="subiendo"]');
  if (subiendo) subiendo.hidden = !nubeActiva();
  ver('exito');
  if (nubeActiva()) await esperarNube(20000);
  location.replace(volver);
}

if (raiz) {
  raiz.querySelectorAll<HTMLFormElement>('[data-js="entrar-form"]').forEach((f) => iniciarEntrarForm(f));
  const hash = location.hash;
  if (hash) history.replaceState(null, '', location.pathname + location.search); // el token no se queda en la barra ni en el historial
  const m = hash.match(/^#t=([0-9a-f]{64})$/i);
  if (m) void canjear(m[1]);
  else if (hash.startsWith('#t=')) ver('formulario', 'El enlace no es válido. Pide otro.');
  else ver('formulario');
}
