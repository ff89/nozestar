import express from 'express';
import { config } from '../config.js';

/**
 * Rutas del proveedor externo (secciones de HTML y catálogo de utilidades).
 *
 * Este servidor hace de intermediario a propósito:
 *  · el navegador no tropieza con CORS ni ve la URL del proveedor,
 *  · si algún día el proveedor pide una clave, se queda aquí,
 *  · y cambiar de proveedor es cambiar PROVIDER_URL.
 *
 * En local lo simula provider-server.js, que corre en otro puerto con los
 * archivos de la carpeta provider/.
 */
async function askProvider(pathName) {
  const url = `${config.provider.baseUrl}${pathName}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.provider.timeoutMs);

  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal
    });
    if (!response.ok) return { error: `The provider replied with ${response.status}.` };
    return { document: await response.json(), source: url };
  } catch (error) {
    const aborted = error?.name === 'AbortError';
    console.warn(`[provider] ${pathName} failed:`, error?.message || error);
    return {
      error: aborted
        ? 'The provider took too long to answer.'
        : 'The provider could not be reached.'
    };
  } finally {
    clearTimeout(timer);
  }
}

export function providerRouter() {
  const router = express.Router();

  const serve = (pathName) => async (req, res) => {
    const result = await askProvider(pathName);
    if (result.error) return res.status(502).json({ ok: false, error: result.error });
    return res.json({
      ok: true,
      source: result.source,
      configured: config.provider.configured,
      document: result.document
    });
  };

  // Secciones de HTML propio
  router.get('/custom-html', serve(config.provider.sectionsPath));
  // Utilidades extra para el menú lateral
  router.get('/plugins', serve(config.provider.utilitiesPath));

  return router;
}
