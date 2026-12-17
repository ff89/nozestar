import express from 'express';
import { config } from '../config.js';
import { callWithCredentials, forwardRequest, joinUrl, requireAuthHeader } from '../lib/forward.js';

/**
 * Proyectos del usuario (paneles administrativos).
 *
 * Con Firestore cada usuario puede tener varios proyectos y los documentos de
 * cada herramienta viven dentro de uno:
 *   users/{uid}/projects/{projectId}/docs/{kind}
 * El proyecto activo viaja en la cabecera X-Project-Id de las peticiones de
 * /api/documents; si no llega, la función usa "default".
 *
 *   GET    /api/projects          lista (la función crea "default" si no hay)
 *   POST   /api/projects          <- { name }  -> { ok, project: { id, name } }
 *   PATCH  /api/projects/:id      <- { name }  -> renombra
 *   DELETE /api/projects/:id      borra el proyecto, sus documentos y, con la
 *                                 función de Storage, también sus archivos
 *
 *  functions (producción) — se reenvía TAL CUAL a la Cloud Function.
 *  files     (desarrollo) — solo existe "default" (la carpeta projects/);
 *                           crear, renombrar o borrar responde 501. Para probar
 *                           varios proyectos en local, usa los emuladores de
 *                           Firebase (ver readme.md).
 */
export function projectsRouter() {
  const router = express.Router();

  if (config.documents.backend === 'functions') {
    const { cloudFunctionsUrl, projectsPath, timeoutMs, backendKey } = config.documents;
    const target = (...parts) => joinUrl(cloudFunctionsUrl, projectsPath, ...parts);
    const options = { timeoutMs, extraHeaders: { 'x-backend-key': backendKey } };

    router.use(express.raw({ type: () => true, limit: '64kb' }));
    if (config.auth.requireHeader) router.use(requireAuthHeader);

    /*
     * Al borrar un proyecto, primero sus archivos de Storage y después el
     * proyecto en Firestore. En ese orden porque la función de Storage no
     * necesita que el proyecto exista; si fallase al revés, quedarían archivos
     * huérfanos sin forma de llegar a ellos. Si la limpieza falla, el
     * proyecto NO se borra y el usuario puede reintentar.
     */
    if (config.uploads.backend === 'functions') {
      router.delete('/:projectId', async (req, res, next) => {
        const url = joinUrl(config.uploads.functionUrl, 'projects', encodeURIComponent(req.params.projectId), 'uploads');
        const cleanup = await callWithCredentials(req, url, { method: 'DELETE', ...options });
        if (cleanup.ok) return next();
        return res.status(cleanup.status >= 400 ? cleanup.status : 502).json({
          ok: false,
          error: `The project files could not be deleted, so the project was kept (${cleanup.error}).`,
          code: cleanup.payload?.code || 'uploads-cleanup-failed'
        });
      });
    }

    router.all('/', (req, res) => forwardRequest(req, res, target(), options));
    router.all('/:projectId', (req, res) =>
      forwardRequest(req, res, target(encodeURIComponent(req.params.projectId)), options));
    return router;
  }

  // --- Desarrollo: un único proyecto, la carpeta projects/ ---
  router.get('/', (req, res) => {
    res.json({
      ok: true,
      backend: 'files',
      projects: [{ id: 'default', name: 'My project', createdAt: null, updatedAt: null }]
    });
  });

  router.all(['/', '/:projectId'], (req, res) => {
    res.status(501).json({
      ok: false,
      error: 'Several projects need the Firestore backend: set CLOUD_FUNCTIONS_URL (or run the Firebase emulators).',
      code: 'projects-need-functions'
    });
  });

  return router;
}
