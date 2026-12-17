# DOM & CSS Studio · cambios de la etapa 4

Toda la interfaz está ahora en inglés (los comentarios del código siguen en español).

## Puesta en marcha

```bash
npm install     # express no estaba instalado en el entorno de pruebas
npm start       # http://localhost:3000
```

Estructura esperada: `server.js`, `package.json`, `projects/`, `public/index.html`,
`public/styles.css`, `public/js/*.js`.

---

## 1. Deshacer con Ctrl + Z

Nuevo módulo `public/js/history.js` (instantáneas del proyecto) y un único punto de
entrada en `app.js`: `commitChange(coalesceKey)`, que registra el paso y programa el
autoguardado. No se ha añadido ningún botón ni se ha tocado ningún otro control.

- El historial guarda hasta 80 pasos.
- Moverse por el árbol **no** gasta pasos: la firma que decide si hay cambio ignora
  la selección, los nodos desplegados y la clase o el estado que se está editando.
- Escribir un texto o arrastrar un deslizador se agrupa en un solo paso
  (`coalesceKey`, 600 ms); los valores intermedios de un deslizador no entran.
- Dentro de un campo de texto manda el deshacer nativo del navegador; con un diálogo
  abierto el atajo no actúa.
- Deshacer también revierte abrir un proyecto o pulsar «New».

## 2. Arrastrar y soltar

Nuevo `public/js/dragState.js` (nodo arrastrado + cálculo de la posición de soltado) y
`moveNodeToTarget(nodeId, targetId, position)` en `state.js`.

- Funciona **en el árbol y en el lienzo**, e incluso del árbol al lienzo y al revés.
- El centro del elemento lo mete **dentro**; los bordes lo colocan **antes** o
  **después**. Marcas visuales para las tres posiciones.
- Un elemento no puede soltarse dentro de sí mismo ni de sus descendientes.
- Si el destino no admite hijos (`img`, `hr`, campos), «dentro» pasa a «después».
- Los botones ↑ ↓ del árbol siguen funcionando igual.

## 3. Fondo blanco por defecto

Todos los presets de `nodeFactory.js` nacen con `background-color: #ffffff`
(section, div, article, form, span, button…). El botón lleva además borde gris y texto
oscuro para que siga siendo visible sobre blanco. Única excepción: `<hr>`, donde el
color de fondo **es** la línea del separador. El lienzo también se pinta en blanco.

## 4. Sin restricciones de estructura

Se han retirado `children`, `requiresAncestor` y `forbiddenAncestors` del catálogo:

- Ya no hace falta empezar por una `<section>`: cualquier elemento puede ir en el
  `<body>` o dentro de cualquier otro que admita hijos.
- `resolveInsertion` solo decide dónde cae (dentro del seleccionado o detrás si es un
  elemento vacío); los botones de «Add elements» no se atenúan.
- Al abrir un proyecto ya **no** se agrupan en secciones los elementos suel­tos del
  `<body>`, y el guardado ya no avisa de anidamientos «no permitidos».

## 5. Anchos y vista en distintos tamaños

En `styles.css` (sección «Etapa 4»):

- Los paneles pueden encogerse (`min-width: 0`), y a partir de 1360 px se estrechan.
- Por debajo de 1080 px se convierten en **cajones superpuestos** sobre el lienzo, con
  las mismas transiciones de los botones «Hide/Show»; al arrancar en una ventana
  estrecha los dos empiezan ocultos. Así el lienzo nunca pierde ancho útil.
- La barra superior se desplaza en horizontal en vez de desbordar y la del lienzo
  envuelve. El resumen del diálogo de guardado pasa a 3 y 2 columnas.
- `.canvas-viewport` ya no fuerza 320 px mínimos: la vista de móvil (375) se respeta.

## 6. Móvil: apilado por defecto y mejor aprovechamiento del ancho

- `breakpoints.js`: el breakpoint `sm` (480 px) se marca con `stacksByDefault`.
- `cssModifier.js` → `applyMobileStackingDefaults()`: en ese ancho, una rejilla de
  más de una columna baja a una sola y un `flex` en fila pasa a columna (con
  `align-items: stretch`). Se aplica al lienzo, al CSS compilado y a las clases
  exportadas, así que **lo que se ve es lo que se guarda**.
  Si editas el ancho de móvil a mano, tu valor manda.
- El resumen por anchos del inspector («Desktop 3 · Tablet 2 · Mobile 1») ya refleja
  el apilado real.
- Espaciado por defecto más compacto en pantallas pequeñas: `body` 24/16 → 20/14 →
  16/12 px, y section, div, article, form y los títulos (h1 40 → 34 → 28 px) traen sus
  propios ajustes por ancho.

## 7. «Save JSON» en el servidor

- `server.js`: `POST /api/projects` guarda el JSON en `projects/` validando el nombre
  (sin rutas, solo `[a-z0-9._-]`, siempre `.json`) y el formato del documento.
  Añadidos también `GET /api/projects` (listado) y `GET /api/projects/:file`.
- `saveDialog.js`: el panel es el mismo (resumen, clases en desuso, avisos, vista
  previa de JSON y CSS compilado), pero el botón ya no descarga: envía el proyecto y
  avisa con la ruta final («Saved to projects/…»). Se conserva «Copy».
- Ya no existe la descarga en el navegador; el botón de la barra superior se llama
  «Save JSON» (Ctrl+S).

## 8. Traducción

`index.html` (`lang="en"`), catálogo de elementos, presets de texto, inspector,
controles, panel de comportamientos, avisos, confirmaciones, diálogo de guardado,
nombres por defecto («Untitled project», «Home», «Page 2»), las etiquetas de los
breakpoints y los textos descriptivos (`conventions`) del JSON exportado.

