# Firestore a través de Cloud Functions

Los documentos de las herramientas (`site`, `body`, `header`, `custom` y
`plugin-<id>`) se guardan en Firestore. El navegador solo habla con Google para
iniciar sesión; los datos pasan siempre por nuestro servidor:

```
/      acceso (Firebase Auth) ──con sesión──▶ /app
/app   sin sesión ──▶ /

navegador ──Authorization: Bearer <idToken> + X-Project-Id──▶ server.js (Express)
          ──la misma petición + X-Backend-Key──▶ Cloud Function EditorCSSAdmin436fgbrhx
          ──Admin SDK──▶ Firestore  users/{uid}/projects/{projectId}/docs/{kind}
```

- `server.js` solo usa express. Sirve el acceso en `/` y la aplicación en
  `/app`, y reenvía `/api/documents/*` y `/api/projects/*` **tal cual**
  (`server/lib/forward.js`). No interpreta el JSON ni valida el token.
- La función (`functions/src/index.ts`) valida el idToken de Firebase, saca el
  `uid` y aísla cada usuario y cada proyecto.
- `firestore.rules` lo cierra todo: el Admin SDK no pasa por las reglas, así que
  la función sigue funcionando, pero nadie puede leer Firestore directamente
  desde un navegador.

Sin `CLOUD_FUNCTIONS_URL` todo sigue como antes: archivos JSON en `projects/` y
un único proyecto, `default`.

## Estructura

```
firebase.json             función + reglas + emuladores
firestore.rules           todo cerrado al cliente
firestore.indexes.json    sin índices (no hay consultas compuestas)
.firebaserc.example       cópialo a .firebaserc con el id de tu proyecto
functions/
  src/index.ts            la función (Express 5 dentro de onRequest v2)
  package.json            build con tsc; Node 22
  .env.example            API_SECRET_KEY de la función
server/routes/projects.js reenvío de /api/projects (nuevo)
public/js/core/project.js proyecto activo -> cabecera X-Project-Id (nuevo)
```

## Contrato

Todas las rutas exigen `Authorization: Bearer <idToken>`. Las de documentos
usan el proyecto de `X-Project-Id` (si falta o no cumple
`^[a-z0-9][a-z0-9_-]{0,63}$`, se usa `default`).

| Navegador → servidor            | Servidor → función         | Respuesta |
|---------------------------------|----------------------------|-----------|
| `GET /api/documents`            | `GET /documents`           | `{ ok, files: [{ kind, label, fileName, bytes, modifiedAt, summary }] }` |
| `GET /api/documents/:kind`      | `GET /documents/:kind`     | `{ ok, found, document }` |
| `POST /api/documents/:kind`     | `POST /documents/:kind`    | `<- { content: "<JSON como texto>" }` `-> { ok, kind, bytes, savedAt }` |
| `GET /api/projects`             | `GET /projects`            | `{ ok, projects: [{ id, name, createdAt, updatedAt }] }` (crea `default` si no hay) |
| `POST /api/projects`            | `POST /projects`           | `<- { name }` `-> { ok, project: { id, name } }` |
| `PATCH /api/projects/:id`       | `PATCH /projects/:id`      | `<- { name }` |
| `DELETE /api/projects/:id`      | `DELETE /projects/:id`     | borra el proyecto y sus documentos |

Errores: `401` sin token o con token inválido (`code: missing-auth | invalid-token`),
`403` si la clave del backend no cuadra (`code: backend-key`), `400` documento
mal formado o de otro formato, `404` `kind` o proyecto desconocido.

## Proyectos en la interfaz

Home tiene un panel **Projects**: lista, *New project* (lo crea y lo abre),
*Rename*, *Open* y *Delete* (no se puede borrar el abierto). Abrir otro proyecto
guarda la copia local del actual y recarga la página para empezar limpio.

La copia local (`localStorage`) es ahora **una por proyecto**. Antes era única,
y al abrir un proyecto vacío se habría "recuperado" el contenido de otro. La de
`default` conserva la clave de siempre, así que no se pierde ninguna copia
existente.

## Probar en local con los emuladores

Hace falta Java (para el emulador de Firestore) y `firebase-tools`.

```bash
npm --prefix functions install
```

```bash
npx firebase-tools emulators:start --only auth,firestore,functions --project demo-dcs
```

```bash
CLOUD_FUNCTIONS_URL=http://127.0.0.1:5001/demo-dcs/europe-west1/EditorCSSAdmin436fgbrhx npm run dev
```

