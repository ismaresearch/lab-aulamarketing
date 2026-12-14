# Tutor y cuenta (cliente)

El lab sigue abierto y sin registro. La cuenta (enlace mágico por correo, solo +18) solo hace falta para el tutor y para
guardar el trabajo en la nube, siempre con consentimiento explícito, no premarcado y revocable.

## Archivos

| Archivo | Qué hace |
|---|---|
| `api.ts` | Cliente de `https://api.aulamarketing.digital/v1` (`api_url` en `src/config/site.json`). Bearer, errores `{error, mensaje}`, tiempo límite, sin cookies. Un 401 en ruta protegida borra la sesión y emite `lab:cuenta`. |
| `nube.ts` | Espejo opt-in del Estado local: con sesión **y** `consentimiento_rgpd`, cada `guardar()` de `estado.ts` se traduce en PUT/POST por apartado. Cola persistente con reintento. Sube todo lo local la primera vez que se activa para un alumno. No hidrata desde la nube. |
| `markdown.ts` | Markdown mínimo sin `innerHTML`: negrita, cursiva, listas, párrafos, código, enlaces solo http/https. |
| `tutor.ts` | Lanzador ligero (todas las páginas): abre y cierra el `<dialog>`, Esc, trampa de foco, devuelve el foco. |
| `tutor-hoja.ts` | Se descarga al abrir la hoja: vistas entrar / consentir / chat, hilos, historial, contador. |
| `acceso.ts` | Formulario «Entrar con tu correo» y casilla de consentimiento suelta. |
| `cuenta.ts` | Rótulo del enlace de cuenta, pie local y panel «Tu cuenta» de Mi progreso. Carga `nube.ts` en todas las páginas. |
| `entrar.ts` | Página `/entrar/`: canjea `#t=`, limpia el hash, registra el consentimiento, sube lo local y redirige. |

Componentes: `TutorPanel.astro`, `EntrarForm.astro` (cláusula y casillas literales; `modo="consentir"`), `CuentaPanel.astro`.
Estilos: `src/styles/tutor.css` (solo tokens; `--scrim`, `--color-on-primary-tint` y `--color-highlight` con valor de reserva).

## Ganchos que usa

- `[data-js="tutor-abrir"]` (botón Tutor de la barra y burbuja flotante `.c-burbuja` de `TutorPanel.astro`) y
  `[data-js="cuenta-enlace"]` (pasa de «Entrar» a «Mi cuenta»).
- `<body data-tutor-plan data-tutor-plan-titulo data-tutor-paso data-tutor-paso-n data-tutor-paso-titulo>` vía la prop
  `contextoTutor` de `Layout` (`paso` = `id_seccion`). Sin `data-tutor-plan`, la hoja ofrece un `<select>` con los 14 planes.
- `/mis-planes/`: `<section id="cuenta" data-js="cuenta-panel">` con `<CuentaPanel />` dentro y `[data-js="pie-local"]` (se oculta con sesión).
- `[data-js="entregable"]` (SaveDeliverable) para saber si el paso tiene entregable guardado («Revisa mi respuesta»).
- Montaje en `Layout`: `<TutorPanel />` y `<script>import '../client/tutor'; import '../client/cuenta';</script>`.

Si falta un gancho, el módulo correspondiente no hace nada.

## Contrato usado (ESPEC §7)

`POST /auth/solicitar-enlace {email, nombre?}` → 204 · `POST /auth/canjear {token}` → `{session_token, alumno}` (401 `enlace_caducado`,
400 `token_invalido`) · `GET /auth/yo` · `POST /auth/logout` · `DELETE /cuenta` · `PUT /perfil {consentimiento_rgpd, nombre?}` → `{alumno}` ·
`GET /estado` (descargar mis datos) · `PUT /proyecto {datos}` · `POST /progreso {plan, paso, hecho}` · `PUT /entregable {plan, paso, titulo?, contenido}` ·
`PUT /respuesta {prompt_id, texto}` · `PUT /prerrequisito {clave, hecho}` · `POST /tutor/mensaje {plan, paso?, conversacion_id?, mensaje}` ·
`GET /tutor/conversacion/{id}`. Estado y entregables usan los slugs del front (`plan.slug`, `paso.slug`); el tutor usa `paso` = `id_seccion`.

## Claves de localStorage (todas fuera del Estado versionado `lab-aulamarketing:v1`)

| Clave | Contenido |
|---|---|
| `lab-aulamarketing:sesion` | token de sesión (64 hex) |
| `lab-aulamarketing:cuenta` | copia del objeto `alumno` (correo y consentimiento) |
| `lab-aulamarketing:acceso` | lo aceptado al pedir el enlace: `{consentimiento, mayor18, fecha, volver, nombre?}`; se consume en `/entrar/` |
| `lab-aulamarketing:nube` | `{cola, subido_para}`: operaciones pendientes y alumno al que ya se subió todo |
| `lab-aulamarketing:tutor` | `{de, hilos: {"plan|id_seccion": conversacion_id}, uso: {fecha, n}}` |

«Cerrar sesión» y «Eliminar mi cuenta» borran `sesion`, `cuenta`, `tutor` y vacían `nube`. El Estado local no se toca.
«Borrar mis datos de este navegador» (`borrarTodo`) no se replica en la cuenta.

## Probar en local

CORS solo admite `https://lab.aulamarketing.digital`, así que en local la API se simula. No uses la API real con escrituras:
es producción y los enlaces llegan a correos reales.

```
npm run build
python3 /home/claude/tools/test_tutor.py dist 4402 /tmp/capturas-tutor
```

El script sirve `dist/`, responde todas las rutas `https://api.aulamarketing.digital/v1/*` con `page.route` (y aborta cualquier
otra petición externa), recorre entrada, `/entrar/`, subida, chat, Markdown, 429, 401, 5xx, enlace caducado, fuera de plan,
consentimiento y «Tu cuenta», y guarda capturas de escritorio (1440×900) y móvil (390×844).
