# Plugins: utilidades que llegan de un proveedor externo

La barra lateral tiene seis utilidades propias (Home, Pages, Appearance,
Header, Custom HTML, Uploads). Las demás **las decide un servidor externo**:
la aplicación le pregunta qué utilidades ofrece y las pinta. No hay nada
codificado sobre ellas, así que añadir una utilidad nueva es publicar un JSON,
sin tocar ni desplegar la aplicación.

Esto es el contrato de ese JSON.

---

## 1. Por dónde llega

```
navegador  ──GET /api/plugins──▶  server.js  ──GET {PROVIDER_URL}/utilities──▶  proveedor
```

El servidor hace de intermediario a propósito: el navegador no tropieza con
CORS, no ve la URL del proveedor y, si algún día el proveedor pide una clave,
se queda en el servidor. Cambiar de proveedor es cambiar una variable.

| Variable | Por defecto | Qué es |
|---|---|---|
| `PROVIDER_URL` | `http://localhost:4010` | el proveedor; sin ella se usa el simulado del repositorio |
| `PROVIDER_UTILITIES_PATH` | `/utilities` | la ruta del catálogo |
| `PROVIDER_TIMEOUT_MS` | `8000` | corte de la espera |

El proveedor debe responder `200` con `Content-Type: application/json`. Si
tarda, falla o devuelve otro estado, la aplicación arranca igual con sus seis
utilidades y avisa al usuario; no se queda bloqueada.

La respuesta que el navegador recibe envuelve el documento del proveedor, pero
eso lo construye el servidor; el proveedor solo devuelve el documento:

```json
{ "ok": true, "source": "http://…/utilities", "configured": true, "document": { … } }
```

---

## 2. El sobre

```json
{
  "format": "dom-css-studio.plugins",
  "version": "1.0.0",
  "provider": {
    "name": "Acme utilities",
    "note": "Texto libre que se muestra en Home."
  },
  "plugins": [ … ]
}
```

| Clave | Obligatoria | Para qué |
|---|---|---|
| `format` | no | identifica el documento; hoy no se valida |
| `version` | no | versión del catálogo, informativa |
| `provider` | no | se muestra en Home para saber de dónde viene cada utilidad |
| `plugins` | **sí** | la lista; si falta o no es un array, se trata como vacía |

Cada entrada de `plugins` se valida **por separado**: una utilidad mal formada
se descarta con un aviso y las demás se cargan igual. Un error en una no tumba
el catálogo.

---

## 3. Una utilidad

```json
{
  "id": "privacy",
  "label": "Privacy",
  "title": "Privacy policy",
  "description": "Basic rules your privacy policy should cover.",
  "saves": true,
  "view": { "kind": "rules", "intro": "…", "rules": [ … ] }
}
```

| Clave | Obligatoria | Reglas |
|---|---|---|
| `id` | **sí** | `^[a-z0-9][a-z0-9-]{0,39}$`. Se pasa a minúsculas. Da nombre al documento (`plugin-<id>.json`), así que **no se debe cambiar nunca** una vez publicado: cambiarlo equivale a perder las respuestas guardadas |
| `label` | no | el texto de la barra lateral. Sin él se usa el `id` |
| `title` | no | el encabezado de la utilidad. Sin él, `label` |
| `description` | no | la línea bajo el título |
| `saves` | no | `true` por defecto en `rules` y `form`; en `html` **siempre** es `false` |
| `view` | **sí** | la vista; sin un `kind` conocido la utilidad se descarta |

Todos los textos se fuerzan a cadena al cargarse, así que un número o un
`null` no rompen nada. Recuerda que **la aplicación se ve en inglés**: estos
textos son los que lee el usuario.

---

## 4. Las tres vistas

La aplicación sabe pintar tres, y con ellas se cubre lo que una utilidad de
este tipo necesita. Un `kind` distinto se rechaza: añadir una cuarta vista sí
exige tocar el código.

### `rules` — lista de requisitos

Para checklists donde cada punto se marca como cubierto y puede pedir datos.
Es la vista de Privacy.

```json
{
  "kind": "rules",
  "intro": "Tick what applies to your site.",
  "rules": [
    {
      "id": "controller",
      "label": "Name the data controller",
      "help": "Legal name, address and a contact email.",
      "required": true,
      "fields": [
        { "key": "name",  "label": "Legal name",    "type": "text" },
        { "key": "email", "label": "Contact email", "type": "text" }
      ]
    }
  ]
}
```

| Clave de `rules[]` | Obligatoria | Para qué |
|---|---|---|
| `id` | sí en la práctica | la clave con la que se guarda la respuesta. Si falta se inventa (`rule-1`), y entonces **el orden de la lista pasa a ser significativo**: reordenar las reglas descoloca lo guardado. Ponlo siempre |
| `label` | no | el texto junto a la casilla |
| `help` | no | la aclaración bajo la casilla |
| `required` | no | solo cuenta para el contador «n required rule(s) still open»; no impide guardar |
| `fields` | no | campos que se piden para esa regla (sección 5) |

