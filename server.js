import express from 'express';
import path from 'node:path';
import { config, describeConfig } from './server/config.js';
import { documentsRouter } from './server/routes/documents.js';
import { uploadsRouter } from './server/routes/uploads.js';
import { projectsRouter } from './server/routes/projects.js';
import { providerRouter } from './server/routes/provider.js';
import { sessionRouter } from './server/routes/session.js';

/**
 * Servidor de la aplicación.
 *
 * Sirve la interfaz y hace de único intermediario con el exterior:
 *  · /api/documents  -> archivos JSON (desarrollo) o Cloud Function + Firestore
 *  · /api/projects   -> proyectos del usuario (solo "default" en desarrollo)
 *  · /api/uploads    -> carpeta local (desarrollo) o Cloud Function + Storage
 *  · /api/session    -> cookie para que <img> pueda pedir /api/uploads/…/content
 *  · /api/custom-html y /api/plugins -> proveedor externo (en local, el
 *    servidor simulado de provider-server.js, en otro puerto)
 *
 * El navegador solo conoce estas rutas: cambiar de backend no le afecta.
 * Toda la configuración está en server/config.js, a partir de variables de
 * entorno (.env.example documenta cada una).
 */
const app = express();

/*
 * Páginas:
 *   /      pantalla de acceso (Firebase Auth). Si ya hay sesión, el propio
 *          navegador redirige a /app.
 *   /app   la aplicación. Si no hay sesión, vuelve a /.
 * La sesión vive en el navegador (Firebase la guarda allí), así que estas
 * redirecciones las hace el cliente. Este servidor no valida tokens: reenvía
 * la cabecera Authorization a la Cloud Function, que es quien lo hace.
 */
const sendPage = (file) => (req, res) => {
  res.set('Cache-Control', 'no-cache');
  res.sendFile(path.join(config.paths.publicDir, file));
};

app.get('/', sendPage('login.html'));
app.get('/app', sendPage('index.html'));

// Recursos de la interfaz y, en desarrollo, los archivos subidos (public/uploads).
// index: false para que "/" no sirva index.html en lugar del acceso.
app.use(express.static(config.paths.publicDir, { index: false }));

/** Para comprobaciones de salud del despliegue. */
app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    service: 'dom-css-studio',
    documents: config.documents.backend,
    uploads: config.uploads.backend,
    provider: config.provider.configured ? 'external' : 'local-mock',
    time: new Date().toISOString()
  });
});

/**
 * Configuración web de Firebase para el acceso.
 *   enabled: true   -> el cliente inicia Firebase Auth con `config`
 *   enabled: false  -> desarrollo con archivos locales: se entra sin acceso
 * Con la Cloud Function como backend el acceso es obligatorio: si faltan las
 * variables se responde 503 en vez de dejar entrar sin sesión.
 */
app.get('/api/firebase-config', (req, res) => {
  res.set('Cache-Control', 'no-store');
  const { firebase, documents } = config;

  if (firebase.configured) {
    const web = Object.fromEntries(Object.entries(firebase.web).filter(([, value]) => value));
    return res.json({
      ok: true,
      enabled: true,
      config: web,
      ...(firebase.authEmulatorUrl ? { authEmulatorUrl: firebase.authEmulatorUrl } : {})
    });
  }
  if (documents.backend === 'files') return res.json({ ok: true, enabled: false });

  // Al usuario, un mensaje sin detalles de configuración; el detalle va al log
  console.error('[server] Sign-in requested but FIREBASE_API_KEY, FIREBASE_AUTH_DOMAIN or FIREBASE_PROJECT_ID is missing.');
  return res.status(503).json({
    ok: false,
    error: 'Sign-in is not available right now. Try again later or contact the administrator.',
    code: 'firebase-not-configured'
  });
});

app.use('/api/session', sessionRouter());
app.use('/api/documents', documentsRouter());
app.use('/api/projects', projectsRouter());
app.use('/api/uploads', uploadsRouter());
app.use('/api', providerRouter());

// Cuerpos mal formados o demasiado grandes: respuesta clara en JSON
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ ok: false, error: 'The request body is not valid JSON.' });
  }
  if (err && err.type === 'entity.too.large') {
    const isUpload = req.originalUrl.startsWith('/api/uploads');
    const limit = isUpload ? config.limits.upload : config.limits.document;
    return res.status(413).json({
      ok: false,
      error: isUpload
        ? `The file is larger than ${limit.toUpperCase().replace(/(\d)([A-Z])/, '$1 $2')}.`
        : 'The document is too large to be saved.',
      code: isUpload ? 'file-too-large' : 'document-too-large'
    });
  }
  // El detalle solo al log: nunca rutas, ids ni mensajes internos al navegador
  console.error('[server]', err);
  return res.status(500).json({ ok: false, error: 'Something went wrong on the server. Try again in a moment.', code: 'internal' });
});

app.listen(config.port, () => {
  console.log('DOM & CSS Studio');
  describeConfig().forEach((line) => console.log(`  ${line}`));
  if (config.documents.backend === 'functions' && !config.firebase.configured) {
    console.log('  WARNING: CLOUD_FUNCTIONS_URL is set but FIREBASE_* is not: nobody will be able to sign in');
  }
  if (config.documents.backend === 'files') {
    console.log('  note: documents are files; set CLOUD_FUNCTIONS_URL to use Firestore through Cloud Functions');
  }
  if (config.uploads.backend === 's3') {
    console.log('  note: the S3 backend is prepared but not implemented yet (see server/backends/uploads.s3.js)');
  }
});
