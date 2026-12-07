import { authHeaders } from './auth.js';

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
  documents: '/api/documents',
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
 * Resultado normalizado de toda petición:
 *   éxito -> el cuerpo JSON del servidor
 *   error -> { error: 'texto para la interfaz', status, code }
 * Nunca lanza, para que ninguna herramienta tenga que envolver en try/catch.
 */
async function request(url, { method = 'GET', body, headers = {}, authenticated = true, parseJson = true } = {}) {
  const finalHeaders = { Accept: 'application/json', ...headers };

  // Las peticiones a nuestras API van firmadas; las del proveedor no lo necesitan
  if (authenticated) Object.assign(finalHeaders, await authHeaders());

  let response;
  try {
    response = await fetch(url, { method, headers: finalHeaders, body });
  } catch (error) {
    return { error: `The server did not respond (${error.message}).`, status: 0, offline: true };
  }

  let payload = null;
  if (parseJson) {
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
  }

  if (response.status === 401 || response.status === 403) {
    const detail = {
      status: response.status,
      error: payload?.error || 'Your session is no longer valid: sign in again.',
      code: payload?.code || 'unauthenticated'
    };
    reportUnauthorized(detail);
    return detail;
  }

  if (!response.ok || payload?.ok === false) {
    return {
      error: payload?.error || `The server replied with ${response.status}.`,
      status: response.status,
      code: payload?.code || null
    };
  }

  return payload || {};
}

/* ======================================================================
   1. DOCUMENTOS DEL PROYECTO
   ----------------------------------------------------------------------
   Hoy: archivos JSON en el servidor.
   Producción: Firestore a través de una Cloud Function. El servidor reenvía
   estas mismas peticiones tal cual, con la cabecera Authorization incluida.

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
  return request(ENDPOINTS.documents);
}

export function loadDocument(kind) {
  return request(`${ENDPOINTS.documents}/${encodeURIComponent(kind)}`);
}

export function saveDocument(kind, doc) {
  return request(`${ENDPOINTS.documents}/${encodeURIComponent(kind)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: JSON.stringify(doc, null, 2) })
  });
}

/* ======================================================================
   2. ARCHIVOS SUBIDOS
   ----------------------------------------------------------------------
   Hoy: carpeta pública del servidor.
   Producción: bucket S3, SIEMPRE mediado por el servidor. El navegador no
   firma nada ni conoce el bucket; manda los bytes a nuestra API y recibe de
   vuelta la URL con la que mostrar el archivo (pública si hay CDN, o una ruta
   del servidor que redirige a una URL firmada).

   El cuerpo es el binario tal cual y los datos van en cabeceras, así que no
   hace falta multipart ni base64 (y lo que llega al bucket son esos mismos
   bytes):
     X-File-Name     nombre original, codificado (las cabeceras son ASCII)
     X-Derived-From  al guardar una versión editada: nombre del original
     X-File-Ext      extensión de la versión editada (.png / .jpg)

   Contrato:
     GET    /api/uploads                 -> { ok, backend, publicPrefix, files: [...] }
     POST   /api/uploads                 <- bytes  -> { ok, name, url, bytes, replaced }
     DELETE /api/uploads/<name>          -> { ok, name }
     GET    /api/uploads/<name>/content  -> redirección al archivo (URL firmada con S3)
   ====================================================================== */

export function listUploads() {
  return request(ENDPOINTS.uploads);
}

/** Sube un archivo elegido por el usuario. */
export function uploadFileRequest(file) {
  return request(ENDPOINTS.uploads, {
    method: 'POST',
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
    headers: {
      'X-Derived-From': encodeURIComponent(derivedFrom),
      'X-File-Ext': extension,
      'Content-Type': type
    },
    body: blob
  });
}

export function deleteUploadRequest(name) {
  return request(`${ENDPOINTS.uploads}/${encodeURIComponent(name)}`, { method: 'DELETE' });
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
