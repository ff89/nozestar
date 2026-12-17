import { authHeaders } from './auth.js';
import { getActiveProjectId } from './project.js';

/**
 * TODAS las peticiones del navegador pasan por aquí.
 *
 * Es el único módulo que llama a `fetch`: el resto de la aplicación pide
 * "guarda este documento" o "lista los archivos" y no sabe nada de URL, de
 * cabeceras ni de formatos de error. Así el paso a producción se concentra en
 * este archivo y en el servidor.
 *
 * ──────────────────────────────────────────────────────────────────────────
 * CÓMO FUNCIONA EN PRODUCCIÓN
 *
 * El navegador habla SIEMPRE con nuestro servidor, nunca con Google ni con AWS:
 *
 *   documentos  navegador ──Authorization: Bearer <idToken>──▶ servidor
 *                        ──la misma petición, sin tocar nada──▶ Cloud Function
 *                        ◀──────────────────────────────────── Firestore
 *
 *   archivos    navegador ──bytes + cabeceras──▶ servidor ──▶ bucket S3
 *                                              (las credenciales no salen de ahí)
 *
 *   proveedor   navegador ──▶ servidor ──▶ proveedor externo (otro servidor,
 *                                          en local otro puerto)
 *
 * Ventajas de pasar por el servidor: el token se valida en un sitio, no hay
 * CORS, las credenciales de nube no llegan al cliente y cambiar de backend no
 * toca el navegador.
 * ──────────────────────────────────────────────────────────────────────────
 */

/** Mapa de rutas: lo único que hay que revisar si el servidor cambia. */
export const ENDPOINTS = {
  health: '/api/health',
  firebaseConfig: '/api/firebase-config',
  session: '/api/session',
  documents: '/api/documents',
  projects: '/api/projects',
  uploads: '/api/uploads',
  provider: {
    'custom-html': '/api/custom-html',
    plugins: '/api/plugins'
  }
};

/** Se dispara cuando el servidor responde 401: la sesión ya no vale. */
const unauthorizedListeners = new Set();

export function onUnauthorized(listener) {
  unauthorizedListeners.add(listener);
  return () => unauthorizedListeners.delete(listener);
}

function reportUnauthorized(detail) {
  unauthorizedListeners.forEach((listener) => {
    try {
      listener(detail);
    } catch (error) {
      console.warn('[requests] A listener failed:', error);
    }
  });
}

/**
 * Mensajes para el usuario cuando el fallo no es "suyo" (red, sesión, servidor).
 * A propósito no llevan detalles técnicos: ni URL, ni ids, ni textos internos.
 */
export const MESSAGES = {
  offline: 'No connection with the server. Check your network and try again.',
  session: 'Your session has expired. Sign in again.',
  unavailable: 'The service is not available right now. Try again in a moment.',
  timeout: 'The service took too long to answer. Try again in a moment.',
  busy: 'Too many requests. Wait a moment and try again.',
  server: 'Something went wrong on the server. Try again in a moment.',
  tooLarge: 'The file is too large.'
};

/**
 * Traduce una respuesta fallida a { error, status, code }.
 *  · 4xx: el texto del servidor (lo escriben nuestro servidor y las funciones
 *    para el usuario y no lleva datos internos); si no hay, uno genérico.
 *  · 401, 403 de clave, 5xx o respuestas que no son JSON: siempre un texto
 *    propio, para que nunca llegue a la interfaz una página de error ajena.
 */
function describeFailure(status, payload) {
  const code = typeof payload?.code === 'string' ? payload.code : null;
  const own = typeof payload?.error === 'string' && payload.error.trim() ? payload.error : '';
  const fail = (error, fallbackCode) => ({ error, status, code: code || fallbackCode });

  if (status === 401) return fail(MESSAGES.session, 'unauthenticated');
  if (status === 403) return code === 'backend-key' ? fail(MESSAGES.unavailable) : fail(own || 'You are not allowed to do that.', 'forbidden');
  if (status === 413) return fail(own || MESSAGES.tooLarge, 'too-large');
  if (status === 429) return fail(MESSAGES.busy, 'rate-limited');
  if (status === 504) return fail(MESSAGES.timeout, 'timeout');
  if (status === 502 || status === 503) return fail(own || MESSAGES.unavailable, 'unavailable');
  if (status >= 500) return fail(MESSAGES.server, 'internal');
  return fail(own || `The request could not be completed (${status}).`, 'request-failed');
}

/**
 * Resultado normalizado de toda petición:
 *   éxito -> el cuerpo JSON del servidor
 *   error -> { error: 'texto para la interfaz', status, code }
 * Nunca lanza, para que ninguna herramienta tenga que envolver en try/catch.
 *
 * Con un 401 se pide a Firebase un token nuevo y se reintenta UNA vez (cubre
 * un token que caduca justo entre medias). Si vuelve a fallar, la sesión ya no
 * vale y se avisa con onUnauthorized().
 */
