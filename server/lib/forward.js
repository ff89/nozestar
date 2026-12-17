/**
 * Reenvío de peticiones TAL CUAL.
 *
 * Es la pieza clave del paso a producción: cuando los documentos viven en
 * Firestore, este servidor no interpreta nada. Recibe la petición del navegador
 * y la repite contra la Cloud Function con el mismo método, el mismo cuerpo
 * (bytes sin tocar) y las cabeceras que importan, empezando por Authorization.
 * Quien valida el token y decide qué se puede leer o escribir es la función;
 * aquí no se parsea el JSON ni se mira el contenido.
 *
 * Así el navegador nunca ve la URL de la función ni necesita credenciales de
 * nube, y cambiar de proveedor es cambiar una variable de entorno.
 */

/** Lo que se pasa de la petición original. El resto se descarta a propósito. */
const REQUEST_HEADERS = [
  'authorization',   // token de Firebase: imprescindible
  'content-type',
  'accept',
  'accept-language',
  'x-request-id',    // trazabilidad, si la hay
  'x-project-id',    // proyecto activo; la función usa "default" si no llega
  'if-none-match'    // caché de los archivos: la función responde 304
];

/**
 * Lo que se devuelve de la respuesta de la función. Las de seguridad van con
 * el contenido de los archivos (nosniff y, en los SVG, una política que impide
 * ejecutar scripts).
 */
const RESPONSE_HEADERS = [
  'content-type',
  'cache-control',
  'etag',
  'last-modified',
  'x-request-id',
  'location',
  'content-disposition',
  'content-security-policy',
  'x-content-type-options'
];

const METHODS_WITHOUT_BODY = new Set(['GET', 'HEAD']);

export function joinUrl(...parts) {
  return parts
    .filter((part) => part !== undefined && part !== null && part !== '')
    .map((part, index) => (index === 0 ? String(part).replace(/\/+$/, '') : String(part).replace(/^\/+|\/+$/g, '')))
    .join('/');
}

/**
 * Cabeceras para la función. Las de `extraHeaders` las pone ESTE servidor (p. ej.
 * X-Backend-Key): si el navegador manda una cabecera con ese nombre se descarta,
 * porque no está en REQUEST_HEADERS. `passHeaders` añade a la lista cerrada las
 * propias de una ruta (p. ej. X-File-Name en las subidas).
 */
function pickRequestHeaders(req, extraHeaders = {}, passHeaders = []) {
  const headers = {};
  [...REQUEST_HEADERS, ...passHeaders].forEach((name) => {
    const value = req.get(name);
    if (value) headers[name] = value;
  });
  Object.entries(extraHeaders).forEach(([name, value]) => {
    if (value) headers[name.toLowerCase()] = String(value);
  });
  return headers;
}

/**
 * Repite `req` contra `targetUrl` y copia la respuesta en `res`.
 * El cuerpo debe venir ya en crudo (express.raw) para poder pasarlo intacto.
 */
export async function forwardRequest(req, res, targetUrl, { timeoutMs = 15000, queryFrom = req, extraHeaders = {}, passHeaders = [] } = {}) {
  const url = new URL(targetUrl);
  Object.entries(queryFrom.query || {}).forEach(([key, value]) => {
    if (Array.isArray(value)) value.forEach((item) => url.searchParams.append(key, String(item)));
    else if (value !== undefined) url.searchParams.set(key, String(value));
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const hasBody = !METHODS_WITHOUT_BODY.has(req.method.toUpperCase());
    const response = await fetch(url, {
      method: req.method,
      headers: pickRequestHeaders(req, extraHeaders, passHeaders),
      // Buffer tal cual: ni se lee ni se vuelve a serializar
      body: hasBody && Buffer.isBuffer(req.body) && req.body.length ? req.body : undefined,
      signal: controller.signal,
      redirect: 'manual'
    });

    RESPONSE_HEADERS.forEach((name) => {
      const value = response.headers.get(name);
      if (value) res.set(name, value);
    });

    const payload = Buffer.from(await response.arrayBuffer());
    res.status(response.status);
    return payload.length ? res.send(payload) : res.end();
  } catch (error) {
    const aborted = error?.name === 'AbortError';
    console.error(`[forward] ${req.method} ${url.pathname} failed:`, error?.message || error);
    return res.status(aborted ? 504 : 502).json({
      ok: false,
      error: aborted
        ? 'The service took too long to answer.'
        : 'The service could not be reached.'
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Llama a una función con las credenciales de la petición original (sin su
 * cuerpo) y devuelve el resultado en vez de responder. Para los pasos previos
 * de una operación, p. ej. borrar los archivos de un proyecto antes que el
 * proyecto.
 *   -> { ok, status, payload, error }
 */
export async function callWithCredentials(req, targetUrl, { method = 'GET', timeoutMs = 15000, extraHeaders = {} } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = pickRequestHeaders(req, extraHeaders);
    delete headers['content-type'];
    const response = await fetch(targetUrl, { method, headers, signal: controller.signal, redirect: 'manual' });
    const payload = await response.json().catch(() => null);
    const ok = response.ok && payload?.ok !== false;
    return {
      ok,
      status: response.status,
      payload,
      error: ok ? null : (payload?.error || `The service replied with ${response.status}.`)
    };
  } catch (error) {
    const aborted = error?.name === 'AbortError';
    console.error(`[forward] ${method} ${targetUrl} failed:`, error?.message || error);
    return {
      ok: false,
      status: aborted ? 504 : 502,
      payload: null,
      error: aborted ? 'The service took too long to answer.' : 'The service could not be reached.'
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Cierra la puerta antes de reenviar, si así se ha configurado. */
export function requireAuthHeader(req, res, next) {
  if (req.get('authorization')) return next();
  return res.status(401).json({
    ok: false,
    error: 'Sign in again: the request carried no credentials.',
    code: 'missing-auth'
  });
}
