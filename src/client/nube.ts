// Guardado en la cuenta: espejo opt-in del Estado local (ESPEC §7.3).
// - Solo con sesión Y consentimiento_rgpd = true. Sin eso no sale nada del navegador.
// - Cada guardar() de estado.ts se compara con una instantánea y se traduce en operaciones por apartado:
//   proyecto → PUT /proyecto (solo claves cambiadas; null borra) · progreso → POST /progreso
//   entregables → PUT /entregable ("" borra) · respuestas → PUT /respuesta ("" borra) · prerrequisitos → PUT /prerrequisito
// - Cola persistente (lab-aulamarketing:nube) con fusión por destino y reintento suave; nunca bloquea la interfaz.
// - Al activarse por primera vez para un alumno (entrada o consentimiento), sube todo lo local.
// - No hidrata ni fusiona desde la nube (multi-dispositivo no decidido). «Borrar mis datos de este navegador»
//   (borrarTodo) no se replica: la cuenta se elimina desde «Mi progreso».
import { leer, suscribir, type Estado } from './estado';
import { api, comoError, haySesion, alumnoGuardado, leerLocal, escribirLocal, refrescarAlumno, EVENTO_CUENTA } from './api';

export const CLAVE_NUBE = 'lab-aulamarketing:nube';
export type EstadoNube = 'inactiva' | 'pendiente' | 'guardado' | 'error';

interface Op { k: string; m: 'PUT' | 'POST'; r: string; c: Record<string, unknown> }
interface Persistido { cola: Op[]; subido_para: number | null }

const clonar = (e: Estado): Estado => JSON.parse(JSON.stringify(e));
const VACIO = { proyecto: {}, respuestas: {}, entregables: {}, progreso: {}, prerrequisitos: {} } as unknown as Estado;

let base: Estado = clonar(leer());
let p: Persistido = (() => {
  const x = leerLocal<Partial<Persistido>>(CLAVE_NUBE, {});
  return { cola: Array.isArray(x.cola) ? x.cola : [], subido_para: typeof x.subido_para === 'number' ? x.subido_para : null };
})();
let enVuelo: Op | null = null;
let corriendo = false;
let fallo = false;
let intentos = 0;
let reintento: number | undefined;
const oyentes = new Set<(e: EstadoNube) => void>();
const esperas = new Set<() => void>();

export function nubeActiva(): boolean {
  const a = alumnoGuardado();
  return haySesion() && !!a && a.consentimiento_rgpd === true;
}
export function estadoNube(): EstadoNube {
  if (!nubeActiva()) return 'inactiva';
  if (fallo) return 'error';
  return p.cola.length || corriendo ? 'pendiente' : 'guardado';
}
export function observarNube(fn: (e: EstadoNube) => void) {
  oyentes.add(fn);
  fn(estadoNube());
  return () => oyentes.delete(fn);
}
function notificar() {
  const e = estadoNube();
  oyentes.forEach((f) => f(e));
  if (e !== 'pendiente') {
    esperas.forEach((f) => f());
    esperas.clear();
  }
}
function persistir() {
  escribirLocal(CLAVE_NUBE, p);
}

// ---------- diferencias ----------
const claves = (...objs: (object | undefined)[]) => [...new Set(objs.flatMap((o) => Object.keys(o || {})))];

function diferencias(a: Estado, b: Estado): Op[] {
  const ops: Op[] = [];
  const datos: Record<string, string | null> = {};
  for (const k of claves(a.proyecto, b.proyecto)) {
    const va = String(a.proyecto?.[k] ?? '');
    const vb = String(b.proyecto?.[k] ?? '');
    if (va !== vb) datos[k] = vb === '' ? null : vb;
  }
  if (Object.keys(datos).length) ops.push({ k: 'proyecto', m: 'PUT', r: '/proyecto', c: { datos } });

  for (const plan of claves(a.entregables, b.entregables)) {
    for (const paso of claves(a.entregables?.[plan], b.entregables?.[plan])) {
      const ea = a.entregables?.[plan]?.[paso];
      const eb = b.entregables?.[plan]?.[paso];
      const ca = ea?.contenido ?? '';
      const cb = eb?.contenido ?? '';
      if (ca === cb && (!cb || (ea?.titulo ?? '') === (eb?.titulo ?? ''))) continue;
      ops.push({ k: `entregable|${plan}|${paso}`, m: 'PUT', r: '/entregable', c: { plan, paso, ...(cb && eb?.titulo ? { titulo: eb.titulo } : {}), contenido: cb } });
    }
  }
  for (const id of claves(a.respuestas, b.respuestas)) {
    const ta = a.respuestas?.[id]?.texto ?? '';
    const tb = b.respuestas?.[id]?.texto ?? '';
    if (ta !== tb) ops.push({ k: `respuesta|${id}`, m: 'PUT', r: '/respuesta', c: { prompt_id: id, texto: tb } });
  }
  for (const plan of claves(a.progreso, b.progreso)) {
    for (const paso of claves(a.progreso?.[plan], b.progreso?.[plan])) {
      const ha = !!a.progreso?.[plan]?.[paso];
      const hb = !!b.progreso?.[plan]?.[paso];
      if (ha !== hb) ops.push({ k: `progreso|${plan}|${paso}`, m: 'POST', r: '/progreso', c: { plan, paso, hecho: hb } });
    }
  }
  for (const clave of claves(a.prerrequisitos, b.prerrequisitos)) {
    const ha = !!a.prerrequisitos?.[clave];
    const hb = !!b.prerrequisitos?.[clave];
    if (ha !== hb) ops.push({ k: `prerrequisito|${clave}`, m: 'PUT', r: '/prerrequisito', c: { clave, hecho: hb } });
  }
  return ops;
}

