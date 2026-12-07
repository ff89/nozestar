import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.join(__dirname, '..');

/**
 * Configuración de los dos servidores, en un solo sitio.
 *
 * Todo sale de variables de entorno, de modo que pasar de local a producción no
 * toca código: se cambian las variables. Se admite un archivo .env al lado del
 * package.json para las pruebas locales (ver .env.example); en producción se
 * usan las variables del propio entorno, que tienen prioridad.
 *
 * Los dos backends se eligen solos: si hay URL de Cloud Functions se usan, y
 * si hay bucket de S3 se usa; si no, se trabaja con archivos locales.
 */

/** Lector mínimo de .env: KEY=VALOR, sin sustituciones ni comillas raras. */
function loadDotEnv(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return;
  }

  text.split(/\r?\n/).forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    const index = trimmed.indexOf('=');
    if (index === -1) return;

    const key = trimmed.slice(0, index).trim();
    let value = trimmed.slice(index + 1).trim();
    if (/^(".*"|'.*')$/.test(value)) value = value.slice(1, -1);
    // Lo que ya venga del entorno manda sobre el archivo
    if (key && process.env[key] === undefined) process.env[key] = value;
  });
}

loadDotEnv(path.join(rootDir, '.env'));

const number = (value, fallback) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const trimSlash = (value) => String(value || '').replace(/\/+$/, '');

const port = number(process.env.PORT, 3000);
const providerPort = number(process.env.PROVIDER_PORT, 4010);
const cloudFunctionsUrl = trimSlash(process.env.CLOUD_FUNCTIONS_URL);
const s3Bucket = String(process.env.S3_BUCKET || '').trim();

export const config = {
  rootDir,
  port,
  providerPort,

  paths: {
    publicDir: path.join(rootDir, 'public'),
    projectsDir: path.join(rootDir, 'projects'),
    uploadsDir: path.join(rootDir, 'public', 'uploads'),
    providerDir: path.join(rootDir, 'provider')
  },

  limits: {
    // Documentos: JSON del proyecto · Archivos: lo que sube el usuario
    document: process.env.DOCUMENT_LIMIT || '25mb',
    upload: process.env.UPLOAD_LIMIT || '15mb'
  },

  /**
   * Documentos del proyecto.
   * 'files'     — desarrollo: JSON en projects/
   * 'functions' — producción: se reenvía la petición TAL CUAL a la Cloud
   *               Function, que es la única que habla con Firestore.
   */
  documents: {
    backend: process.env.DOCUMENTS_BACKEND || (cloudFunctionsUrl ? 'functions' : 'files'),
    cloudFunctionsUrl,
    // Ruta de la función dentro de esa URL base: <base>/documents/<kind>
    documentsPath: process.env.CLOUD_FUNCTIONS_DOCUMENTS_PATH || '/documents'
  },

  /**
   * Archivos subidos.
   * 'local' — desarrollo: carpeta public/uploads, servida como estática
   * 's3'    — producción: bucket S3 mediado por este servidor (el navegador
   *           nunca habla con S3 directamente)
   */
  uploads: {
    backend: process.env.UPLOADS_BACKEND || (s3Bucket ? 's3' : 'local'),
    // Prefijo público con el que el cliente construye las URL de los archivos
    publicPrefix: process.env.UPLOADS_PUBLIC_PREFIX || '/uploads/',
    s3: {
      bucket: s3Bucket,
      region: process.env.S3_REGION || 'eu-west-1',
      prefix: process.env.S3_PREFIX || 'uploads/',
      // Si se sirve con CloudFront o similar; si no, el servidor firma la URL
      publicBaseUrl: trimSlash(process.env.S3_PUBLIC_BASE_URL),
      signedUrlTtl: number(process.env.S3_SIGNED_URL_TTL, 900)
    }
  },

  /**
   * Proveedor externo (secciones de HTML y catálogo de utilidades).
   * En local lo simula provider-server.js en otro puerto; en producción se
   * apunta PROVIDER_URL al servidor de verdad.
   */
  provider: {
    baseUrl: trimSlash(process.env.PROVIDER_URL) || `http://localhost:${providerPort}`,
    sectionsPath: process.env.PROVIDER_SECTIONS_PATH || '/sections',
    utilitiesPath: process.env.PROVIDER_UTILITIES_PATH || '/utilities',
    // false = estamos hablando con el proveedor simulado de este repositorio
    configured: Boolean(String(process.env.PROVIDER_URL || '').trim()),
    timeoutMs: number(process.env.PROVIDER_TIMEOUT_MS, 8000)
  },

  /** Autenticación: el token lo valida la Cloud Function, aquí solo se pasa. */
  auth: {
    // true = este servidor rechaza lo que venga sin Authorization antes de
    // reenviarlo (ahorra una llamada); la validación real es de Firebase
    requireHeader: process.env.REQUIRE_AUTH_HEADER === 'true'
  }
};

export function describeConfig() {
  return [
    `app server        http://localhost:${config.port}`,
    `documents backend ${config.documents.backend}${config.documents.backend === 'functions' ? ` -> ${config.documents.cloudFunctionsUrl}${config.documents.documentsPath}` : ` -> ${config.paths.projectsDir}`}`,
    `uploads backend   ${config.uploads.backend}${config.uploads.backend === 's3' ? ` -> s3://${config.uploads.s3.bucket}/${config.uploads.s3.prefix}` : ` -> ${config.paths.uploadsDir}`}`,
    `provider          ${config.provider.baseUrl}${config.provider.configured ? '' : ' (local mock)'}`,
    `auth header       ${config.auth.requireHeader ? 'required' : 'optional (dev)'}`
  ];
}