---

## Comprobado

18 pruebas de lógica sobre los módulos sin DOM: inserción libre, presets en blanco,
apilado en móvil (y su anulación manual), CSS compilado con sus media queries,
arrastrar y soltar (dentro/antes/después, ciclos, elementos vacíos), deshacer
(incluido el no gastar pasos con la selección y el agrupado al escribir) y el viaje
completo exportar → importar. El saneado del nombre de archivo del servidor se probó
aparte con rutas tipo `../../etc/passwd`.

---

# Etapa 5 · la aplicación se divide en herramientas

La aplicación ya no arranca en el editor: arranca en un panel general con un menú
lateral, y cada entrada del menú es una herramienta independiente con su propio
documento JSON.

## Arquitectura

```
public/
  index.html            armazón (menú lateral + barra de herramienta + panel)
  shell.css             armazón, Home y Pages
  styles.css            editor de cuerpo (Appearance)
  js/
    main.js             registra documentos y herramientas, carga y arranca
    core/               modelo y formato compartidos
      store.js          estado del proyecto (páginas, cuerpos, clases)
      documents.js      registro de documentos + marcas de cambios sin guardar
      workspace.js      cargar del servidor, guardar un documento, copia local
      api.js            cliente de /api/documents
      dom.js            el(), avisos y diálogo para pedir datos
      nodeFactory.js · cssModifier.js · breakpoints.js
      specialElements.js · behaviors.js · behaviorRuntime.js
    shell/shell.js      menú, ciclo de vida de las herramientas, Ctrl+S / Ctrl+Z
    tools/
      home/index.js     presentación y estado
      pages/index.js    gestión de páginas      -> site.json
      pages/siteDocument.js
      appearance/       editor del body          -> body.json
        index.js, template.js, canvas.js, treePanel.js, styleInspector.js,
        styleControls.js, behaviorPanel.js, history.js, dragState.js,
        saveDialog.js, bodyDocument.js
```

Una herramienta es un objeto con este contrato, y nada más:

```js
{ id, label, title, description, documentKind, saveLabel,
  mount(container, { navigate }), activate(), deactivate?(), save?(), undo?() }
```

El armazón las monta, las muestra y les pide guardar; no sabe qué hay dentro.
Añadir Header o Footer serán tres líneas en `main.js` (registrar su documento,
importar la herramienta, registrarla) más su carpeta en `tools/`.

## El contrato: un archivo por herramienta

En `projects/` del servidor, con nombres fijos:

| Documento | Archivo | Dueña | Contenido |
|---|---|---|---|
| `site` | `site.json` | Pages | nombre del proyecto y lista de páginas (`id`, `name`, `slug`, `title`, `description`, `order`) |
| `body` | `body.json` | Appearance | cuerpos de cada página, clases, comportamientos y CSS compilado |
| `header` / `footer` | pendientes | — | reservados; el servidor ya acepta su `kind` |

- **`id` es la identidad de una página.** Todos los demás documentos la
  referencian por `id`; el `slug` solo sirve para enlaces y nombres de archivo.
- `site.json` es la lista buena: manda en el orden, el nombre y el slug.
- Al arrancar se leen los dos y se reconcilian: página sin cuerpo → cuerpo vacío;
  cuerpo sin página en `site.json` → se recupera en la lista con un aviso.
- Si solo hay `body.json` (proyectos de la etapa 4), de ahí se sacan las páginas.
- Si el servidor no responde se trabaja con la copia local del navegador y se
  avisa de que guardar fallará hasta que vuelva.

### API del servidor

- `GET /api/documents` — qué hay guardado, con tamaño, fecha y resumen.
- `GET /api/documents/:kind` — un documento (`found: false` si esa herramienta
  aún no ha guardado).
- `POST /api/documents/:kind` — lo escribe, validando que el `format` sea el
  suyo.

`/api/projects` ya no existe: lo sustituyen estos tres.

## Home

Presentación de la aplicación, tarjetas para entrar a cada herramienta, cifras
del proyecto en memoria (páginas, elementos, clases, comportamientos) y el estado
de los JSON del servidor: `saved`, `unsaved changes`, `missing` o `planned`, con
tamaño y hace cuánto se guardaron. Botón Refresh para releer la carpeta.

## Pages

- Nombre del proyecto (dato de `site.json`).
- Lista de páginas con su archivo y un resumen del cuerpo (elementos,
  comportamientos o «empty body»).
- **+ New page** pide el nombre (y opcionalmente el slug) en un diálogo.
- Al seleccionar una página se editan nombre, **Identifier (slug)**, título de
  navegador y descripción; hay un acceso directo a editar su cuerpo en Appearance
  y el botón de eliminar.
- Crear o eliminar una página marca como pendientes **los dos** documentos: la
  lista cambia y también qué cuerpos existen.

## Appearance

- Fuera la barra superior del editor: el nombre del proyecto y el guardado están
  en el armazón. **View width** se ha movido a la barra del lienzo.
- Fuera **+ New page**, **Open** y **New**, y fuera el panel de propiedades de
  página del inspector (al seleccionar el `<body>` se indica que eso vive en
  Pages). El selector de páginas del panel izquierdo se queda: solo conmuta.
- El diálogo de guardado es el mismo (resumen, clases en desuso, avisos, JSON y
  CSS compilado) y ya no pide el nombre del proyecto.
- Deshacer sigue en Ctrl+Z, pero el historial se reinicia al entrar en la
  herramienta: no debe revertir lo que hizo Pages.