// ---------- cola ----------
function encolar(ops: Op[]) {
  for (const op of ops) {
    const i = p.cola.findIndex((x) => x.k === op.k && x !== enVuelo);
    if (i < 0) p.cola.push(op);
    else if (op.k === 'proyecto') p.cola[i] = { ...op, c: { datos: { ...(p.cola[i].c.datos as object), ...(op.c.datos as object) } } };
    else p.cola[i] = op;
  }
  persistir();
}

function quitar(op: Op) {
  const i = p.cola.indexOf(op); // la cola puede haberse vaciado mientras la petición estaba en vuelo
  if (i >= 0) p.cola.splice(i, 1);
  persistir();
}

function programarReintento() {
  window.clearTimeout(reintento);
  const espera = Math.min(60000, 2000 * 2 ** Math.max(0, intentos - 1));
  reintento = window.setTimeout(() => void procesar(), espera);
}

export async function procesar(): Promise<void> {
  if (corriendo || !nubeActiva()) {
    notificar();
    return;
  }
  window.clearTimeout(reintento);
  corriendo = true;
  notificar();
  // El servidor es quien dice si hay consentimiento (puede haberse retirado en otro navegador).
  try {
    await refrescarAlumno();
  } catch {
    corriendo = false;
    fallo = true;
    notificar();
    reintento = window.setTimeout(() => void procesar(), 30000);
    return;
  }
  while (p.cola.length && nubeActiva()) {
    const op = p.cola[0];
    enVuelo = op;
    try {
      await api(op.m, op.r, op.c);
      fallo = false;
      intentos = 0;
      quitar(op);
    } catch (e) {
      const err = comoError(e);
      if (err.status === 401) break; // api.ts ya ha cerrado la sesión; el aviso de cuenta vacía la cola
      if (err.status === 0 || err.status === 429 || err.status >= 500) {
        fallo = true;
        intentos++;
        programarReintento();
        break;
      }
      // 4xx de validación: reintentar no lo arregla; se descarta para no bloquear el resto.
      fallo = true;
      quitar(op);
    } finally {
      enVuelo = null;
    }
  }
  corriendo = false;
  notificar();
}

/** Sube todo el Estado local (primera vez que se activa el guardado en la cuenta para este alumno). */
export function subirTodo() {
  const a = alumnoGuardado();
  if (!nubeActiva() || !a) return;
  base = clonar(leer());
  encolar(diferencias(VACIO, base));
  p.subido_para = a.id;
  persistir();
  void procesar();
}

/** Espera a que la cola se vacíe (o falle) con un tope de tiempo. true si quedó todo guardado. */
export function esperarNube(ms = 15000): Promise<boolean> {
  return new Promise((resolve) => {
    if (estadoNube() !== 'pendiente') return resolve(estadoNube() === 'guardado');
    const t = window.setTimeout(() => {
      esperas.delete(fin);
      resolve(false);
    }, ms);
    const fin = () => {
      window.clearTimeout(t);
      resolve(estadoNube() === 'guardado');
    };
    esperas.add(fin);
  });
}

/** Deja de sincronizar y olvida lo pendiente (cierre de sesión, consentimiento retirado, cuenta eliminada). */
export function detenerNube() {
  window.clearTimeout(reintento);
  p = { cola: [], subido_para: null };
  fallo = false;
  intentos = 0;
  persistir();
  notificar();
}

function revisar() {
  if (!nubeActiva()) {
    if (p.cola.length || p.subido_para !== null) detenerNube();
    else notificar();
    return;
  }
  const a = alumnoGuardado()!;
  if (p.subido_para !== a.id) subirTodo();
  else if (p.cola.length) void procesar();
  else notificar();
}

// ---------- enganche ----------
suscribir((e) => {
  const anterior = base;
  base = clonar(e);
  if (!nubeActiva()) return;
  if (e.actualizado === null) return; // borrarTodo(): vaciado local, no se replica
  const ops = diferencias(anterior, base);
  if (!ops.length) return;
  encolar(ops);
  void procesar();
});
window.addEventListener(EVENTO_CUENTA, revisar);
window.addEventListener('online', () => void procesar());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && p.cola.length) void procesar();
});
revisar();
