/**
 * Archivos subidos: carpeta public/uploads en desarrollo, Firebase Storage
 * (a través de la Cloud Function) en producción.
 *
 * Los binarios se envían tal cual en el cuerpo de la peticion y el nombre va en
 * una cabecera codificada, así que no hace falta ninguna librería de multipart
 * ni convertir a base64.
 */
import {
  listUploads,
  uploadFileRequest,
  uploadDerivedRequest,
  deleteUploadRequest
} from './requests.js';
import { formatBytes } from './dom.js';
import { getActiveProjectId } from './project.js';

/**
 * Archivos del proyecto: la lista en memoria y las reglas de nombres.
 *
 * Las peticiones viven en core/requests.js; aquí solo se guarda lo que ha
 * devuelto el servidor y se resuelve a qué original pertenece cada versión
 * editada.
 *
 * URL de cada archivo:
 *  · local                 /uploads/<nombre> (la da el servidor)
 *  · Firebase Storage      /api/uploads/<nombre>/content?project=<id>
 *    La pone este módulo: la función no expone nada del bucket. Los bytes
 *    llegan siempre por nuestro servidor, que pone el token (cookie HttpOnly de
 *    /api/session) y pide el archivo a la función: el navegador nunca habla
 *    con Storage.
 */
const CONTENT_PREFIX = '/api/uploads/';

/** URL servida por nuestro servidor para un archivo del proyecto activo. */
export function contentUrl(name, projectId = getActiveProjectId()) {
  return `${CONTENT_PREFIX}${encodeURIComponent(name)}/content?project=${encodeURIComponent(projectId)}`;
}

/** ¿Las URL las pone el cliente (Storage) o vienen del servidor (local)? */
function usesContentUrls(backend = cache.backend) {
  return backend === 'firebase-storage';
}

/** URL de un archivo por su nombre, según el backend. */
function urlForName(name) {
  return usesContentUrls() ? contentUrl(name) : `${cache.publicPrefix}${encodeURIComponent(name)}`;
}

/** Completa la URL de un archivo si el backend no la trae. */
function withUrl(file) {
  return file && file.name && !file.url ? { ...file, url: urlForName(file.name) } : file;
}
/** Mientras el servidor no diga otra cosa: 15 MB por archivo, sin cuota. */
const DEFAULT_LIMITS = { maxFileBytes: 15 * 1024 * 1024, quotaBytes: null };

let cache = {
  files: [],
  publicPrefix: '/uploads/',
  backend: 'local',
  limits: { ...DEFAULT_LIMITS },
  usedBytes: null,
  checkedAt: null,
  error: null
};

export async function refreshUploads() {
  const result = await listUploads();
  const backend = result.backend || cache.backend;
  cache = result.error
    ? { ...cache, files: [], checkedAt: new Date().toISOString(), error: result.error }
    : {
      files: result.files || [],
      publicPrefix: usesContentUrls(backend) ? CONTENT_PREFIX : (result.publicPrefix || cache.publicPrefix),
      backend,
      limits: { ...DEFAULT_LIMITS, ...(result.limits || {}) },
      // Con Firebase Storage, lo que ocupa el usuario en TODOS sus proyectos
      usedBytes: Number.isFinite(result.usage?.usedBytes) ? result.usage.usedBytes : null,
      checkedAt: new Date().toISOString(),
      error: null
    };
  if (!result.error) cache.files = cache.files.map(withUrl);
  return cache;
}

/** { maxFileBytes, quotaBytes, usedBytes } — quotaBytes y usedBytes pueden ser null. */
export function storageUsage() {
  return { ...cache.limits, usedBytes: cache.usedBytes };
}

/**
 * Comprobación antes de subir: así el usuario sabe al momento por qué no se
 * puede, sin esperar a enviar 15 MB. El servidor y la función lo vuelven a
 * comprobar (esto es solo para avisar antes).
 */