- Ctrl+S guarda la herramienta activa, sea la que sea.

### Nuevo: imagen de fondo

En «Background and border», para `body`, `section`, `div`, `article` y `form`:

- **Background image**: URL o ruta. Al ponerla se completan solos `cover`,
  `center` y `no-repeat`; al vaciarla se quitan las cuatro propiedades.
- **Image fit** (`cover` / `contain` / original), **Image position** (9
  posiciones) y **Repeat** (una vez o mosaico en X, Y o ambas).
- Se guarda como `background-image: url("…")`, por ancho y por estado como
  cualquier otra propiedad, y el optimizador de guardado ya no toca las rutas
  (antes un `0px` o un `#AABBCC` dentro de una URL podía alterarse).

## Comprobado

16 pruebas nuevas sobre la arquitectura (construir y recargar los dos
documentos, las cuatro combinaciones de reconciliación, crear/eliminar páginas,
slugs únicos, marcas por herramienta e imagen de fondo de extremo a extremo) más
las 18 de la etapa 4, que siguen pasando. Todos los módulos se importan en Node
para validar que cada `import` con nombre existe.

Pendiente de tu parte: `npm install` y abrirlo en el navegador, que aquí no hay
red ni express para arrancar el servidor.

---

# Etapa 6 · ajustes de la interfaz

## Ocultar el menú lateral

En la barra superior, junto al nombre de la herramienta, hay un botón
**Menu: Hide / Menu: Show** que colapsa la barra lateral y le deja todo el ancho
al panel de la herramienta. La elección se recuerda en el navegador.

## Panel de guardado más limpio

- El botón de guardar se llama **Save** en las dos herramientas (antes
  «Review & save» en Appearance y «Save pages» en Pages): la revisión ya se
  entiende al abrirse el panel.
- El panel ya no muestra el JSON, solo el **CSS compilado** (el botón de copiar
  copia ese CSS).
- Tampoco se enseña ninguna ruta del servidor, ni en el panel ni en los avisos:
  ahora dicen «Saved.», «Appearance saved.» o «Pages saved.». En Home se sigue
  viendo qué documento existe y en qué estado está, pero por su nombre
  (`site.json`, `body.json`), sin carpeta.

## Mucha más tipografía

En «Typography → Font family» hay **38 pilas de fuentes** agrupadas por familia:
Sans serif, Serif, Monospace, Display and handwriting y las familias genéricas.
Cada opción se muestra con su propia tipografía, y todas acaban en una familia
genérica para que siempre haya recambio si el sistema no tiene la primera.

Debajo, **Custom font stack** acepta cualquier pila escrita a mano
(`"Inter", system-ui, sans-serif`), para fuentes web que cargues tú.

## Símbolos y emojis

En «Content», bajo el texto del elemento, se despliega **Symbols and emoji**:
10 grupos (puntuación, flechas, matemáticas y monedas, marcas, caras, personas,
objetos, naturaleza y comida, lugares y viaje, tiempo y estado) con **295
caracteres** en total. Se insertan donde esté el cursor, respetando lo que ya
hubiera escrito, y son caracteres normales: viajan en el JSON y en el HTML sin
fuentes de iconos ni librerías.

## Comprobado

4 pruebas nuevas (catálogo de tipografías sin repeticiones y siempre con
familia genérica final, grupos de caracteres sin repeticiones y con emojis
reales, y el ayudante de listas agrupadas) más las 16 de la etapa 5 y las 18 de
la 4.

---

# Etapa 7 · footer y header

## Por qué el footer va dentro de Appearance

Las clases CSS son **un registro único** que vive en `body.json`. Si el footer
hubiera sido una utilidad aparte con su propio documento, o duplicaba el sistema
de clases o tenía que leer el de Appearance para reutilizar `.section-1`. Y como
además comparte el árbol, el lienzo, el inspector, el responsive, los
comportamientos y el historial, lo que había que escribir de nuevo era casi
nada. El header, en cambio, no se parece: pocas piezas fijas y un formulario.

## Appearance edita dos regiones

- **Body**: el cuerpo de la página seleccionada.
- **Footer**: uno solo, el mismo para todas las páginas. Al cambiar de página el
  cuerpo cambia y el footer se mantiene, en el árbol y en el lienzo.

Detalles:

- El árbol izquierdo se divide en dos secciones con cabecera (`Body · nombre de
  la página` y `Footer · shared by every page`); pulsar la cabecera selecciona
  el `<body>` o el `<footer>` para darle estilo.
- El lienzo pinta las dos regiones juntas, el footer debajo, como en la página
  real. Pulsar un elemento activa su región: no hay que cambiar de modo.
- «Add elements» inserta en la región activa; los textos de ayuda lo dicen.
- Arrastrar y soltar funciona **entre regiones**, y los comportamientos que
  apuntaban al elemento movido se mudan con él de lista.
- Los comportamientos pertenecen a su región (un nodo del cuerpo no puede
  disparar uno del footer); los basados en selector siguen alcanzando toda la
  página, igual que en el navegador.
- Deshacer (Ctrl+Z) cubre las dos regiones y no toca los datos del header.
- El footer nace con su clase `footer-base`: ancho máximo 1200, relleno
  generoso, línea superior y texto algo más pequeño, con los ajustes de móvil ya
  puestos.

### `body.json`

Gana un apartado hermano de `pages`:

```json
{
  "pages": [ … ],
  "footer": { "root": { "tag": "footer", … }, "behaviors": [ … ] },
  "classes": { … },
  "css": "…"
}
```

