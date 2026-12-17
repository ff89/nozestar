import express from 'express';
import { config } from '../config.js';
import { forwardRequest, joinUrl, requireAuthHeader } from '../lib/forward.js';
import { mediaToken } from './session.js';
import * as local from '../backends/uploads.local.js';
import * as s3 from '../backends/uploads.s3.js';

/**
 * Rutas de los archivos subidos.
 *
 * El navegador siempre habla con este servidor (nunca con el bucket
 * directamente), así que estas rutas no cambian al pasar a producción: solo
 * cambia el backend que tienen debajo.
 *
 *  functions (producción) — NO se procesa nada: la petición se reenvía tal cual
 *                           a la Cloud Function de Storage, con Authorization,
 *                           X-Project-Id y las cabeceras del archivo. Ella valida
 *                           el token y lee o guarda en Firebase Storage. El
 *                           navegador nunca habla con Storage: también los
 *                           bytes de cada archivo vienen de la función, a través
 *                           de GET /api/uploads/<name>/content.
 *  local     (desarrollo) — carpeta public/uploads.
 *
 *   GET    /api/uploads                  lista
 *   POST   /api/uploads                  sube (cuerpo binario, nombre en cabecera)
 *   DELETE /api/uploads/:name            borra
 *   GET    /api/uploads/:name/content    contenido del archivo
 *          Lo pide una etiqueta <img>, que no puede mandar Authorization: el
 *          token sale entonces de la cookie de /api/session y el proyecto de
 *          ?project=<id>.
 *
 * El cuerpo de la subida llega en crudo: ni multipart ni base64, solo los bytes
 * del archivo y un par de cabeceras. Con S3 esos mismos bytes se pasan al
 * bucket sin tocarlos.
 */
const backend = config.uploads.backend === 's3' ? s3 : local;

/** Cabeceras propias de las subidas que también se reenvían. */
const UPLOAD_HEADERS = ['x-file-name', 'x-derived-from', 'x-file-ext'];

/** Las cabeceras solo admiten ASCII: el cliente manda los nombres codificados. */
function decodeHeader(value) {
  if (!value) return '';
  try {
    return decodeURIComponent(value);
  } catch {
    return String(value);
  }
}

const PROJECT_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

/**
 * Para el contenido de un archivo pedido por <img>: el token de la cookie como
 * Authorization y ?project= como X-Project-Id. Si la petición ya trae las
 * cabeceras (fetch de la app), mandan ellas.
 */
function mediaCredentials(req, res, next) {
  if (!req.get('authorization')) {
    const token = mediaToken(req);
    if (token) req.headers.authorization = `Bearer ${token}`;
  }
  const project = String(req.query.project || '');
  if (!req.get('x-project-id') && PROJECT_ID.test(project)) req.headers['x-project-id'] = project;
  next();
}

/** Reenvío a la función de Storage. */
function functionsRouter() {
  const router = express.Router();
  const { functionUrl, functionUploadsPath } = config.uploads;
  const { timeoutMs, backendKey } = config.documents;
  const target = (...parts) => joinUrl(functionUrl, functionUploadsPath, ...parts);
  const options = {
    // Una subida grande tarda: margen extra sobre el de los documentos
    timeoutMs: timeoutMs * 2,
    extraHeaders: { 'x-backend-key': backendKey },
    passHeaders: UPLOAD_HEADERS
  };

  // Cuerpo en crudo: los bytes del archivo llegan intactos a la función
  router.use(express.raw({ type: () => true, limit: config.limits.upload }));
  // Antes de exigir Authorization: aquí puede salir de la cookie
  router.get('/:name/content', mediaCredentials);
  if (config.auth.requireHeader) router.use(requireAuthHeader);

  const name = (req) => encodeURIComponent(req.params.name);
  router.get('/', (req, res) => forwardRequest(req, res, target(), options));
  router.post('/', (req, res) => forwardRequest(req, res, target(), options));
  router.delete('/:name', (req, res) => forwardRequest(req, res, target(name(req)), options));
  // Los bytes vienen de la función (con ETag: 304 si no han cambiado). La
  // consulta (?project=) ya va en X-Project-Id: no se reenvía
  router.get('/:name/content', (req, res) =>
    forwardRequest(req, res, target(name(req), 'content'), { ...options, queryFrom: { query: {} } }));
  return router;
}

export function uploadsRouter() {
  if (config.uploads.backend === 'functions') return functionsRouter();

  const router = express.Router();
  if (config.auth.requireHeader) router.use(requireAuthHeader);

  router.get('/', async (req, res) => {
    try {
      res.json({
        ok: true,
        backend: backend.backendName,
        publicPrefix: config.uploads.publicPrefix,
        files: await backend.list(),
        // En local no hay cuota por usuario: solo el tamaño máximo por archivo
        limits: { maxFileBytes: config.limits.uploadBytes }
      });
    } catch (error) {
      console.error('[uploads] Could not list the files:', error);
      res.status(500).json({ ok: false, error: 'The files could not be listed. Try again in a moment.', code: 'internal' });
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
      res.status(500).json({ ok: false, error: 'The file could not be saved. Try again in a moment.', code: 'internal' });
    }
  });

  router.delete('/:name', async (req, res) => {
    try {
      const result = await backend.remove(req.params.name);
      res.status(result.status).json(result.body);
    } catch (error) {
      console.error('[uploads] Could not delete the file:', error);
      res.status(500).json({ ok: false, error: 'The file could not be deleted. Try again in a moment.', code: 'internal' });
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
      return res.status(500).json({ ok: false, error: 'The file could not be opened. Try again in a moment.', code: 'internal' });
    }
  });

  return router;
}
