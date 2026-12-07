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
  'x-project-id'     // reservado: por si se trabaja con varios proyectos
];

/** Lo que se devuelve de la respuesta de la función. */
const RESPONSE_HEADERS = ['content-type', 'cache-control', 'etag', 'x-request-id'];

const METHODS_WITHOUT_BODY = new Set(['GET', 'HEAD']);

export function joinUrl(...parts) {
  return parts
    .filter((part) => part !== undefined && part !== null && part !== '')
    .map((part, index) => (index === 0 ? String(part).replace(/\/+$/, '') : String(part).replace(/^\/+|\/+$/g, '')))
    .join('/');
}

function pickRequestHeaders(req) {
  const headers = {};
  REQUEST_HEADERS.forEach((name) => {
    const value = req.get(name);
    if (value) headers[name] = value;
  });
  return headers;
}

/**
 * Repite `req` contra `targetUrl` y copia la respuesta en `res`.
 * El cuerpo debe venir ya en crudo (express.raw) para poder pasarlo intacto.
 */
export async function forwardRequest(req, res, targetUrl, { timeoutMs = 15000, queryFrom = req } = {}) {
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
      headers: pickRequestHeaders(req),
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

/** Cierra la puerta antes de reenviar, si así se ha configurado. */
export function requireAuthHeader(req, res, next) {
  if (req.get('authorization')) return next();
  return res.status(401).json({
    ok: false,
    error: 'Sign in again: the request carried no credentials.',
    code: 'missing-auth'
  });
}