Las clases del footer se cuentan como usadas (no se purgan), sus avisos de
buenas prácticas salen con la etiqueta `Footer`, y un `body.json` de la etapa 6
**sigue abriéndose**: si no trae footer, se crea uno vacío. El esquema sube a
`1.1.0` y se siguen aceptando los `1.0.x`.

## Utilidad Header

Entrada nueva en el menú lateral. No tiene lienzo: es un formulario.

- **Logo**: URL de la imagen, texto alternativo, altura en px y a dónde enlaza
  (nada, una página del proyecto o una URL externa).
- **Short text**: el texto y con qué etiqueta sale (`p`, `h3`, `h2`, `h1` o
  `span`).
- **Navigation links**: la lista del menú. Las páginas creadas en Pages se
  añaden con un desplegable («Add page link»), se les puede cambiar el rótulo,
  ordenarlas con ↑ ↓ y quitarlas; también hay enlaces externos con su URL y la
  opción de abrir en pestaña nueva. Un enlace de página guarda el **`id`**, así
  que renombrar el slug no rompe el menú: el `href` se recalcula.
- **Style**: disposición (logo a la izquierda con enlaces a la derecha, apilado
  centrado, o enlaces debajo), colores de fondo, texto y enlaces, ancho máximo,
  relleno, línea inferior y si se queda fijo al hacer scroll. En móvil se apila
  siempre, como el resto del proyecto.
- **Preview**: el mismo HTML y CSS que se guardan.

Si Pages elimina una página, sus enlaces desaparecen del header solo y el
documento queda marcado como pendiente de guardar. El store avisa de ello con un
registro de manejadores (`onPageRemoved`), así que no necesita conocer la forma
de los datos del header.

### `header.json`

Trae los datos en crudo **y** el resultado montado, para que el consumidor elija:

```json
{
  "format": "dom-css-studio.header",
  "header": {
    "logo":  { "src": "…", "alt": "…", "height": 48, "href": "home.html", "link": { "kind": "page", "pageId": "…" } },
    "text":  { "tag": "h3", "content": "…" },
    "links": [ { "id": "…", "kind": "page", "pageId": "…", "label": "Home", "href": "home.html", "newTab": false } ],
    "style": { "layout": "logo-left", "backgroundColor": "#ffffff", … }
  },
  "html": "<header class=\"site-header\">…</header>",
  "css":  ".site-header { … }"
}
```

El HTML escapa el texto y los atributos, así que un rótulo con `<` o una URL con
comillas no pueden salirse de su sitio.

## Resumen de documentos

| Documento | Archivo | Dueña | Contenido |
|---|---|---|---|
| `site` | `site.json` | Pages | nombre del proyecto y lista de páginas |
| `body` | `body.json` | Appearance | cuerpos, **footer**, clases y CSS compilado |
| `header` | `header.json` | Header | logo, texto, enlaces, estilo, HTML y CSS |

`footer.json` ya no existe ni como reserva, ni en el servidor ni en el menú.

## Comprobado

61 pruebas en total: 12 de regiones (añadir en la región activa, footer
constante entre páginas, selección que cambia de región, comportamientos por
región, arrastre entre regiones con sus comportamientos, raíces inamovibles,
footer en el documento y en la recarga, documento antiguo sin footer, y
deshacer cubriendo el footer sin pisar el resto), 11 del header (menú inicial,
enlaces que siguen al slug, enlace externo, limpieza al borrar páginas, HTML y
CSS generados, escapado, ida y vuelta del documento y esquema anterior) y las 38
de las etapas anteriores, que siguen pasando.

---

# Etapa 8 · archivos, secciones externas y plugins

## Nota sobre los "servidores externos"

Las dos llamadas a fuera (secciones de HTML y catálogo de utilidades) **pasan
por nuestro servidor**, que hace de intermediario: así el navegador no tropieza
con CORS y la URL del proveedor no queda a la vista del usuario.

Mientras no se configure un proveedor real se sirven los ejemplos de la carpeta
`external/`, de modo que todo funciona de principio a fin sin dependencias:

```bash
npm install
CUSTOM_HTML_URL=https://tu-servidor/sections.json \
PLUGINS_URL=https://tu-servidor/utilities.json \
npm start
```

Sin esas variables la interfaz lo dice («sample data, set … to use your own
server»).

## Uploads

Utilidad nueva, sin documento JSON: su estado es la carpeta del servidor.

- Arrastrar y soltar o botón **Choose files**. Se envía el binario tal cual en
  el cuerpo de la petición y el nombre en una cabecera, así que **no hace falta
  ninguna librería de multipart**.
- Al abrirla lee la carpeta y muestra miniaturas con nombre, tamaño, fecha y la
  URL. Si está vacía: *«No files uploaded yet.»*
- Copiar URL y borrar por archivo. Límite de 15 MB, extensiones permitidas
  (imágenes, fuentes, PDF, txt/json/csv), nombres saneados y únicos.
- Lo subido se sirve en `/uploads/<nombre>`, así que vale igual para el lienzo y
  para la página publicada.

## Elegir imágenes desde las subidas

En **Appearance** (imagen de un `<img>` y fondo de los contenedores) y en
**Header** (logo), junto al campo de URL hay un botón **Choose…** que abre un
selector con las imágenes subidas; también se puede seguir pegando una URL
externa o vaciar el campo. El mismo selector lo usan las utilidades del
proveedor que piden una imagen.

## Editar la imagen (opacidad y desenfoque)

Al poner una imagen en Appearance aparece **Edit the image**: dos deslizadores
(opacidad y blur) con vista previa inmediata.

- La vista previa usa filtros CSS; al pulsar **Save as a new image** el efecto se
  aplica **sobre los píxeles** con un `<canvas>` y se sube como archivo nuevo.
