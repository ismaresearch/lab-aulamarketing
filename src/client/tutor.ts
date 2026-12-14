// Lanzador del tutor (ligero, en todas las páginas): abre y cierra la hoja <dialog id="tutor">.
// Esc cierra (evento cancel del diálogo), foco atrapado con Tab/Mayús+Tab, clic en el velo cierra,
// y el foco vuelve al botón que la abrió. El resto (formularios, chat, Markdown, API) se carga
// la primera vez que se abre: import('./tutor-hoja') → trozo aparte que no penaliza el LCP.
const dlg = document.querySelector<HTMLDialogElement>('dialog[data-js="tutor"]');
const lanzadores = () => [...document.querySelectorAll<HTMLElement>('[data-js="tutor-abrir"]')];
let origen: HTMLElement | null = null;
let hoja: Promise<typeof import('./tutor-hoja')> | null = null;

const ENFOCABLES = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
function enfocables(): HTMLElement[] {
  if (!dlg) return [];
  return [...dlg.querySelectorAll<HTMLElement>(ENFOCABLES)].filter((el) => !el.closest('[hidden]') && el.getClientRects().length > 0);
}

function marcar(abierta: boolean) {
  lanzadores().forEach((b) => b.setAttribute('aria-expanded', String(abierta)));
  document.documentElement.classList.toggle('tutor-abierto', abierta);
}

async function abrir(desde?: HTMLElement | null) {
  if (!dlg || dlg.open) return;
  origen = desde || (document.activeElement as HTMLElement | null);
  if (typeof dlg.showModal === 'function') dlg.showModal();
  else dlg.setAttribute('open', '');
  marcar(true);
  dlg.querySelector<HTMLElement>('[data-js="tutor-cerrar"]')?.focus();
  try {
    hoja ||= import('./tutor-hoja');
    (await hoja).mostrar(dlg);
  } catch {
    hoja = null;
    const aviso = dlg.querySelector<HTMLElement>('[data-js="tutor-aviso"]');
    if (aviso) {
      aviso.textContent = 'No hemos podido cargar el tutor. Revisa tu conexión y vuelve a abrirlo.';
      aviso.hidden = false;
    }
  }
}

export function cerrarTutor() {
  if (!dlg?.open) return;
  if (typeof dlg.close === 'function') dlg.close();
  else {
    dlg.removeAttribute('open');
    dlg.dispatchEvent(new Event('close'));
  }
}

if (dlg) {
  lanzadores().forEach((b) => {
    b.setAttribute('aria-haspopup', 'dialog');
    b.setAttribute('aria-controls', dlg.id || 'tutor');
    b.setAttribute('aria-expanded', 'false');
    b.addEventListener('click', () => void abrir(b));
  });
  dlg.querySelector('[data-js="tutor-cerrar"]')?.addEventListener('click', cerrarTutor);
  dlg.addEventListener('close', () => {
    marcar(false);
    const volver = origen && origen.isConnected ? origen : lanzadores()[0];
    origen = null;
    volver?.focus();
  });
  // Clic en el velo (::backdrop cuenta como el propio <dialog>; la hoja ocupa su interior)
  dlg.addEventListener('click', (ev) => {
    if (ev.target === dlg) cerrarTutor();
  });
  dlg.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      cerrarTutor();
      return;
    }
    if (ev.key !== 'Tab') return;
    const els = enfocables();
    if (!els.length) return;
    const primero = els[0];
    const ultimo = els[els.length - 1];
    const activo = document.activeElement as HTMLElement | null;
    if (ev.shiftKey && (activo === primero || !dlg.contains(activo))) {
      ev.preventDefault();
      ultimo.focus();
    } else if (!ev.shiftKey && (activo === ultimo || !dlg.contains(activo))) {
      ev.preventDefault();
      primero.focus();
    }
  });
}