async function request(url, { method = 'GET', body, headers = {}, authenticated = true, inProject = false, parseJson = true } = {}) {
  const send = async (forceRefresh) => {
    const finalHeaders = { Accept: 'application/json', ...headers };
    // Las peticiones a nuestras API van firmadas; las del proveedor no lo necesitan
    if (authenticated) Object.assign(finalHeaders, await authHeaders({ forceRefresh }));
    // Los documentos y archivos se leen y escriben dentro del proyecto activo
    if (inProject) finalHeaders['X-Project-Id'] = getActiveProjectId();
    return fetch(url, { method, headers: finalHeaders, body });
  };

  let response;
  try {
    response = await send(false);
    if (response.status === 401 && authenticated) response = await send(true);
  } catch (error) {
    console.warn(`[requests] ${method} ${url} did not reach the server:`, error);
    return { error: MESSAGES.offline, status: 0, code: 'offline', offline: true };
  }

  let payload = null;
  if (parseJson) {
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
  }

  if (!response.ok || payload?.ok === false) {
    const failure = describeFailure(response.status, payload);
    if (response.status === 401) reportUnauthorized(failure);
    return failure;
  }

  return payload || {};
}

/* ======================================================================
   1. DOCUMENTOS DEL PROYECTO
   ----------------------------------------------------------------------
   Hoy: archivos JSON en el servidor.
   Producción: Firestore a través de una Cloud Function. El servidor reenvía
   estas mismas peticiones tal cual, con la cabecera Authorization incluida.
   Todas llevan X-Project-Id con el proyecto activo (core/project.js).

   Contrato (igual en los dos casos, para que el cambio no se note):
     GET  /api/documents              -> { ok, files: [{ kind, fileName, bytes, modifiedAt, summary }] }
     GET  /api/documents/<kind>       -> { ok, found, document }
     POST /api/documents/<kind>       <- { content: "<el documento como texto JSON>" }
                                      -> { ok, kind, savedAt }

   Se envía `content` como texto (no como objeto) a propósito: son exactamente
   los bytes que el usuario ha visto en el panel de guardado, y el servidor los
   pasa sin reinterpretarlos. La Cloud Function hace el JSON.parse y lo escribe
   en Firestore.
   ====================================================================== */

export function listDocuments() {
  return request(ENDPOINTS.documents, { inProject: true });
}

/**
 * Documentos guardados con la versión anterior de la función de Storage:
 * apuntaban a URL de descarga de Firebase Storage con token, que ya no son
 * públicas. Se cambian por la URL equivalente servida por nuestro servidor.
 *   https://<storage>/v0/b/<bucket>/o/users%2F<uid>%2Fprojects%2F<id>%2Fuploads%2F<nombre>?alt=media&token=…
 *   -> /api/uploads/<nombre>/content?project=<id>
 */
const LEGACY_STORAGE_URL = /https?:\/\/[^/\s"'()\\]+\/v0\/b\/[^/\s"'()\\]+\/o\/users%2F[^%\s"'()\\]+%2Fprojects%2F([A-Za-z0-9_-]+)%2Fuploads%2F([^?#\s"'()\\]+)(?:\?[^\s"'()\\]*)?/g;

function migrateLegacyUrls(document) {
  if (!document || typeof document !== 'object') return document;
  const text = JSON.stringify(document);
  if (!LEGACY_STORAGE_URL.test(text)) return document;
  LEGACY_STORAGE_URL.lastIndex = 0;
  return JSON.parse(text.replace(LEGACY_STORAGE_URL, (match, projectId, name) =>
    `${ENDPOINTS.uploads}/${name}/content?project=${encodeURIComponent(projectId)}`));
}

export async function loadDocument(kind) {
  const result = await request(`${ENDPOINTS.documents}/${encodeURIComponent(kind)}`, { inProject: true });
  if (result.document) result.document = migrateLegacyUrls(result.document);
  return result;
}

export function saveDocument(kind, doc) {
  return request(`${ENDPOINTS.documents}/${encodeURIComponent(kind)}`, {
    method: 'POST',
    inProject: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: JSON.stringify(doc, null, 2) })
  });
}

/* ======================================================================
   1b. PROYECTOS DEL USUARIO
   ----------------------------------------------------------------------
   Hoy (archivos JSON): solo existe "default"; crear, renombrar o borrar
   responde 501.
   Producción: la Cloud Function, reenviada tal cual por el servidor.

   Contrato:
     GET    /api/projects          -> { ok, projects: [{ id, name, createdAt, updatedAt }] }
     POST   /api/projects          <- { name }  -> { ok, project: { id, name } }
     PATCH  /api/projects/<id>     <- { name }  -> { ok, project: { id, name } }
     DELETE /api/projects/<id>     -> { ok, id }   (borra también sus documentos)
   ====================================================================== */