- El servidor nombra la versión `<original>--edit-<id>.<ext>` y **borra las
  ediciones anteriores de ese original**: siempre quedan el original y la última
  versión, nada más.
- Las ediciones no se encadenan: cada una parte siempre del original, aunque lo
  que esté puesto sea una versión ya editada. Hay un botón **Back to the
  original**.
- Solo se pueden editar imágenes subidas: con una imagen de otro dominio el
  navegador no deja leer los píxeles, y así se explica en lugar de fallar.

## Custom HTML

Utilidad nueva con su documento `custom.json`.

- **Fetch sections** pregunta al proveedor. Cada sección llega con su `html`,
  su `css` (con sus propias media queries), un nombre y en qué página va.
- Se puede cambiar la página (**Not placed**, **Every page** o una concreta),
  editar **HTML y CSS como texto**, y usar la **edición básica**: los textos de
  `p`, `h1`–`h6`, `span`, `li`, `a`, `button`…, las imágenes (con el selector de
  subidas) y los colores que aparecen en el HTML y el CSS.
- **Reset from provider** por sección y **Fetch and overwrite** para todas: la
  copia original del proveedor se guarda aparte, así que recuperarla no necesita
  volver a pedirla.
- Vista previa de cada sección en un **shadow root**, de modo que un CSS ajeno no
  pueda tocar el editor.

### En Appearance

Cada sección colocada aparece en el lienzo y en el árbol como una fila `custom`
con su nombre. Se puede **seleccionar y mover arriba o abajo**, y nada más: no
se arrastra, no se duplica, no se borra y no tiene panel de estilos (el
inspector muestra sus datos y un acceso a Custom HTML). Si una sección colocada
no está en `custom.json` se ve como «no disponible» en lugar de desaparecer.

En `body.json` solo queda el hueco:

```json
{ "tag": "custom-section", "customId": "promo-hero", "source": "custom.json" }
```

así el contenido no se duplica y quien consuma los JSON sabe dónde buscarlo.
Las media queries de estas secciones responden al ancho real de la ventana, no
al ancho simulado del lienzo.

## Utilidades del proveedor (plugins)

El menú lateral, además de las herramientas propias, pregunta al proveedor qué
más puede ofrecer y las monta bajo el rótulo **From the provider**.

- El proveedor describe cada utilidad: `id`, nombre, descripción y una **vista**
  de uno de estos tres tipos, que la aplicación sabe pintar:
  - `rules` — lista de requisitos con casillas y campos (el ejemplo **Privacy**,
    con seis reglas y sus datos; marca cuántas están cubiertas y si falta alguna
    obligatoria).
  - `form` — campos sueltos (el ejemplo **SEO**: nombre del sitio, descripción,
    imagen para compartir, color, indexación…).
  - `html` — contenido de solo lectura en shadow root (el ejemplo
    **Accessibility**).
- Tipos de campo admitidos: texto, área de texto, casilla, lista, color e
  imagen (con el selector de subidas).
- Cada utilidad que guarde algo tiene **su propio documento**,
  `plugin-<id>.json`, con el mismo ciclo que el resto: marca de cambios sin
  guardar, botón Save y copia local.
- Lo que llega mal descrito (id inválido, vista desconocida) se descarta con un
  aviso en lugar de romper el arranque; si el proveedor no responde (o tarda más
  de 6 s) la aplicación arranca igual, solo con sus herramientas.

## Home

Dos paneles nuevos: los **archivos subidos** (miniaturas, total y cuántas
versiones editadas) y las **utilidades del proveedor**, con su estado y acceso
directo. Las tarjetas de herramienta incluyen ya Custom HTML y Uploads.

## Resumen de documentos

| Documento | Archivo | Dueña |
|---|---|---|
| `site` | `site.json` | Pages |
| `body` | `body.json` | Appearance (cuerpos, footer y huecos de sección) |
| `header` | `header.json` | Header |
| `custom` | `custom.json` | Custom HTML |
| `plugin-<id>` | `plugin-<id>.json` | cada utilidad del proveedor |

Los archivos subidos viven aparte, en la carpeta pública del servidor.

## Comprobado

82 pruebas en total; 21 nuevas en esta etapa: llegada y colocación de secciones
(incluidas «todas las páginas», página inexistente y mover de página), el hueco
en `body.json` sin duplicar contenido, ida y vuelta de `custom.json` con
`body.json`, hueco huérfano que no se pierde, respetar lo editado al volver a
pedir, buscar y reemplazar colores, lectura y validación del catálogo de
utilidades (con descartes), documento propio de un plugin, lista de subidas
distinguiendo originales de ediciones, valores y filtro del editor de imagen,
negativas razonadas al hornear, persistencia de la edición en el `<img>` sin
convertirla en atributo HTML, y la regla de «solo original y última edición» en
los nombres del servidor.

Sigue pendiente lo que aquí no se puede hacer: arrancar el servidor (sin red ni
express) y la pasada visual en el navegador, sobre todo el horneado real de la
imagen, que depende del `<canvas>`.

## Corrección · subida de archivos

Dos fallos en el camino de la subida:

1. **El botón «Choose files» no subía nada.** `input.files` es una lista viva:
   el código vaciaba el campo (`input.value = ''`) antes de copiar la lista, así
   que llegaban cero archivos. Ahora se copia primero (`takeFiles`), y de paso
   se puede volver a elegir el mismo archivo seguido. Arrastrar y soltar no
   estaba afectado, porque su lista llega en el evento.
