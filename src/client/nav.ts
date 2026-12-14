// Barra superior: «Más» (disclosure nativo <details>) y buscador desplegable en pantallas estrechas.
// «Más» se abre y cierra con Intro/Espacio (nativo); aquí se añade el cierre con Esc, al pulsar fuera o al sacar el foco.

function iniciarMas() {
  document.querySelectorAll<HTMLDetailsElement>('details[data-js="mas"]').forEach((d) => {
    const resumen = d.querySelector<HTMLElement>('summary')!;
    const cerrar = (devolverFoco: boolean) => {
      if (!d.open) return;
      d.open = false;
      if (devolverFoco) resumen.focus();
    };
    d.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && d.open) { ev.preventDefault(); ev.stopPropagation(); cerrar(true); }
    });
    document.addEventListener('click', (ev) => { if (!d.contains(ev.target as Node)) cerrar(false); });
    d.addEventListener('focusout', (ev) => {
      const destino = ev.relatedTarget as Node | null;
      if (destino && !d.contains(destino)) cerrar(false);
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
