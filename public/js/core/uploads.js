/**
 * Archivos subidos al servidor (carpeta public/uploads, servida en /uploads/).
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

/**
 * Archivos del proyecto: la lista en memoria y las reglas de nombres.
 *
 * Las peticiones viven en core/requests.js; aquí solo se guarda lo que ha
 * devuelto el servidor y se resuelve a qué original pertenece cada versión
 * editada. `publicPrefix` lo dice el propio servidor, así que funciona igual
 * con la carpeta local que con un bucket S3 detrás.
 */
let cache = { files: [], publicPrefix: '/uploads/', backend: 'local', checkedAt: null, error: null };

export async function refreshUploads() {
  const result = await listUploads();
  cache = result.error
    ? { ...cache, files: [], checkedAt: new Date().toISOString(), error: result.error }
    : {
      files: result.files || [],
      publicPrefix: result.publicPrefix || cache.publicPrefix,
      backend: result.backend || cache.backend,
      checkedAt: new Date().toISOString(),
      error: null
    };
  return cache;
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
  const result = await uploadFileRequest(file);
  if (!result.error) await refreshUploads();
  return result;
}

/**
 * Guarda una versión editada de un archivo ya subido. El servidor elige el
 * nombre y borra las ediciones anteriores de ese original.
 */
export async function uploadDerived(blob, options = {}) {
  const result = await uploadDerivedRequest(blob, options);
  if (!result.error) await refreshUploads();
  return result;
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
  if (!url.startsWith(cache.publicPrefix)) return '';
  try {
    return decodeURIComponent(url.slice(cache.publicPrefix.length));
  } catch {
    return url.slice(cache.publicPrefix.length);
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
  return original ? original.url : `${cache.publicPrefix}${encodeURIComponent(file.editedFrom)}`;
}