2. **Un archivo `.json` no llegaba como archivo.** El analizador de JSON del
   servidor se adelantaba a la ruta de subida y lo convertía en objeto, así que
   la ruta no veía ningún binario. Ahora ese analizador se salta
   `/api/uploads` y el cuerpo llega en crudo.

4 pruebas nuevas (86 en total) con un `<input type="file">` simulado que se
vacía igual que en el navegador, para que esto no vuelva.

---

# Etapa 9 · preparado para producción

Esta etapa **no cambia lo que hace la aplicación**: reorganiza por dónde pasan
las peticiones para que el salto a Firestore y a S3 sea cambiar variables de
entorno, no reescribir código.

## Dos servidores, dos puertos

| Script | Puerto | Qué es |
|---|---|---|
| `server.js` | 3000 | la aplicación y el único intermediario con el exterior |
| `provider-server.js` | 4010 | el proveedor externo **simulado**, con los archivos de `provider/` |

```bash
npm install
npm run dev        # los dos a la vez, con la salida etiquetada
npm start          # solo la aplicación
npm run provider   # solo el proveedor simulado
npm run health     # comprueba el estado del servidor
```

La aplicación ya no lee esos archivos: los pide por HTTP igual que pedirá los
del proveedor de verdad. Para usar el real basta con `PROVIDER_URL=…`, y
entonces `provider-server.js` y la carpeta `provider/` se pueden borrar sin
tocar nada más. `scripts/dev.js` lanza los dos procesos sin ninguna dependencia.

## Un solo módulo con todas las peticiones del cliente

`public/js/core/requests.js` es **el único archivo del navegador que llama a
`fetch`** (comprobado con una prueba). Está dividido en cuatro bloques
comentados con lo que pasará en producción:

1. **Documentos** — hoy archivos JSON; en producción, Firestore a través de una
   Cloud Function.
2. **Archivos** — hoy carpeta local; en producción, bucket S3 mediado por el
   servidor.
3. **Proveedor externo** — secciones y catálogo de utilidades (sin token: es
   contenido del proveedor, no del usuario).
4. **Estado** del servidor.

Devuelve siempre lo mismo: el cuerpo JSON en caso de éxito o
`{ error, status, code }`, y nunca lanza, así que ninguna herramienta necesita
`try/catch`. `onUnauthorized()` avisa cuando el servidor responde 401 o 403.

`core/uploads.js` y `core/providers.js` se quedan solo con su lógica (la lista
en memoria, las reglas de nombres, el estado del proveedor) y `core/api.js`
desaparece.

## La sesión de Firebase

`public/js/core/auth.js` es el punto de enganche con la pantalla de acceso, que
**no se toca**: lo único que hace falta es una línea al arrancar.

```js
import { setTokenProvider } from './core/auth.js';
setTokenProvider(({ forceRefresh }) =>
  firebase.auth().currentUser?.getIdToken(forceRefresh));
```

Al ser una función, el token se pide **en cada petición** y Firebase lo renueva
solo: nunca se envía uno caducado. Hay dos alternativas por si la pantalla vive
en otro bundle (`window.__DCS_AUTH__`) o para pruebas (`localStorage`). Lo que
viaja es la cabecera estándar `Authorization: Bearer <idToken>`.

## El servidor reenvía, no interpreta

`server/lib/forward.js` repite la petición contra la Cloud Function **tal
cual**: mismo método, mismos bytes del cuerpo (se reciben en crudo con
`express.raw` justo para no tocarlos) y las cabeceras que importan, empezando
por `Authorization`. De la respuesta se copian el estado, el cuerpo y
`content-type`/`etag`. Las cookies y el `host` no se reenvían. Quien valida el
token y habla con Firestore es la función; el servidor no mira el contenido.

Con `REQUIRE_AUTH_HEADER=true` se rechaza con 401 lo que llegue sin credenciales
antes de reenviarlo, para ahorrar una llamada.

## Estructura del servidor

```
server.js                           la app: estáticos + rutas + /api/health
provider-server.js                  proveedor simulado (otro puerto)
scripts/dev.js                      lanza los dos
server/config.js                    TODAS las variables, con lector de .env
server/lib/forward.js               reenvío tal cual + guarda de autenticación
server/lib/uploadNames.js           reglas de nombres (valen para carpeta y bucket)
server/routes/documents.js          archivos JSON | reenvío a la función
server/routes/uploads.js            local | S3, siempre mediado
server/routes/provider.js           intermediario del proveedor
server/backends/documents.files.js  desarrollo
server/backends/uploads.local.js    desarrollo
server/backends/uploads.s3.js       preparado, pendiente del SDK
```

Los backends se eligen **solos**: si hay `CLOUD_FUNCTIONS_URL` se usan las
funciones, si hay `S3_BUCKET` se usa el bucket; si no, archivos locales. Y se
pueden forzar con `DOCUMENTS_BACKEND` / `UPLOADS_BACKEND`.

## Lo que queda pendiente a propósito

- **La Cloud Function**, que es quien valida el token y escribe en Firestore.
  El contrato exacto que recibirá está en `.env.example` y en los comentarios de
  `requests.js`: `POST <base>/documents/<kind>` con
  `{ content: "<documento como texto JSON>" }`, y los `kind` son `site`, `body`,
  `header`, `custom` y `plugin-<id>`.
- **El adaptador de S3** (`server/backends/uploads.s3.js`): la interfaz, el
  flujo y las llamadas del SDK están escritas en comentarios paso a paso,
  incluida la regla de borrar las ediciones anteriores. Mientras no se termine
  responde 501 explicando qué falta; con `UPLOADS_BACKEND=local` se sigue
  trabajando igual.

