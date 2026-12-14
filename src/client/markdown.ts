// Markdown mínimo y SEGURO para las respuestas del tutor.
// No usa innerHTML: todo el texto entra con createTextNode, así que cualquier HTML del modelo se ve como texto.
// Bloques: párrafos (saltos de línea → <br>), listas con viñeta y numeradas, títulos (#) como párrafo en negrita,
// bloques de código ``` como <pre><code>. En línea: **negrita**, *cursiva*, `código`,
// [texto](url) solo si la url es http/https (target="_blank", rel="noopener noreferrer"); si no, queda el texto.

// Tiras de comillas invertidas de 1 a 3 (evita coste explosivo con tiras largas) y URLs con paréntesis equilibrados de un nivel.
const INLINE = /(`{1,3})([\s\S]*?[^`])\1(?!`)|\*\*(?=\S)([\s\S]*?\S)\*\*|\[([^\]\n]+)\]\(\s*<?([^()\s>]+(?:\([^()\s]*\)[^()\s>]*)*)>?(?:\s+"[^"]*")?\s*\)|\*(?=[^\s*])([^*\n]*?[^\s*])\*/g;

function urlSegura(u: string): string | null {
  try {
    const url = new URL(u);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

function enLinea(texto: string, destino: Node) {
  let ultimo = 0;
  const re = new RegExp(INLINE.source, 'g'); // una por llamada: la recursión no debe tocar el lastIndex de fuera
  const partes: { i: number; f: number; nodo: Node }[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(texto))) {
    let nodo: Node;
    if (m[1] !== undefined) {
      nodo = document.createElement('code');
      nodo.textContent = m[2].replace(/^ (.*) $/, '$1');
    } else if (m[3] !== undefined) {
      nodo = document.createElement('strong');
      enLinea(m[3], nodo);
    } else if (m[4] !== undefined) {
      const href = urlSegura(m[5]);
      if (href) {
        const a = document.createElement('a');
        a.setAttribute('href', href);
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener noreferrer');
        enLinea(m[4], a);
        nodo = a;
      } else {
        nodo = document.createElement('span');
        enLinea(m[4], nodo);
      }
    } else {
      nodo = document.createElement('em');
      enLinea(m[6], nodo);
    }
    partes.push({ i: m.index, f: m.index + m[0].length, nodo });
  }
  for (const p of partes) {
    if (p.i > ultimo) destino.appendChild(document.createTextNode(texto.slice(ultimo, p.i)));
    destino.appendChild(p.nodo);
    ultimo = p.f;
  }
  if (ultimo < texto.length) destino.appendChild(document.createTextNode(texto.slice(ultimo)));
}

/** Añade líneas a un elemento separándolas con <br>. */
function lineas(ls: string[], el: HTMLElement) {
  ls.forEach((l, i) => {
    if (i) el.appendChild(document.createElement('br'));
    enLinea(l, el);
  });
}

export function renderizarMarkdown(md: string): DocumentFragment {
  const frag = document.createDocumentFragment();
  const filas = String(md ?? '').replace(/\r\n?/g, '\n').split('\n');
  let parrafo: string[] = [];
  let lista: HTMLOListElement | HTMLUListElement | null = null;
  let item: HTMLLIElement | null = null;

  const cerrarParrafo = () => {
    if (!parrafo.length) return;
    const p = document.createElement('p');
    lineas(parrafo, p);
    frag.appendChild(p);
    parrafo = [];
  };
  const cerrarLista = () => {
    lista = null;
    item = null;
  };

  for (let i = 0; i < filas.length; i++) {
    const fila = filas[i];
    const valla = fila.match(/^\s*(```|~~~)/);
    if (valla) {
      cerrarParrafo();
      cerrarLista();
      const codigo: string[] = [];
      i++;
      while (i < filas.length && !filas[i].trim().startsWith(valla[1])) codigo.push(filas[i++]);
      const pre = document.createElement('pre');
      const c = document.createElement('code');
      c.textContent = codigo.join('\n');
      pre.appendChild(c);
      frag.appendChild(pre);
      continue;
    }
    if (!fila.trim()) {
      cerrarParrafo();
      cerrarLista();
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(fila)) {
      cerrarParrafo();
      cerrarLista();
      continue; // separador horizontal: se omite
    }
    const titulo = fila.match(/^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/);
    if (titulo) {
      cerrarParrafo();
      cerrarLista();
      const p = document.createElement('p');
      const s = document.createElement('strong');
      enLinea(titulo[1], s);
      p.appendChild(s);
      frag.appendChild(p);
      continue;
    }
    const vineta = fila.match(/^\s*[-*+•]\s+(.*)$/);
    const numero = fila.match(/^\s*(\d{1,4})[.)]\s+(.*)$/);
    if (vineta || numero) {
      cerrarParrafo();
      const tipo = numero ? 'OL' : 'UL';
      if (!lista || lista.tagName !== tipo) {
        lista = document.createElement(numero ? 'ol' : 'ul');
        if (numero && numero[1] !== '1') lista.setAttribute('start', String(Number(numero[1])));
        frag.appendChild(lista);
      }
      item = document.createElement('li');
      enLinea((numero ? numero[2] : vineta![1]).trim(), item);
      lista.appendChild(item);
      continue;
    }
    if (item && /^\s+\S/.test(fila)) {
      // continuación de un elemento de lista
      item.appendChild(document.createElement('br'));
      enLinea(fila.trim(), item);
      continue;
    }
    cerrarLista();
    parrafo.push(fila.replace(/^\s*>\s?/, '').trim());
  }
  cerrarParrafo();
  return frag;
}
