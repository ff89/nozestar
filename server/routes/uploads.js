import express from 'express';
import { config } from '../config.js';
import { requireAuthHeader } from '../lib/forward.js';
import * as local from '../backends/uploads.local.js';
import * as s3 from '../backends/uploads.s3.js';

/**
 * Rutas de los archivos subidos.
 *
 * El navegador siempre habla con este servidor (nunca con S3 directamente), así
 * que estas rutas no cambian al pasar a producción: solo cambia el backend que
 * tienen debajo.
 *
 *   GET    /api/uploads                  lista
 *   POST   /api/uploads                  sube (cuerpo binario, nombre en cabecera)
 *   DELETE /api/uploads/:name            borra
 *   GET    /api/uploads/:name/content    descarga (en S3, URL firmada)
 *
 * El cuerpo de la subida llega en crudo: ni multipart ni base64, solo los bytes
 * del archivo y un par de cabeceras. Con S3 esos mismos bytes se pasan al
 * bucket sin tocarlos.
 */
const backend = config.uploads.backend === 's3' ? s3 : local;

/** Las cabeceras solo admiten ASCII: el cliente manda los nombres codificados. */
function decodeHeader(value) {
  if (!value) return '';
  try {
    return decodeURIComponent(value);
  } catch {
    return String(value);
  }
}

export function uploadsRouter() {
  const router = express.Router();
  if (config.auth.requireHeader) router.use(requireAuthHeader);

  router.get('/', async (req, res) => {
    try {
      res.json({
        ok: true,
        backend: backend.backendName,
        publicPrefix: config.uploads.publicPrefix,
        files: await backend.list()
      });
    } catch (error) {
      console.error('[uploads] Could not list the files:', error);
      res.status(500).json({ ok: false, error: `The uploaded files could not be listed (${error.message}).` });
    }
  });

  router.post('/', express.raw({ type: () => true, limit: config.limits.upload }), async (req, res) => {
    try {
      const result = await backend.save({
        buffer: req.body,
        requestedName: decodeHeader(req.get('X-File-Name')),
        derivedFrom: decodeHeader(req.get('X-Derived-From')),
        requestedExt: String(req.get('X-File-Ext') || '').toLowerCase(),
        contentType: req.get('content-type') || 'application/octet-stream'
      });
      res.status(result.status).json(result.body);
    } catch (error) {
      console.error('[uploads] Could not save the file:', error);
      res.status(500).json({ ok: false, error: `The file could not be saved (${error.message}).` });
    }
  });

  router.delete('/:name', async (req, res) => {
    try {
      const result = await backend.remove(req.params.name);
      res.status(result.status).json(result.body);
    } catch (error) {
      console.error('[uploads] Could not delete the file:', error);
      res.status(500).json({ ok: false, error: `The file could not be deleted (${error.message}).` });
    }
  });

  // Descarga mediada: en local redirige al archivo estático y con S3 a una URL
  // firmada de corta duración, de modo que el bucket siga siendo privado
  router.get('/:name/content', async (req, res) => {
    try {
      const found = await backend.locate(req.params.name);
      if (!found) return res.status(404).json({ ok: false, error: 'File not found.' });
      return res.redirect(302, found.url);
    } catch (error) {
      console.error('[uploads] Could not locate the file:', error);
      return res.status(500).json({ ok: false, error: `The file could not be located (${error.message}).` });
    }
  });

  return router;
}
