// Contenido de la hoja del tutor (se carga al abrirla por primera vez desde tutor.ts).
// Vistas: «cargando» · «entrar» (sin sesión) · «consentir» (sesión sin consentimiento) · «chat»
//         · «error» (no se ha podido comprobar la sesión: aviso con «Reintentar»).
// Hilos: un conversacion_id por clave «plan|id_seccion» (o «plan|» sin paso) en lab-aulamarketing:tutor.
// Contrato: POST /tutor/mensaje {plan (slug), paso? (id_seccion), conversacion_id?, mensaje} · GET /tutor/conversacion/{id}.
import { api, comoError, haySesion, alumnoGuardado, leerLocal, escribirLocal, CLAVE_TUTOR, EVENTO_CUENTA, MENSAJES, type Alumno, refrescarAlumno } from './api';
import { iniciarEntrarForm, iniciarConsentirForm } from './acceso';
import { renderizarMarkdown } from './markdown';
import { nubeActiva } from './nube';
import { leer } from './estado';

type Vista = 'cargando' | 'entrar' | 'consentir' | 'chat' | 'error';
interface Contexto { plan: string | null; planTitulo: string; paso: string | null; pasoN: string | null; pasoTitulo: string | null }
interface Eleccion { plan: string; paso: string | null; titulo: string }
interface DatosTutor { de: number | null; hilos: Record<string, number>; uso?: { fecha: string; n: number } }
interface RespuestaTutor { conversacion_id: number; respuesta: string; uso?: { peticiones_hoy?: number } }
interface Conversacion { conversacion: { id: number; plan: string; paso: string | null }; mensajes: { rol: 'user' | 'assistant'; contenido: string; creado_en?: string }[] }

const CUOTA = 40;
let dlg: HTMLDialogElement;
let iniciado = false;
let claveActual: string | null = null;
let enviando = false;

const $ = <T extends HTMLElement = HTMLElement>(js: string) => dlg.querySelector<T>(`[data-js="${js}"]`)!;
const escritorio = () => window.matchMedia('(min-width: 1024px)').matches;
const hoy = () => new Date().toLocaleDateString('sv-SE'); // AAAA-MM-DD local

