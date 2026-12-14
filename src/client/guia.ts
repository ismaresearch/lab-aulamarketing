// «Modo guiado / Ver el plan completo» (preferencia de interfaz, fuera del Estado versionado).
// - Plan: guiado = «Sobre este plan» plegado; completo = desplegado.
// - Paso: guiado = una fase cada vez (1 ¿Qué debo saber? · 2 ¿Qué puedo hacer? · 3 Guardar en mi proyecto) con indicador
//   y «Continuar»; completo = las tres fases seguidas. Cambiar de fase lleva el foco al título de la fase y lo anuncia.
// Ganchos: data-js="guia" (conmutador) · "sobre-plan" · "fases" (+ "ir-fase", "fase-seguir", data-fase).
import { CLAVE_UI, type Guia } from '../lib/ui';

const html = document.documentElement;
const actual = (): Guia => (html.dataset.guia === 'guiado' ? 'guiado' : 'completo');

function recordar(g: Guia) {
  try {
    const u = JSON.parse(localStorage.getItem(CLAVE_UI) || '{}');
    localStorage.setItem(CLAVE_UI, JSON.stringify({ ...u, guia: g }));
  } catch { /* sin almacenamiento: vale para esta página */ }
}

function anunciar(msg: string) {
  const live = document.getElementById('anuncios');
  if (!live) return;
  live.textContent = '';
  window.setTimeout(() => (live.textContent = msg), 30);
}

const fases = document.querySelector<HTMLElement>('[data-js="fases"]');
const secciones = fases ? [...fases.querySelectorAll<HTMLElement>('[data-fase-sec]')] : [];
const total = secciones.length;

function pintarFase(n: number) {
  if (!fases) return;
  fases.dataset.actual = String(n);
  fases.querySelectorAll<HTMLElement>('[data-js="ir-fase"]').forEach((a) => {
    if (Number(a.dataset.fase) === n) a.setAttribute('aria-current', 'step');
    else a.removeAttribute('aria-current');
  });
}

function irAFase(n: number, mover = true) {
  if (!fases || n < 1 || n > total) return;
  pintarFase(n);
  if (!mover) return;
  const sec = secciones[n - 1];
  const t = sec.querySelector<HTMLElement>('[data-js="fase-titulo"]');
  if (actual() === 'guiado') fases.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  else sec.scrollIntoView({ block: 'start' });
  t?.focus({ preventScroll: true });
  anunciar(`Fase ${n} de ${total}: ${t?.dataset.nombre || t?.textContent?.trim() || ''}`);
}

function aplicar(g: Guia, inicial = false) {
  html.dataset.guia = g;
  document.querySelectorAll<HTMLElement>('[data-js="guia"] button[data-guia]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.guia === g)));
  // al cargar, el script en línea de la página ya ha abierto o plegado «Sobre este plan» (respetando el ancla de la URL)
  const sobre = document.querySelector<HTMLDetailsElement>('[data-js="sobre-plan"]');
  if (sobre && !inicial) sobre.open = g === 'completo';
}

// fase inicial: la que contenga el ancla de la URL (p. ej. #prompt-…, #fase-2); si no, la 1
function faseDeAncla(): number {
  const h = location.hash.slice(1);
  if (!h || !fases) return 1;
  const el = document.getElementById(decodeURIComponent(h));
  const sec = el?.closest<HTMLElement>('[data-fase-sec]');
  return sec ? Number(sec.dataset.faseSec) : 1;
}

document.querySelectorAll<HTMLElement>('[data-js="guia"]').forEach((grupo) => {
  grupo.addEventListener('click', (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLButtonElement>('button[data-guia]');
    if (!b) return;
    const g: Guia = b.dataset.guia === 'completo' ? 'completo' : 'guiado';
    if (g === actual()) return;
    aplicar(g);
    recordar(g);
    anunciar(g === 'guiado' ? 'Modo guiado: una fase cada vez' : 'Vista completa: todo el contenido del paso a la vista');
  });
});

if (fases) {
  const inicial = faseDeAncla();
  pintarFase(inicial);
  // el navegador no puede saltar a un ancla que estaba oculta: se repite el salto al mostrar su fase
  if (inicial > 1 && actual() === 'guiado') {
    const destino = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    requestAnimationFrame(() => destino?.scrollIntoView({ block: 'start' }));
  }
  fases.addEventListener('click', (ev) => {
    const a = (ev.target as HTMLElement).closest<HTMLElement>('[data-js="ir-fase"], [data-js="fase-seguir"]');
    if (!a) return;
    ev.preventDefault();
    irAFase(Number(a.dataset.fase));
    history.replaceState(null, '', `#fase-${a.dataset.fase}`);
  });
  window.addEventListener('hashchange', () => { const n = faseDeAncla(); if (n !== Number(fases.dataset.actual)) pintarFase(n); });
}

aplicar(actual(), true);