La utilidad muestra arriba cuántas reglas están cubiertas y cuántas
obligatorias siguen abiertas.

### `form` — campos sueltos

Para datos de proyecto, sin checklist. Es la vista de SEO.

```json
{
  "kind": "form",
  "intro": "Filled in once per project.",
  "fields": [
    { "key": "siteName", "label": "Site name", "type": "text" }
  ]
}
```

### `html` — contenido de solo lectura

Para fichas, recordatorios o referencias que el proveedor quiere mostrar tal
cual. No guarda nada.

```json
{
  "kind": "html",
  "html": "<h3>Before publishing</h3><ul><li>Every image has alt text.</li></ul>",
  "css": "h3 { margin: 0 0 8px; font-size: 14px; }"
}
```

El HTML se pinta dentro de un **shadow DOM**, de modo que el CSS del proveedor
no puede alterar el editor ni el editor descolocar al proveedor. Dos avisos
sobre esto:

- Un `<script>` insertado así **no se ejecuta**, pero un atributo de evento en
  línea (`onclick="…"`) **sí**. El HTML del proveedor se pinta con la confianza
  que se le dé al proveedor: no es un sandbox.
- No hace falta envolver el CSS en selectores raros; ya está aislado.

---

## 5. Los campos

Valen igual dentro de `rules[].fields` y de `form.fields`.

```json
{
  "key": "themeColor",
  "label": "Theme color",
  "type": "color",
  "hint": "Se muestra bajo el campo.",
  "placeholder": "Solo en text, textarea e image.",
  "options": []
}
```

| Clave | Obligatoria | Notas |
|---|---|---|
| `key` | **sí** | la clave con la que se guarda el valor. Si falta se inventa (`field-1`), con el mismo problema de orden que en las reglas |
| `label` | no | sin él se usa la `key` |
| `type` | no | uno de los seis de abajo. **Un tipo desconocido se pinta como `text`**, no se descarta |
| `hint` | no | aclaración bajo el campo |
| `placeholder` | no | solo lo usan `text`, `textarea` e `image` |
| `options` | solo en `select` | `[{ "value": "…", "label": "…" }]` |

| `type` | Qué se pinta | Qué se guarda |
|---|---|---|
| `text` | una línea | cadena, recortada |
| `textarea` | tres líneas | cadena tal cual |
| `checkbox` | casilla con la etiqueta al lado | `true` / `false` |
| `select` | lista desplegable, con «Not set» delante | el `value` elegido, o `""` |
| `color` | selector de color y el valor en texto | cadena (`#2563eb`) |
| `image` | campo de URL **y un botón «Choose…»** | cadena con la URL |

El botón del campo `image` abre el mismo selector que el resto de la
aplicación, así que el usuario puede elegir **un archivo ya subido en Uploads**
en lugar de pegar una URL. Un plugin no necesita saber nada de S3 ni del
prefijo público: le llega la URL buena.

---

## 6. Qué se guarda

Cada utilidad que guarda tiene **su propio documento**, `plugin-<id>.json`, con
el mismo ciclo que las demás herramientas: el botón **Save** de la utilidad
escribe solo ese documento. El servidor acepta cualquier `id` que cumpla
`^plugin-[a-z0-9][a-z0-9-]{0,39}$`, así que una utilidad nueva no exige
cambios en el servidor.

Lo que el proveedor describe es el **formulario**; lo que se guarda es la
**respuesta**, y su forma la decide la vista:

```json
{
  "format": "dom-css-studio.plugin",
  "schemaVersion": "1.1.0",
  "generator": { "name": "DOM & CSS Studio", "version": "5.0.0" },
  "project": {
    "name": "Untitled project",
    "savedAt": "2026-12-04T13:05:00.000Z",
    "stats": { "answers": 2 }
  },
  "plugin": { "id": "privacy", "label": "Privacy", "view": "rules" },
  "conventions": {
    "role": "Answers for a utility provided from outside the application.",
    "values": "values.rules[<rule id>] holds { covered, fields } for each rule."
  },
  "values": {
    "rules": {
      "controller": {
        "covered": true,
        "fields": { "name": "Acme S.L.", "email": "hola@acme.com" }
      },
      "purposes": { "covered": false, "fields": {} }
    }
  }
}
```

En la vista `form` el bloque `values` es más llano:

```json
"values": { "fields": { "siteName": "Acme", "themeColor": "#2563eb" } }
```

El bloque `conventions` va ahí para que quien lea el archivo después —otro
servicio, la Cloud Function, una persona— sepa interpretarlo sin este
documento delante.

Dos consecuencias de que el catálogo mande:

- Si el proveedor **deja de ofrecer** una utilidad, desaparece de la barra
  lateral y sus respuestas dejan de cargarse, pero el archivo no se borra: al
  volver a ofrecerla, vuelven.
- Si el proveedor **quita un campo**, su valor sigue en el archivo y no se
  pierde; simplemente ya no se muestra.

