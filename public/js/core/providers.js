/**
 * Proveedores externos: el servidor hace de intermediario (/api/custom-html y
 * /api/plugins) y, mientras no se configure uno real, devuelve los ejemplos de
 * la carpeta external/. Aquí solo se piden y se recuerda su estado.
 */
import { fetchProviderDocument } from './requests.js';

/**
 * Proveedor externo: el servidor hace de intermediario (ver core/requests.js) y
 * aquí solo se recuerda el estado de la última consulta para poder mostrarlo.
 * `configured: false` significa que estamos hablando con el proveedor simulado
 * de este repositorio (provider-server.js) y no con uno real.
 */
const states = {
  'custom-html': { fetchedAt: null, source: null, configured: false, error: null },
  plugins: { fetchedAt: null, source: null, configured: false, error: null }
};

export async function fetchProvider(kind) {
  if (!states[kind]) return { error: `Unknown provider "${kind}".` };

  const result = await fetchProviderDocument(kind);
  if (result.error) {
    states[kind] = { ...states[kind], fetchedAt: new Date().toISOString(), error: result.error };
    return { error: result.error };
  }

  states[kind] = {
    fetchedAt: new Date().toISOString(),
    source: result.source || null,
    configured: Boolean(result.configured),
    error: null
  };
  return { document: result.document, source: result.source, configured: Boolean(result.configured) };
}

export function providerState(kind) {
  return states[kind] || { fetchedAt: null, source: null, configured: false, error: null };
}
