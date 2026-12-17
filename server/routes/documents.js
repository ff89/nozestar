import express from 'express';
import { config } from '../config.js';
import { forwardRequest, joinUrl, requireAuthHeader } from '../lib/forward.js';
import * as files from '../backends/documents.files.js';

/**
 * Rutas de los documentos del proyecto.
 *
 * Dos modos, misma interfaz para el navegador:
 *
 *  files     (desarrollo) — se leen y escriben JSON en projects/.
 *  functions (producción) — NO se procesa nada: la petición se reenvía tal cual
 *                           a la Cloud Function (functions/src/index.ts), que
 *                           valida el token de Firebase y guarda el documento en
 *                           users/{uid}/projects/{X-Project-Id}/docs/{kind}. El
 *                           cuerpo se recibe en crudo justamente para no tocarlo.
 *
 * El contrato que ve el cliente es el mismo en los dos casos:
 *   GET    /api/documents          lista lo guardado
 *   GET    /api/documents/:kind    un documento
 *   POST   /api/documents/:kind    lo guarda
 */
export function documentsRouter() {
  const router = express.Router();

  if (config.documents.backend === 'functions') {
    const { cloudFunctionsUrl, documentsPath, timeoutMs, backendKey } = config.documents;
    const target = (...parts) => joinUrl(cloudFunctionsUrl, documentsPath, ...parts);
    // X-Backend-Key solo sale si API_SECRET_KEY está definida (si no, se omite)
    const options = { timeoutMs, extraHeaders: { 'x-backend-key': backendKey } };

    // Cuerpo en crudo: se reenvían los bytes exactos que mandó el navegador
    router.use(express.raw({ type: () => true, limit: config.limits.document }));
    if (config.auth.requireHeader) router.use(requireAuthHeader);

    router.all('/', (req, res) => forwardRequest(req, res, target(), options));
    router.all('/:kind', (req, res) => forwardRequest(req, res, target(encodeURIComponent(req.params.kind)), options));
    return router;
  }

  // --- Desarrollo: archivos JSON ---
  router.use(express.json({ limit: config.limits.document }));

  router.get('/', async (req, res) => {
    try {
      res.json({ ok: true, folder: 'projects', files: await files.list() });
    } catch (error) {
      console.error('[documents] Could not list the folder:', error);
      res.status(500).json({ ok: false, error: 'The documents could not be listed.' });
    }
  });

  router.get('/:kind', async (req, res) => {
    const result = await files.read(req.params.kind);
    res.status(result.status).json(result.body);
  });

  router.post('/:kind', async (req, res) => {
    const result = await files.write(req.params.kind, req.body?.content);
    res.status(result.status).json(result.body);
  });

  return router;
}