Un proyecto que empieza por `demo-` no necesita cuenta ni credenciales. Para
que el acceso use el emulador de Auth, arranca el servidor además con
`FIREBASE_API_KEY=fake FIREBASE_AUTH_DOMAIN=demo-dcs.firebaseapp.com
FIREBASE_PROJECT_ID=demo-dcs FIREBASE_AUTH_EMULATOR_URL=http://127.0.0.1:9099`
y crea un usuario en la UI del emulador (http://127.0.0.1:4000/auth) o con:

```bash
curl -s -X POST 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake' -H 'Content-Type: application/json' -d '{"email":"yo@test.dev","password":"secret123","returnSecureToken":true}'
```

Para probar también la clave compartida, crea `functions/.env.local` con
`API_SECRET_KEY=lo-que-sea` y arranca el servidor con la misma variable.

## Desplegar

Si la función ya está desplegada, basta con poner en el servidor su URL
(`CLOUD_FUNCTIONS_URL`) y las variables `FIREBASE_*`. Para volver a
desplegarla desde este repositorio:

```bash
cp .firebaserc.example .firebaserc   # y pon el id de tu proyecto
```

```bash
npx firebase-tools deploy --only functions,firestore:rules
```

La URL base de la función queda así (o la de Cloud Run que muestre el
despliegue):

```
CLOUD_FUNCTIONS_URL=https://europe-west1-<proyecto>.cloudfunctions.net/EditorCSSAdmin436fgbrhx
```

### La clave compartida (`API_SECRET_KEY`)

Está desactivada mientras esté vacía en los dos lados. Para activarla, pon el
mismo valor en la función (`functions/.env`, que no se sube a git) y en el
entorno del servidor. El servidor la manda como `X-Backend-Key`; si el navegador
manda una cabecera con ese nombre, se descarta.

Ojo: activarla en la función **antes** que en el servidor deja todo en `403`.

## Acceso (Firebase Authentication)

- `/` es `public/login.html` + `public/js/login.js`: correo y contraseña, Google
  y "Forgot your password?". Si ya hay sesión, redirige a `/app`.
- `/app` es la aplicación. `main.js` llama antes que nada a `requireSession()`
  (`public/js/core/firebase.js`): sin sesión vuelve a `/`; con sesión, cada
  petición lleva `Authorization: Bearer <idToken>` (Firebase lo renueva solo).
  Si la sesión se cierra en otra pestaña, también vuelve a `/`.
- El menú lateral muestra el usuario y un botón **Sign out**.
- La copia local y el proyecto activo se guardan **por usuario** en el
  navegador, para que otro usuario en el mismo equipo no recupere lo del
  anterior.

El SDK web de Firebase (v13.4.0) se carga como módulo ES desde
`https://www.gstatic.com/firebasejs/…`: no se instala nada en el servidor. La
versión está en `FIREBASE_SDK_VERSION` (`core/firebase.js`).

La configuración web la da el servidor en `GET /api/firebase-config`, a partir
de `FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_PROJECT_ID` y
`FIREBASE_APP_ID` (no son secretas). Si faltan:

- con `CLOUD_FUNCTIONS_URL`: el acceso muestra el error y nadie entra (503);
- con archivos locales (desarrollo): `/` pasa directo a `/app` sin acceso.

En la consola de Firebase:

1. Authentication > Sign-in method: activar **Correo electrónico/contraseña**
   y, si se usa, **Google**.
2. Authentication > Users: crear las cuentas (aquí no hay registro).
3. Authentication > Settings > Authorised domains: añadir el dominio donde
   corre el servidor (`localhost` ya viene).

## Archivos: Firebase Storage

La segunda función (`EditorCSSStorage`) guarda los archivos subidos en
`users/{uid}/projects/{projectId}/uploads/{nombre}`. El servidor reenvía
`/api/uploads/*` tal cual (`server/routes/uploads.js`), con `Authorization`,
`X-Project-Id`, `X-Backend-Key` y las cabeceras del archivo (`X-File-Name`,
`X-Derived-From`, `X-File-Ext`).

| Navegador → servidor               | Servidor → función            |
|------------------------------------|-------------------------------|
| `GET /api/uploads`                 | `GET /uploads`                |
| `POST /api/uploads`                | `POST /uploads`               |
| `DELETE /api/uploads/:name`        | `DELETE /uploads/:name`       |
| `GET /api/uploads/:name/content`   | `GET /uploads/:name/content` (los bytes) |
| `POST /api/session` / `DELETE`     | — (cookie del servidor, ver abajo) |
| `DELETE /api/projects/:id`         | primero `DELETE /projects/:id/uploads` en esta función y después el proyecto en la de documentos |

Si la limpieza de archivos falla, el proyecto **no** se borra (se puede
reintentar) y no quedan archivos huérfanos.

### El navegador nunca habla con Storage

La función no crea tokens ni URL de descarga de Firebase: los archivos no tienen
ninguna URL pública. Para mostrar una imagen, el navegador pide a **nuestro
servidor** `/api/uploads/<nombre>/content?project=<id>`; el servidor lo reenvía
a la función, que valida el token, comprueba que el archivo es de ese usuario y
proyecto y devuelve los bytes.

```
<img> ──cookie──▶ servidor ──Authorization + X-Project-Id──▶ función ──▶ Storage
       ◀── bytes ──────────◀── bytes (ETag, nosniff, CSP en SVG) ──────◀
```

- **Cookie de sesión para las imágenes.** Una etiqueta `<img>` no puede mandar
  `Authorization`. Al entrar en `/app`, el navegador manda su token a
  `POST /api/session` y el servidor lo deja en una cookie `HttpOnly`
  (JavaScript no la lee), `SameSite=Strict`, `Path=/api/uploads`, `Secure` en
  https y con la duración que le queda al token. Se renueva cada vez que
  Firebase renueva el token y se borra al cerrar sesión. El servidor no valida
  el token: solo lo convierte en `Authorization` para `…/content`. Quien valida
  sigue siendo la función. Las demás rutas siguen usando la cabecera.
- **Caché.** `Cache-Control: private, max-age=300` y `ETag`: pasados 5 minutos
  el navegador pregunta y, si no ha cambiado, la función responde 304 sin
  descargar el archivo del bucket.
- **SVG.** Como ahora se sirven desde el dominio de la aplicación, llevan
  `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline';
  sandbox`: si alguien abre un SVG con scripts, no se ejecutan. Todos los
  archivos llevan `X-Content-Type-Options: nosniff`.
- **Editar imágenes no necesita CORS**: la imagen es del mismo origen, así que
  el `<canvas>` se puede leer.
- **Archivos subidos antes de este cambio.** Al listar, la función les quita el
  token de descarga, así que sus URL antiguas dejan de funcionar. Los
  documentos que las tuvieran se corrigen solos al abrirse
  (`core/requests.js`, `migrateLegacyUrls`) y quedan bien al guardar.
- **Coste**: cada imagen que se ve pasa por la función (con la caché de arriba,
  una vez cada pocos minutos como mucho).
- **Sitio publicado**: estas URL requieren sesión. Si más adelante se publica
  el sitio, habrá que copiar sus imágenes al publicarlo.

Se activa con `CLOUD_FUNCTIONS_STORAGE_URL`. Sin ella, los archivos siguen en
`public/uploads`.

### Límites

- **15 MB por archivo.** Se comprueba en el navegador antes de enviar (aviso
  inmediato), en el servidor (`UPLOAD_LIMIT`) y en la función.
- **1 GB por usuario**, sumando todos sus proyectos. La función lleva la cuenta
  en `users/{uid}.storageUsedBytes` y la reserva de forma atómica. La lista de
  archivos devuelve `limits` y `usage`, y la herramienta Uploads muestra el
  espacio usado. Se puede cambiar con `MAX_USER_STORAGE_BYTES` en la función.

### Errores

Todas las respuestas de error son `{ ok: false, error, code }`. `error` es un
texto para el usuario que nunca incluye uid, id de proyecto, rutas del bucket,
URL internas ni mensajes técnicos: eso solo va a los logs (servidor y
funciones). El cliente (`core/requests.js`) además:

- traduce 401, 403 de clave, 429, 5xx y respuestas que no son JSON a mensajes
  propios, para que nunca llegue a la interfaz una página de error ajena;
- con un 401 pide un token nuevo y reintenta una vez; si sigue fallando, avisa,
  cierra la sesión y vuelve al acceso;
- si un script no llega a cargar, la pantalla de carga lo dice con un botón
  *Try again* en vez de quedarse girando.

### Reglas de Storage

`storage.rules` lo cierra todo (`allow read, write: if false`): la función usa
el Admin SDK, que no está sujeto a las reglas, y nadie más necesita entrar.
Se publican con:

```bash
firebase deploy --only storage
```

No hace falta configurar CORS en el bucket: el navegador nunca le pide nada.