function contexto(): Contexto {
  const d = document.body.dataset;
  return { plan: d.tutorPlan || null, planTitulo: d.tutorPlanTitulo || '', paso: d.tutorPaso || null, pasoN: d.tutorPasoN || null, pasoTitulo: d.tutorPasoTitulo || null };
}
/** «Mi plan de social media» → «Social media» (chip «Paso N · <título corto del plan>»). */
function corto(t: string) {
  const s = t.replace(/^Mi\s+(plan\s+(de\s+|del\s+)?)?/i, '').trim() || t;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// ---------- almacenamiento del tutor ----------
function datos(): DatosTutor {
  const d = leerLocal<Partial<DatosTutor>>(CLAVE_TUTOR, {});
  const a = alumnoGuardado();
  const base: DatosTutor = { de: typeof d.de === 'number' ? d.de : null, hilos: d.hilos && typeof d.hilos === 'object' ? d.hilos : {}, uso: d.uso };
  if (a && base.de !== null && base.de !== a.id) return { de: a.id, hilos: {} }; // otra cuenta en este navegador
  return base;
}
function guardarDatos(f: (d: DatosTutor) => void) {
  const d = datos();
  f(d);
  d.de = alumnoGuardado()?.id ?? d.de;
  escribirLocal(CLAVE_TUTOR, d);
}

// ---------- vistas ----------
function aviso(msg: string | null) {
  const el = $('tutor-aviso');
  el.textContent = msg || '';
  el.hidden = !msg;
}
function vista(v: Vista) {
  dlg.querySelectorAll<HTMLElement>('[data-tutor-vista]').forEach((el) => (el.hidden = el.dataset.tutorVista !== v));
  $('tutor-pie').hidden = v !== 'chat';
  dlg.dataset.vista = v;
}
function enfocar(el: HTMLElement | null | undefined) {
  // En móvil no se abre el teclado por sorpresa: el foco se queda en el botón de cerrar (dentro de la hoja).
  if (el && escritorio()) el.focus();
}

/** ¿Tiene forma de `alumno`? (una respuesta vacía o inesperada de /auth/yo no debe dejar la hoja en «Cargando…»). */
function esAlumno(x: unknown): x is Alumno {
  return !!x && typeof x === 'object' && typeof (x as Alumno).email === 'string' && typeof (x as Alumno).consentimiento_rgpd === 'boolean';
}

async function decidir(msg: string | null = null, forzar = false) {
  aviso(msg);
  pintarChip();
  if (!haySesion()) {
    vista('entrar');
    enfocar(dlg.querySelector<HTMLInputElement>('[data-tutor-vista="entrar"] input[type="email"]'));
    return;
  }
  const guardado = alumnoGuardado();
  let a: Alumno | null = esAlumno(guardado) ? guardado : null;
  if (!a) vista('cargando');
  try {
    // Se comprueba con el servidor (una vez por carga o cada 10 min) por si el consentimiento cambió en otro sitio.
    const r = await refrescarAlumno(forzar);
    if (esAlumno(r)) a = r;
  } catch {
    // Red o servidor caídos: si hay copia válida del alumno se sigue con ella; si no, aviso con «Reintentar».
  }
  if (!haySesion()) return; // con 401 el aviso de cuenta ya ha vuelto a pintar la hoja («entrar»)
  if (!a) {
    // null sin 401, forma inesperada o fallo de red sin copia local: no se queda en «Cargando…».
    vista('error');
    $('tutor-reintentar').focus();
    return;
  }
  if (!a.consentimiento_rgpd) {
    $('tutor-email').textContent = a.email;
    vista('consentir');
    enfocar(dlg.querySelector<HTMLInputElement>('[data-tutor-vista="consentir"] input[type="checkbox"]'));
    return;
  }
  vista('chat');
  await prepararChat();
}

// ---------- chat ----------
function eleccion(): Eleccion | null {
  const c = contexto();
  if (c.plan) return { plan: c.plan, paso: c.paso, titulo: c.pasoTitulo || c.planTitulo || c.plan };
  const sel = $<HTMLSelectElement>('tutor-plan');
  if (!sel.value) return null;
  return { plan: sel.value, paso: null, titulo: sel.selectedOptions[0]?.textContent?.trim() || sel.value };
}
const claveDe = (e: Eleccion) => `${e.plan}|${e.paso || ''}`;

function pintarChip() {
  const c = contexto();
  const chip = $('tutor-chip');
  let t = '';
  if (c.plan) t = c.paso && c.pasoN ? `Paso ${c.pasoN} · ${corto(c.planTitulo || c.plan)}` : corto(c.planTitulo || c.plan);
  else {
    const e = eleccion();
    if (e) t = corto(e.titulo);
  }
  chip.textContent = t;
  chip.hidden = !t;
}

function bajar() {
  const cuerpo = $('tutor-cuerpo');
  cuerpo.scrollTop = cuerpo.scrollHeight;
}

function anadir(quien: 'alumno' | 'tutor', texto: string) {
  const li = document.createElement('li');
  li.className = `c-tutor__msg c-tutor__msg--${quien}`;
  const burbuja = document.createElement('div');
  burbuja.className = 'c-tutor__burbuja';
  const sr = document.createElement('span');
  sr.className = 'sr-only';
  sr.textContent = quien === 'alumno' ? 'Tú: ' : 'Tutor: ';
  burbuja.appendChild(sr);
  li.appendChild(burbuja);
  if (quien === 'tutor') {
    burbuja.classList.add('c-md');
    burbuja.appendChild(renderizarMarkdown(texto));
    const copiar = document.createElement('button');
    copiar.type = 'button';
    copiar.className = 'c-tutor__copiar';
    copiar.textContent = 'Copiar';
    copiar.setAttribute('aria-label', 'Copiar respuesta del tutor');
    copiar.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(texto);
        copiar.textContent = 'Copiado';
      } catch {
        copiar.textContent = 'No se ha podido copiar';
      }
      window.setTimeout(() => (copiar.textContent = 'Copiar'), 2000);
    });
    li.appendChild(copiar);
  } else {
    const p = document.createElement('p');
    p.textContent = texto;
    burbuja.appendChild(p);
  }
  $('tutor-mensajes').appendChild(li);
  bajar();
}

