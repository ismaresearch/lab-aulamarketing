// Barra superior: panel «+» / «Más ▾» y buscador desplegable del escritorio estrecho (1024–1199 px).
// El panel es un popover nativo (abre y cierra sin JS; Esc y clic fuera lo cierran). Aquí se añade:
// aria-expanded en el botón, posición bajo el botón, foco al primer elemento al abrir (salvo apertura táctil,
// para no sacar el teclado del móvil por sorpresa: el foco va al propio panel), cierre al sacar el foco del panel
// y vuelta del foco al botón al cerrar. En navegadores sin Popover API se hace lo mismo a mano (data-abierto).

const ENFOCABLES = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled])';
const escritorio = () => window.matchMedia('(min-width: 1024px)').matches;

function iniciarMas() {
  document.querySelectorAll<HTMLElement>('[data-js="mas"]').forEach((caja) => {
    const btn = caja.querySelector<HTMLButtonElement>('[data-js="mas-abrir"]');
    const panel = btn && document.getElementById(btn.getAttribute('aria-controls') || '');
    if (!btn || !panel) return;
    const nativo = typeof panel.showPopover === 'function';
    let puntero = '';
    btn.addEventListener('pointerdown', (ev) => (puntero = ev.pointerType));
    btn.addEventListener('keydown', () => (puntero = 'teclado'));

    const abierto = () => (nativo ? panel.matches(':popover-open') : panel.dataset.abierto === 'true');
    const colocar = () => {
      const r = btn.getBoundingClientRect();
      panel.style.top = `${Math.round(r.bottom + 6)}px`;
      // escritorio: alineado con el borde derecho del botón; móvil: con el margen derecho de la barra (CSS)
      panel.style.right = escritorio() ? `${Math.max(12, Math.round(document.documentElement.clientWidth - r.right))}px` : '';
    };
    const alAbrir = () => {
      btn.setAttribute('aria-expanded', 'true');
      const primero = [...panel.querySelectorAll<HTMLElement>(ENFOCABLES)].find((el) => el.getClientRects().length > 0);
      if (puntero === 'touch' || !primero) panel.focus({ preventScroll: true });
      else primero.focus({ preventScroll: true });
    };
    const alCerrar = () => {
      btn.setAttribute('aria-expanded', 'false');
      const a = document.activeElement;
      // Esc o cierre desde dentro: el foco vuelve al botón (con clic fuera, el foco se queda donde se pulsó)
      if (!a || a === document.body || panel.contains(a)) btn.focus({ preventScroll: true });
    };
    const cerrar = () => {
      if (!abierto()) return;
      if (nativo) panel.hidePopover();
      else {
        panel.dataset.abierto = 'false';
        alCerrar();
      }
    };

    if (nativo) {
      panel.addEventListener('beforetoggle', (ev) => {
        if ((ev as ToggleEvent).newState === 'open') colocar();
      });
      panel.addEventListener('toggle', (ev) => ((ev as ToggleEvent).newState === 'open' ? alAbrir() : alCerrar()));
    } else {
      // Reserva sin Popover API: mismo comportamiento con un atributo.
      btn.addEventListener('click', () => {
        if (abierto()) return cerrar();
        colocar();
        panel.dataset.abierto = 'true';
        alAbrir();
      });
      panel.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape') {
          ev.preventDefault();
          panel.dataset.abierto = 'false';
          alCerrar();
          btn.focus();
        }
      });
      document.addEventListener('click', (ev) => {
        const t = ev.target as Node;
        if (abierto() && !panel.contains(t) && !btn.contains(t)) cerrar();
      });
    }
    // Si el foco sale del panel (Tab más allá del último elemento), se cierra.
    panel.addEventListener('focusout', (ev) => {
      const destino = ev.relatedTarget as Node | null;
      if (destino && !panel.contains(destino) && destino !== btn) cerrar();
    });
    window.addEventListener('resize', () => {
      if (abierto()) colocar();
    });
  });
}

function iniciarBuscador() {
  const btn = document.querySelector<HTMLButtonElement>('[data-js="buscar-abrir"]');
  const form = btn && document.getElementById(btn.getAttribute('aria-controls') || '');
  if (!btn || !form) return;
  const input = form.querySelector<HTMLInputElement>('input');
  const poner = (abierto: boolean) => {
    btn.setAttribute('aria-expanded', String(abierto));
    form.dataset.abierto = String(abierto);
    if (abierto) input?.focus();
  };
  btn.addEventListener('click', () => poner(btn.getAttribute('aria-expanded') !== 'true'));
  form.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && form.dataset.abierto === 'true') { poner(false); btn.focus(); }
  });
  document.addEventListener('click', (ev) => {
    const t = ev.target as Node;
    if (form.dataset.abierto === 'true' && !form.contains(t) && !btn.contains(t)) poner(false);
  });
}

iniciarMas();
iniciarBuscador();