Un detalle que sí ha cambiado en el cliente: las URL de los archivos **las
decide el servidor**. Antes se daba por hecho `/uploads/…`; ahora `isUploadUrl`
y `originalUrlFor` usan la lista y el `publicPrefix` que devuelve la API, así
que funcionan igual con la carpeta local, con un CDN delante del bucket o con
descargas firmadas.

## Comprobado

109 pruebas (23 nuevas): reenvío con el token, el método y los bytes intactos
(y sin cookies ni `host`), GET sin cuerpo, 502 cuando la función no responde,
corte por falta de credenciales, saneado de nombres y regla de versiones
editadas, `kind` de plugin con id variable, token en las peticiones propias y
ausencia de token en las del proveedor, aviso de 401, servidor caído, cabeceras
de la subida, URL de archivos con S3 y CDN o con carpeta local, y los siete
escenarios de configuración por variables de entorno (detección automática,
forzado a mano y valores absurdos).

Lo que sigue sin poder comprobarse aquí: arrancar los dos servidores (no hay red
para instalar express) y la pasada por el navegador.

---

# Etapa 10 · Firestore a través de Cloud Functions

Primera etapa de la integración con Firebase: los documentos se guardan en
Firestore a través de la Cloud Function `EditorCSSAdmin436fgbrhx`. La guía
completa (contrato, emuladores, despliegue) está en `FIREBASE.md`.

- **`functions/`**: proyecto de Cloud Functions (TypeScript, Node 22,
  Express 5, `firebase-functions` v7) con la función tal cual llegó.
  `firebase.json`, `firestore.rules` (todo cerrado al cliente: solo escribe la
  función con el Admin SDK) y `firestore.indexes.json` en la raíz.
- **Clave compartida**: con `API_SECRET_KEY` el servidor añade `X-Backend-Key`
  a cada reenvío. El navegador no puede colarla: `forward.js` solo pasa una
  lista cerrada de cabeceras.
- **Proyectos**: nueva ruta `/api/projects` reenviada a la función. En modo
  archivos solo existe `default` y crear, renombrar o borrar responde 501.
- **Proyecto activo**: `core/project.js` lo guarda en el navegador y
  `requests.js` lo manda en `X-Project-Id` en las peticiones de documentos.
  Home tiene un panel *Projects* para crear, abrir, renombrar y borrar.
- **Copia local por proyecto**: antes era única, y un proyecto vacío habría
  recuperado el contenido de otro.
- `CLOUD_FUNCTIONS_TIMEOUT_MS` (30 s por defecto, por los arranques en frío) y
  `.env.example`, que se citaba pero no existía.

## Comprobado

Con los emuladores de Auth, Firestore y Functions, a través de `server.js`:
22 comprobaciones de punta a punta (401 sin token y con token falso, 403
llamando a la función sin la clave, clave del navegador ignorada, CRUD de
proyectos, guardado y lectura por proyecto, validación de formato y de `kind`,
aislamiento entre dos usuarios, `X-Project-Id` mal formado → `default`). Y en
el navegador: crear un proyecto desde Home, guardar Pages en él con su
`X-Project-Id` y volver a `default`, sin errores de consola.

---

# Etapa 11 · Acceso con Firebase

- **`/` es la pantalla de acceso** (`public/login.html`, `js/login.js`):
  correo y contraseña, Google y recuperar contraseña. Con sesión abierta
  redirige a **`/app`**, donde vive ahora la aplicación; `/app` sin sesión
  vuelve a `/`.
- **El servidor sigue solo con express**: sirve las dos páginas, entrega la
  configuración web en `/api/firebase-config` (variables `FIREBASE_*`) y
  reenvía las peticiones a la Cloud Function tal cual. El token lo valida la
  función.
- **SDK web de Firebase desde el CDN** (v13.4.0, módulos ES), sin instalar nada.
  `core/firebase.js` lo inicia y conecta el token con `core/auth.js`.
- **Usuario y Sign out** en el menú lateral. Cerrar sesión en otra pestaña
  también expulsa de `/app`.
- **Copia local y proyecto activo por usuario** en el navegador.
- Rutas de CSS y JS absolutas en `index.html` (ahora se sirve en `/app`).

## Comprobado

Con los emuladores de Auth, Firestore y Functions y Chromium: `/app` sin sesión
→ `/`; contraseña errónea → mensaje; acceso correcto → `/app` con el usuario en
el menú; guardar Pages va con `Bearer` y la función responde 200; `/` con
sesión → `/app`; Sign out → `/` y `/app` vuelve a pedir acceso. También: sin
Firebase y con archivos, `/` entra directo; con la función y sin `FIREBASE_*`,
el acceso muestra el error de configuración.

---

# Etapa 12 · Pantalla de carga

- `public/loading.css` + `js/core/loading.js`: una pantalla común para `/` y
  `/app`. Su marcado está en el HTML, así que se ve desde el primer pintado.