function bienvenida(e: Eleccion) {
  const li = document.createElement('li');
  li.className = 'c-tutor__msg c-tutor__msg--tutor c-tutor__msg--bienvenida';
  const burbuja = document.createElement('div');
  burbuja.className = 'c-tutor__burbuja';
  const p = document.createElement('p');
  const b = document.createElement('b');
  b.textContent = e.titulo;
  p.append('Estás en ', b, '. ¿Repasamos la idea del paso o adaptamos el prompt a tu proyecto?');
  burbuja.appendChild(p);
  li.appendChild(burbuja);
  $('tutor-mensajes').appendChild(li);
}

function nota(texto: string, error = false) {
  const li = document.createElement('li');
  li.className = `c-tutor__nota-msg${error ? ' c-tutor__nota-msg--error' : ''}`;
  li.textContent = texto;
  $('tutor-mensajes').appendChild(li);
  bajar();
}

function pintarContador(n?: number) {
  const el = $('tutor-contador');
  if (typeof n === 'number') guardarDatos((d) => (d.uso = { fecha: hoy(), n }));
  const uso = datos().uso;
  const valor = uso && uso.fecha === hoy() ? uso.n : null;
  el.textContent = valor === null ? '' : `Consultas hoy: ${Math.min(valor, CUOTA)} de ${CUOTA}`;
  el.hidden = valor === null;
}

async function cargarHistorial(id: number, clave: string) {
  const lista = $('tutor-mensajes');
  lista.setAttribute('aria-busy', 'true');
  // El historial se pinta sin anunciarlo entero; la región viva vuelve a activarse al terminar.
  lista.setAttribute('aria-live', 'off');
  try {
    const r = await api<Conversacion>('GET', `/tutor/conversacion/${encodeURIComponent(String(id))}`);
    if (clave !== claveActual) return;
    for (const m of r.mensajes || []) anadir(m.rol === 'assistant' ? 'tutor' : 'alumno', m.contenido);
  } catch (e) {
    const err = comoError(e);
    if (err.status === 404) guardarDatos((d) => delete d.hilos[clave]);
    else if (err.status !== 401 && clave === claveActual) nota(err.message, true);
  } finally {
    lista.removeAttribute('aria-busy');
    lista.setAttribute('aria-live', 'polite');
  }
}

async function prepararChat() {
  const c = contexto();
  $('tutor-elegir').hidden = !!c.plan;
  pintarChip();
  pintarContador();
  const e = eleccion();
  const clave = e ? claveDe(e) : '';
  if (clave !== claveActual) {
    claveActual = clave;
    $('tutor-mensajes').replaceChildren();
    if (e) {
      bienvenida(e);
      const id = datos().hilos[clave];
      if (id) await cargarHistorial(id, clave);
    }
  }
  bajar();
  enfocar(e ? $('tutor-form').querySelector('textarea') : $('tutor-plan'));
}

function hayEntregableLocal(e: Eleccion) {
  const caja = document.querySelector<HTMLElement>('[data-js="entregable"]');
  if (!caja || caja.dataset.plan !== e.plan || !caja.dataset.paso) return false;
  return !!leer().entregables[e.plan]?.[caja.dataset.paso]?.contenido?.trim();
}

async function pedir(e: Eleccion, mensaje: string, reintentar = true): Promise<RespuestaTutor> {
  const clave = claveDe(e);
  const id = datos().hilos[clave];
  const cuerpo = { plan: e.plan, ...(e.paso ? { paso: e.paso } : {}), ...(id ? { conversacion_id: id } : {}), mensaje };
  try {
    const r = await api<RespuestaTutor>('POST', '/tutor/mensaje', cuerpo, { timeout: 45000 });
    if (r?.conversacion_id) guardarDatos((d) => (d.hilos[clave] = r.conversacion_id));
    return r;
  } catch (err) {
    const x = comoError(err);
    if (x.status === 404 && id && reintentar) {
      guardarDatos((d) => delete d.hilos[clave]); // la conversación ya no existe: se abre otra para este paso
      return pedir(e, mensaje, false);
    }
    throw x;
  }
}

