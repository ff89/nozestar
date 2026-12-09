import express from 'express';
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

/**
 * Proveedor externo SIMULADO.
 *
 * Es un servidor aparte, en su propio puerto, para que el reparto de
 * responsabilidades sea el real: la aplicación no lee estos archivos, los pide
 * por HTTP igual que pedirá los del proveedor de verdad.
 *
 *   npm run provider        solo este servidor (puerto 4010)
 *   npm run dev             los dos a la vez
 *
 * Para dejar de usarlo basta con apuntar PROVIDER_URL al proveedor real: este
 * script se puede borrar sin tocar nada más.
 *
 * Endpoints:
 *   GET /health      estado
 *   GET /sections    secciones de HTML con su CSS y la página donde van
 *   GET /utilities   catálogo de utilidades extra para el menú lateral
 */
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(__dirname, 'provider');

const PORT = Number(process.env.PROVIDER_PORT) || 4010;
const DELAY_MS = Number(process.env.PROVIDER_DELAY_MS) || 0;

const app = express();

app.use((req, res, next) => {
  console.log(`[provider] ${req.method} ${req.url}`);
  // Nada de caché: así se ve el efecto de editar los archivos de provider/
  res.set('Cache-Control', 'no-store');
  next();
});

async function sendData(res, fileName) {
  try {
    const content = await fs.readFile(path.join(dataDir, fileName), 'utf8');
    const document = JSON.parse(content);
    if (DELAY_MS) await new Promise((resolve) => setTimeout(resolve, DELAY_MS));
    res.type('application/json').send(JSON.stringify(document));
  } catch (error) {
    console.error(`[provider] ${fileName} could not be served:`, error.message);
    res.status(500).json({ error: `${fileName} could not be read.` });
  }
}

app.get('/health', (req, res) => {
  res.json({ ok: true, service: 'dom-css-studio-provider', time: new Date().toISOString() });
});

app.get('/sections', (req, res) => sendData(res, 'custom-html.json'));
app.get('/utilities', (req, res) => sendData(res, 'plugins.json'));

app.use((req, res) => {
  res.status(404).json({ error: `Unknown provider endpoint "${req.path}". Try /sections or /utilities.` });
});

app.listen(PORT, () => {
  console.log('DOM & CSS Studio · mock provider');
  console.log(`  listening on  http://localhost:${PORT}`);
  console.log(`  serving from  ${dataDir}`);
  console.log('  endpoints     /health · /sections · /utilities');
});