---

## 7. Ejemplo estándar completo

Un catálogo mínimo y válido con una utilidad de cada vista. Sirve tal cual
como respuesta de `/utilities`.

```json
{
  "format": "dom-css-studio.plugins",
  "version": "1.0.0",
  "provider": {
    "name": "Acme utilities",
    "note": "Served from provider.acme.com"
  },
  "plugins": [
    {
      "id": "privacy",
      "label": "Privacy",
      "title": "Privacy policy",
      "description": "Basic rules your privacy policy should cover.",
      "saves": true,
      "view": {
        "kind": "rules",
        "intro": "Tick what applies to your site and fill in the details.",
        "rules": [
          {
            "id": "controller",
            "label": "Name the data controller",
            "help": "Who is responsible for the data.",
            "required": true,
            "fields": [
              { "key": "name",  "label": "Legal name",    "type": "text" },
              { "key": "email", "label": "Contact email", "type": "text" }
            ]
          },
          {
            "id": "cookies",
            "label": "Cookie banner and cookie list",
            "help": "Needed as soon as you load analytics or embeds.",
            "fields": [
              { "key": "analytics", "label": "Analytics provider", "type": "text" },
              { "key": "consent",   "label": "Consent is asked first", "type": "checkbox" }
            ]
          }
        ]
      }
    },
    {
      "id": "seo",
      "label": "SEO",
      "title": "Search engine basics",
      "description": "The handful of fields search engines read.",
      "saves": true,
      "view": {
        "kind": "form",
        "intro": "Filled in once per project.",
        "fields": [
          { "key": "siteName", "label": "Site name", "type": "text", "hint": "Used in social cards." },
          { "key": "defaultDescription", "label": "Default description", "type": "textarea" },
          { "key": "shareImage", "label": "Share image", "type": "image", "hint": "1200×630 works everywhere." },
          { "key": "themeColor", "label": "Theme color", "type": "color" },
          {
            "key": "robots",
            "label": "Indexing",
            "type": "select",
            "options": [
              { "value": "index",   "label": "Let search engines index the site" },
              { "value": "noindex", "label": "Ask them not to index it yet" }
            ]
          }
        ]
      }
    },
    {
      "id": "accessibility",
      "label": "Accessibility",
      "title": "Accessibility checklist",
      "description": "Reference notes from the provider. Nothing to fill in.",
      "saves": false,
      "view": {
        "kind": "html",
        "html": "<h3>Before publishing</h3><ul><li>Every image has alternative text.</li><li>Contrast of at least 4.5:1.</li><li>One h1 per page.</li></ul>",
        "css": "h3 { margin: 0 0 8px; font-size: 14px; } ul { margin: 0; padding-left: 18px; line-height: 1.6; }"
      }
    }
  ]
}
```

---

## 8. Cómo probarlo

El repositorio trae un proveedor simulado, `provider-server.js`, que sirve en
el puerto 4010 los archivos de `provider/`:

```bash
npm run dev                                   # aplicación (3000) + proveedor (4010)
curl http://localhost:4010/utilities          # el catálogo tal cual
curl http://localhost:3000/api/plugins        # como lo recibe el navegador
```

Para probar un catálogo propio basta editar `provider/plugins.json`; el
proveedor no cachea (`no-store`), así que recargar la página es suficiente.
Con `PROVIDER_DELAY_MS` se simula latencia y se comprueba que el corte por
tiempo se comporta bien.

Apuntando a un proveedor de verdad:

```bash
PROVIDER_URL=https://provider.acme.com npm start
```

Lista de repaso antes de publicar un catálogo:

- [ ] `plugins` es un array y cada entrada tiene `id` y `view.kind`.
- [ ] Todos los `id` cumplen el patrón y **ninguno ha cambiado** respecto a lo
      ya publicado.
- [ ] Toda regla y todo campo llevan `id` / `key` explícitos.
- [ ] Los `select` traen `options` con `value` y `label`.
- [ ] Los textos visibles están **en inglés**.
- [ ] Si la vista es `html`, su contenido es de confianza.

---

## 9. Lo que un plugin no puede hacer

Conviene tenerlo claro antes de diseñar una utilidad:

- **No ejecuta código** en la aplicación. Describe una vista; no trae lógica.
- **No toca el lienzo** ni los estilos del body: para eso están Appearance y
  Custom HTML.
- **No añade tipos de vista ni de campo.** Un `kind` desconocido se descarta;
  un `type` desconocido se degrada a `text`.
- **No comparte documento** con otra utilidad ni lee el de las demás.
- **No elige dónde aparece**: las utilidades del proveedor van agrupadas al
  final de la barra lateral.

Si una utilidad necesita algo de esto, no es un plugin: es una herramienta de
la aplicación.

> El mismo proveedor sirve también `/sections`, las secciones de HTML propio de
> la utilidad Custom HTML. Es **otro contrato**, con otro documento
> (`custom.json`) y otra forma; no se mezclan.