function bloquear(si: boolean) {
  dlg.querySelectorAll<HTMLButtonElement>('[data-atajo], .c-tutor__enviar').forEach((b) => (b.disabled = si));
  $('tutor-escribiendo').hidden = !si;
}

async function enviar(bruto: string, revisa = false) {
  const texto = bruto.trim().slice(0, 8000);
  if (!texto || enviando) return;
  const e = eleccion();
  if (!e) {
    aviso('Elige un plan.');
    $('tutor-plan').focus();
    return;
  }
  aviso(null);
  const ta = $('tutor-form').querySelector('textarea')!;
  if (revisa && nubeActiva() && hayEntregableLocal(e)) nota('El tutor ve lo que tienes guardado en tu cuenta para este paso.');
  anadir('alumno', texto);
  ta.value = '';
  ajustar(ta);
  enviando = true;
  bloquear(true);
  bajar();
  const clave = claveDe(e);
  try {
    const r = await pedir(e, texto);
    if (clave !== claveActual) return;
    anadir('tutor', r.respuesta || '');
    pintarContador(r.uso?.peticiones_hoy);
  } catch (err) {
    const x = comoError(err);
    if (x.status === 401) return; // la hoja vuelve a «entrar» con el aviso de sesión caducada
    nota(x.status === 429 ? MENSAJES.cuota_superada : x.message, true);
    if (x.status === 0 || x.status >= 500) {
      ta.value = texto; // para reintentar sin volver a escribir
      ajustar(ta);
    }
  } finally {
    enviando = false;
    bloquear(false);
    if (dlg.dataset.vista === 'chat') enfocar(ta);
  }
}

function ajustar(ta: HTMLTextAreaElement) {
  ta.style.height = 'auto';
  ta.style.height = `${Math.min(ta.scrollHeight, 160)}px`;
}

function iniciar() {
  iniciado = true;
  dlg.querySelectorAll<HTMLFormElement>('[data-js="entrar-form"]').forEach((f) => iniciarEntrarForm(f));
  dlg.querySelectorAll<HTMLFormElement>('[data-js="consentir-form"]').forEach((f) => iniciarConsentirForm(f, () => void decidir()));
  const form = $<HTMLFormElement>('tutor-form');
  const ta = form.querySelector('textarea')!;
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    void enviar(ta.value);
  });
  ta.addEventListener('input', () => ajustar(ta));
  ta.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
      ev.preventDefault();
      form.requestSubmit();
    }
  });
  dlg.querySelectorAll<HTMLButtonElement>('[data-atajo]').forEach((b) =>
    b.addEventListener('click', () => void enviar(b.textContent || '', b.dataset.atajo === 'revisa')),
  );
  $('tutor-reintentar').addEventListener('click', () => {
    // El botón se oculta mientras se comprueba: el foco pasa a «Cerrar» (dentro de la hoja) para no perderse.
    dlg.querySelector<HTMLElement>('[data-js="tutor-cerrar"]')?.focus();
    void decidir(null, true);
  });
  $<HTMLSelectElement>('tutor-plan').addEventListener('change', () => {
    aviso(null);
    void prepararChat();
  });
  window.addEventListener(EVENTO_CUENTA, (ev) => {
    if (!dlg.open) return;
    const motivo = (ev as CustomEvent).detail?.motivo;
    if (motivo === 'caducada') {
      claveActual = null;
      void decidir(MENSAJES.sesion_invalida);
    } else if (motivo !== 'perfil') void decidir();
  });
}

/** Punto de entrada desde tutor.ts cada vez que se abre la hoja. */
export function mostrar(d: HTMLDialogElement) {
  dlg = d;
  if (!iniciado) iniciar();
  void decidir();
}