- **Acceso**: cubre la comprobación de la sesión, el "Signing in…" (o "Waiting
  for Google…") y el paso a `/app`. Si el acceso falla, se retira y queda el
  mensaje de error en el formulario.
- **Aplicación**: va contando el paso (sesión, utilidades del proveedor,
  proyecto, preparación) y se retira con un fundido cuando el armazón está
  pintado. Sustituye a la clase `session-pending`.
- Si algo impide arrancar (configuración que falta, error inesperado), se queda
  en pantalla con el mensaje y un botón **Try again**.

Comprobado en Chromium con los emuladores: visible al abrir `/`, oculta al
mostrar el formulario y tras un acceso fallido, "Loading your project…" en
`/app` y retirada al terminar, y error con reintento sin `FIREBASE_*`.

---

# Etapa 13 · Archivos en Firebase Storage

- **Servidor**: con `CLOUD_FUNCTIONS_STORAGE_URL`, `/api/uploads` se reenvía tal
  cual a la función de Storage (`X-Backend-Key` incluida). `forward.js` acepta
  cabeceras propias por ruta (`X-File-Name`, `X-Derived-From`, `X-File-Ext`) y
  devuelve `Location`, para la redirección de `/content`.
- **Borrar un proyecto** borra antes sus archivos en Storage; si eso falla, el
  proyecto se conserva.
- **Cliente**: las peticiones de archivos llevan `X-Project-Id`;
  `uploadNameFromUrl` entiende las URL de Storage (`?alt=media&token=…`); la
  edición de imágenes carga con `crossOrigin` las de otro dominio y decide
  PNG/JPG por el nombre del archivo, no por la URL.
- `storage-cors.json` para el CORS del bucket (necesario para editar imágenes)
  y la variable nueva en `.env.example`.

## Comprobado

Con los emuladores (Auth, Firestore, Storage y las dos funciones) y Chromium:
subida desde la herramienta Uploads con `Bearer` y `X-Project-Id`, miniatura
servida desde Storage, edición de imagen (canvas con CORS) que guarda la versión
editada, subida en otro proyecto, borrado de ese proyecto con sus archivos (y los
de `default` intactos), redirección de `/content` a través del servidor, y
proyecto conservado cuando la función de Storage no responde.

---

# Etapa 14 · Límites, cuota y errores

- **15 MB por archivo y 1 GB por usuario** (todos sus proyectos). Aviso
  inmediato en el navegador antes de subir; el servidor y la función lo vuelven
  a comprobar. La función devuelve `limits` y `usage` al listar, y Uploads
  muestra una barra con el espacio usado (ámbar al 80 %, rojo al 95 %).
- **Errores sin datos internos**: `{ ok: false, error, code }` con textos para
  el usuario; uid, ids de proyecto, rutas, URL de servicios y mensajes técnicos
  solo a los logs. `core/requests.js` traduce 401/403/429/5xx y respuestas no
  JSON a mensajes propios.
- **Sesión**: con un 401 se renueva el token y se reintenta una vez; si sigue
  fallando, aviso, cierre de sesión y vuelta al acceso.
- **Arranque**: si un script no carga, la pantalla de carga muestra el error con
  *Try again* en vez de quedarse girando.
- **CORS sin gcloud**: `functions/scripts/set-storage-cors.mjs` (firebase-admin
  + clave de cuenta de servicio), o Cloud Shell.
- `formatBytes` muestra GB y quita el ".0".

## Comprobado

Con los emuladores y Chromium (cuota de prueba de 200 kB): >15 MB rechazado en la
función, en el servidor y en el navegador sin enviar nada; cuota superada en la
función y en el navegador; límites y uso en la lista; barra de uso; 404 y clave
errónea con mensajes sin detalles; ningún aviso con ids o rutas; token inválido
→ vuelta al acceso; fallo de un módulo → error con reintento; y de nuevo el
flujo completo de Storage. El script de CORS llega a la API, pero el emulador no
implementa ese cambio: contra el bucket real no está probado aquí.

---

# Etapa 15 · Archivos solo a través del servidor

- **El navegador ya no habla con Firebase Storage.** La función deja de crear
  tokens y URL de descarga y devuelve los bytes en
  `GET /uploads/:name/content` (con `ETag`/304, `Cache-Control: private,
  max-age=300`, `nosniff` y, en SVG, una CSP con `sandbox`). Se quita
  `/uploads/:name/url`. Las listas y subidas ya no llevan `url` ni
  `publicPrefix`: el cliente usa `/api/uploads/<nombre>/content?project=<id>`.
- **Cookie para las imágenes** (`server/routes/session.js`): `POST /api/session`
  guarda el token en una cookie `HttpOnly`, `SameSite=Strict`,
  `Path=/api/uploads`; `DELETE` la borra. El servidor la convierte en
  `Authorization` solo para `…/content`, y `?project=` en `X-Project-Id`. Sin
  dependencias nuevas.
- `core/firebase.js` abre esa sesión al entrar, la renueva con
  `onIdTokenChanged` y al volver a la pestaña, y la cierra al salir.
- `forward.js` pasa `If-None-Match` y devuelve `Last-Modified`, `nosniff`, CSP y
  `Content-Disposition`.
- **Sin CORS**: fuera `storage-cors.json`, `functions/scripts/set-storage-cors.mjs`
  y los mensajes de CORS del editor. Nuevo `storage.rules` que lo deniega todo.
- **Archivos antiguos**: la función les quita el token al listarlos y los
  documentos con URL antiguas de Storage se corrigen al abrirse.

## Comprobado

Con los emuladores y Chromium: subida sin token en el objeto; lista y subida sin
`url` ni `publicPrefix`; contenido sin cookie → 401 sin datos internos; cookie
`HttpOnly`/`Strict`/`Path=/api/uploads` invisible para JavaScript; bytes,
`ETag`, 304, `nosniff` y CSP en SVG; otro proyecto u otro usuario → 404; ruta
`/url` eliminada; miniaturas y edición de imágenes sin ninguna petición del
navegador a Storage; documentos con URL antiguas corregidos; borrar proyecto
borra sus archivos; al salir se borra la cookie y la imagen da 401; el modo
local sigue igual. Quitar el token a los archivos antiguos usa `null` en los
metadatos (lo que documenta la librería de Google); el emulador de Storage no
lo implementa, así que eso no está probado aquí.
