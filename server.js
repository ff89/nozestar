import express from 'express';
import path from 'node:path';
import { config, describeConfig } from './server/config.js';
import { documentsRouter } from './server/routes/documents.js';
import { uploadsRouter } from './server/routes/uploads.js';
import { providerRouter } from './server/routes/provider.js';

/**
 * Servidor de la aplicación.
 *
 * Sirve la interfaz y hace de único intermediario con el exterior:
 *  · /api/documents  -> archivos JSON (desarrollo) o Cloud Function + Firestore
 *  · /api/uploads    -> carpeta local (desarrollo) o bucket S3
 *  · /api/custom-html y /api/plugins -> proveedor externo (en local, el
 *    servidor simulado de provider-server.js, en otro puerto)
 *
 * El navegador solo conoce estas rutas: cambiar de backend no le afecta.
 * Toda la configuración está en server/config.js, a partir de variables de
 * entorno (.env.example documenta cada una).
 */
const app = express();

// La interfaz y, en desarrollo, los archivos subidos (public/uploads)
app.use(express.static(config.paths.publicDir));

app.get('/', (req, res) => {
  res.sendFile(path.join(config.paths.publicDir, 'index.html'));
});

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

app.use('/api/documents', documentsRouter());
app.use('/api/uploads', uploadsRouter());
app.use('/api', providerRouter());

// Cuerpos mal formados o demasiado grandes: respuesta clara en JSON
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ ok: false, error: 'The request body is not valid JSON.' });
  }
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({
      ok: false,
      error: `Too large (limits: ${config.limits.document} for documents, ${config.limits.upload} for files).`
    });
  }
  console.error('[server]', err);
  return res.status(500).json({ ok: false, error: 'Unexpected server error.' });
});

app.listen(config.port, () => {
  console.log('DOM & CSS Studio');
  describeConfig().forEach((line) => console.log(`  ${line}`));
  if (config.documents.backend === 'files') {
    console.log('  note: documents are files; set CLOUD_FUNCTIONS_URL to use Firestore through Cloud Functions');
  }
  if (config.uploads.backend === 's3') {
    console.log('  note: the S3 backend is prepared but not implemented yet (see server/backends/uploads.s3.js)');
  }
});