function checkBeforeUpload(size, { label = '', countQuota = true } = {}) {
  const { maxFileBytes, quotaBytes } = cache.limits;
  // Sin etiqueta, la herramienta ya antepone el nombre del archivo al aviso
  const subject = label ? `${label} is` : 'It is';
  if (maxFileBytes && size > maxFileBytes) {
    return { error: `${subject} larger than ${formatBytes(maxFileBytes)} (${formatBytes(size)}).`, code: 'file-too-large', status: 413 };
  }
  if (countQuota && quotaBytes && cache.usedBytes !== null && cache.usedBytes + size > quotaBytes) {
    const free = Math.max(0, quotaBytes - cache.usedBytes);
    return {
      error: `Not enough space: ${formatBytes(free)} left of ${formatBytes(quotaBytes)}. Delete some files first.`,
      code: 'quota-exceeded',
      status: 413
    };
  }
  if (size === 0) return { error: `${subject} empty.`, code: 'empty-file', status: 400 };
  return null;
}

export function uploadedFiles() {
  return cache.files;
}

export function uploadedImages() {
  return cache.files.filter((file) => file.isImage);
}

export function uploadsState() {
  return cache;
}

export async function uploadFile(file) {
  const blocked = checkBeforeUpload(file.size);
  if (blocked) return blocked;
  const result = await uploadFileRequest(file);
  if (!result.error) await refreshUploads();
  return withUrl(result);
}

/**
 * Guarda una versión editada de un archivo ya subido. El servidor elige el
 * nombre y borra las ediciones anteriores de ese original.
 */
export async function uploadDerived(blob, options = {}) {
  // La edición sustituye a la anterior: la cuota la decide la función
  const blocked = checkBeforeUpload(blob.size, { label: 'The edited image', countQuota: false });
  if (blocked) return blocked;
  const result = await uploadDerivedRequest(blob, options);
  if (!result.error) await refreshUploads();
  return withUrl(result);
}

export async function deleteUpload(name) {
  const result = await deleteUploadRequest(name);
  if (!result.error) await refreshUploads();
  return result;
}

/* ---------- ayudas de nombres ---------- */

/**
 * ¿Esta URL es de un archivo nuestro? Se comprueba contra la lista que dio el
 * servidor y, si no está, contra el prefijo público. Con S3 las URL pueden ser
 * de un CDN o rutas firmadas, así que no se puede dar por hecho "/uploads/".
 */
export function isUploadUrl(url) {
  if (typeof url !== 'string' || !url) return false;
  if (cache.files.some((file) => file.url === url)) return true;
  return url.startsWith(cache.publicPrefix) || url.startsWith('/api/uploads/');
}

export function uploadNameFromUrl(url) {
  if (typeof url !== 'string' || !url) return '';
  const known = cache.files.find((file) => file.url === url);
  if (known) return known.name;
  let encoded;
  if (url.startsWith(CONTENT_PREFIX)) {
    // /api/uploads/<nombre>/content?project=…
    const match = url.slice(CONTENT_PREFIX.length).split(/[?#]/)[0].match(/^([^/]+)\/content$/);
    if (!match) return '';
    encoded = match[1];
  } else if (url.startsWith(cache.publicPrefix)) {
    encoded = url.slice(cache.publicPrefix.length).split(/[?#]/)[0];
  } else {
    return '';
  }
  try {
    return decodeURIComponent(encoded);
  } catch {
    return encoded;
  }
}

export function uploadByUrl(url) {
  const known = cache.files.find((file) => file.url === url);
  if (known) return known;
  const name = uploadNameFromUrl(url);
  return cache.files.find((file) => file.name === name) || null;
}

/** El original del que salió una versión editada (o el propio archivo). */
export function originalUrlFor(url) {
  const file = uploadByUrl(url);
  if (!file?.isEdited || !file.editedFrom) return url;
  // Se busca el original en la lista: su URL la decide el servidor
  const original = cache.files.find((candidate) => candidate.name === file.editedFrom);
  return original ? original.url : urlForName(file.editedFrom);
}
