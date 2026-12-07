import { config } from '../config.js';
import {
  safeUploadName,
  baseNameOf,
  isEditedName,
  derivedName,
  describeEdited,
  isImageName
} from '../lib/uploadNames.js';

/**
 * Archivos subidos en un bucket S3, SIEMPRE mediados por este servidor.
 *
 * El navegador nunca habla con S3: sigue llamando a /api/uploads y es este
 * backend el que lee y escribe en el bucket. Así las credenciales se quedan en
 * el servidor y las reglas de nombres (incluida la de "solo el original y la
 * última edición") son las mismas que en local.
 *
 * ESTADO: preparado, no implementado. La interfaz y el flujo están definidos;
 * falta añadir el SDK y descomentar las llamadas:
 *
 *   npm i @aws-sdk/client-s3 @aws-sdk/s3-request-presigner
 *
 * Variables (ver .env.example):
 *   S3_BUCKET, S3_REGION, S3_PREFIX, S3_PUBLIC_BASE_URL, S3_SIGNED_URL_TTL
 *   y las credenciales por el mecanismo estándar de AWS (variables de entorno,
 *   perfil o rol de la máquina). No se leen aquí a mano a propósito.
 */
const { bucket, region, prefix, publicBaseUrl, signedUrlTtl } = config.uploads.s3;

/** Clave completa dentro del bucket: <prefix><nombre>. */
export function keyFor(name) {
  return `${prefix}${name}`;
}

export function nameFromKey(key) {
  return String(key || '').startsWith(prefix) ? String(key).slice(prefix.length) : String(key || '');
}

/**
 * URL con la que el cliente muestra el archivo.
 * Con CDN delante (S3_PUBLIC_BASE_URL) es una URL pública y estable; sin ella,
 * se devuelve la ruta mediada por este servidor, que responde con una URL
 * firmada de corta duración.
 */
export function publicUrl(name) {
  if (publicBaseUrl) return `${publicBaseUrl}/${encodeURI(keyFor(name))}`;
  return `/api/uploads/${encodeURIComponent(name)}/content`;
}

/** Cliente perezoso: solo se carga el SDK cuando este backend está en uso. */
async function client() {
  try {
    const { S3Client } = await import('@aws-sdk/client-s3');
    return new S3Client({ region });
  } catch (error) {
    throw new Error('The AWS SDK is not installed yet: npm i @aws-sdk/client-s3 @aws-sdk/s3-request-presigner');
  }
}

function notImplemented(operation) {
  return {
    status: 501,
    body: {
      ok: false,
      error: `Uploads on S3 are not wired yet (${operation}). Install the AWS SDK and finish server/backends/uploads.s3.js, or run with UPLOADS_BACKEND=local.`,
      code: 'uploads-backend-not-implemented'
    }
  };
}

/**
 * Lista del bucket, con la MISMA forma que el backend local:
 * [{ name, url, bytes, modifiedAt, isImage, isEdited, editedFrom }]
 *
 * Implementación prevista:
 *   const s3 = await client();
 *   const out = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix }));
 *   return (out.Contents || [])
 *     .filter((object) => object.Key !== prefix)
 *     .map((object) => {
 *       const name = nameFromKey(object.Key);
 *       return {
 *         name,
 *         url: publicUrl(name),
 *         bytes: object.Size,
 *         modifiedAt: object.LastModified.toISOString(),
 *         isImage: isImageName(name),
 *         ...describeEdited(name)
 *       };
 *     })
 *     .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
 */
export async function list() {
  throw new Error('S3 uploads: list() is not implemented yet.');
}

/**
 * Sube un archivo o una versión editada.
 *
 * Implementación prevista:
 *   1. nombre: derivedFrom ? derivedName(safeUploadName(derivedFrom), requestedExt)
 *                          : safeUploadName(requestedName)  (+ sufijo -2, -3… si la clave existe)
 *   2. PutObjectCommand({ Bucket, Key: keyFor(name), Body: buffer, ContentType,
 *                         CacheControl: 'public, max-age=31536000, immutable' })
 *   3. si es una edición: listar el prefijo, quedarse con isEditedName(x, baseNameOf(original))
 *      y borrar esas claves con DeleteObjectsCommand -> así solo quedan el
 *      original y esta última versión, igual que en local.
 *   4. devolver { ok, name, url: publicUrl(name), bytes, replaced, derivedFrom }
 */
export async function save() {
  return notImplemented('save');
}

/**
 * Borra un archivo.
 * Implementación prevista:
 *   await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: keyFor(safeUploadName(name)) }));
 */
export async function remove() {
  return notImplemented('remove');
}

/**
 * Localiza un archivo para descargarlo o mostrarlo.
 *
 * Implementación prevista (sin CDN): URL firmada de corta duración y que la
 * ruta responda con una redirección, de modo que el bucket siga siendo privado.
 *   const url = await getSignedUrl(s3, new GetObjectCommand({ Bucket, Key }), { expiresIn: signedUrlTtl });
 *   return { name, url, redirect: true };
 */
export async function locate() {
  return null;
}

export const backendName = 's3';
export const ready = false;