export function listProjects() {
  return request(ENDPOINTS.projects);
}

export function createProjectRequest(name) {
  return request(ENDPOINTS.projects, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name })
  });
}

export function renameProjectRequest(id, name) {
  return request(`${ENDPOINTS.projects}/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name })
  });
}

export function deleteProjectRequest(id) {
  return request(`${ENDPOINTS.projects}/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/* ======================================================================
   2. ARCHIVOS SUBIDOS
   ----------------------------------------------------------------------
   Hoy: carpeta pública del servidor.
   Producción: Firebase Storage a través de una Cloud Function. El servidor
   reenvía estas peticiones tal cual (Authorization, X-Project-Id y las
   cabeceras del archivo). La función guarda en
   users/{uid}/projects/{proyecto}/uploads/. El navegador nunca habla con
   Storage: las imágenes se muestran con /api/uploads/<nombre>/content, que
   el servidor pide a la función con el token de la cookie de /api/session.

   El cuerpo es el binario tal cual y los datos van en cabeceras, así que no
   hace falta multipart ni base64 (y lo que llega al bucket son esos mismos
   bytes):
     X-File-Name     nombre original, codificado (las cabeceras son ASCII)
     X-Derived-From  al guardar una versión editada: nombre del original
     X-File-Ext      extensión de la versión editada (.png / .jpg)

   Contrato:
     GET    /api/uploads                 -> { ok, backend, files: [...], limits, usage }
     POST   /api/uploads                 <- bytes  -> { ok, name, bytes, replaced }
     DELETE /api/uploads/<name>          -> { ok, name }
     GET    /api/uploads/<name>/content  -> los bytes (local: redirección a /uploads/)
   En local cada archivo trae `url`; con Storage la pone core/uploads.js.
   ====================================================================== */

export function listUploads() {
  return request(ENDPOINTS.uploads, { inProject: true });
}

/** Sube un archivo elegido por el usuario. */
export function uploadFileRequest(file) {
  return request(ENDPOINTS.uploads, {
    method: 'POST',
    inProject: true,
    headers: {
      'X-File-Name': encodeURIComponent(file.name),
      'Content-Type': file.type || 'application/octet-stream'
    },
    body: file
  });
}

/**
 * Sube una versión editada (opacidad o desenfoque ya aplicados).
 * El servidor pone el nombre y borra las ediciones anteriores del mismo
 * original, de modo que solo quedan el original y la última versión.
 */
export function uploadDerivedRequest(blob, { derivedFrom, extension = '.png', type = 'image/png' } = {}) {
  return request(ENDPOINTS.uploads, {
    method: 'POST',
    inProject: true,
    headers: {
      'X-Derived-From': encodeURIComponent(derivedFrom),
      'X-File-Ext': extension,
      'Content-Type': type
    },
    body: blob
  });
}

export function deleteUploadRequest(name) {
  return request(`${ENDPOINTS.uploads}/${encodeURIComponent(name)}`, { method: 'DELETE', inProject: true });
}

/* ======================================================================
   3. PROVEEDOR EXTERNO
   ----------------------------------------------------------------------
   Secciones de HTML y catálogo de utilidades. No llevan token: es contenido
   del proveedor, no del usuario. El servidor hace de intermediario para que no
   haya CORS y para que la URL (y su posible clave) no salgan al navegador.

   Contrato:
     GET /api/custom-html -> { ok, source, configured, document }
     GET /api/plugins     -> { ok, source, configured, document }
   ====================================================================== */

export function fetchProviderDocument(kind) {
  const url = ENDPOINTS.provider[kind];
  if (!url) return Promise.resolve({ error: `Unknown provider "${kind}".`, status: 0 });
  return request(url, { authenticated: false });
}

/* ======================================================================
   4. ESTADO DEL SERVIDOR
   ====================================================================== */

export function fetchHealth() {
  return request(ENDPOINTS.health, { authenticated: false });
}

/**
 * Configuración web de Firebase para la pantalla de acceso (no es secreta).
 *   -> { ok, enabled: true, config, authEmulatorUrl? } | { ok, enabled: false }
 */
export function fetchFirebaseConfig() {
  return request(ENDPOINTS.firebaseConfig, { authenticated: false });
}

/**
 * Sesión para las imágenes: el servidor guarda el token en una cookie HttpOnly
 * que solo viaja a /api/uploads (ver server/routes/session.js).
 */
export function openMediaSessionRequest(token) {
  return request(ENDPOINTS.session, {
    method: 'POST',
    authenticated: false,
    headers: { Authorization: `Bearer ${token}` }
  });
}

export function closeMediaSessionRequest() {
  return request(ENDPOINTS.session, { method: 'DELETE', authenticated: false });
}
