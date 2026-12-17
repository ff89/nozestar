import path from 'node:path';
import fs from 'node:fs/promises';
import { config } from '../config.js';
import {
  safeUploadName,
  baseNameOf,
  isEditedName,
  derivedName,
  describeEdited,
  isImageName
} from '../lib/uploadNames.js';

export { safeUploadName, derivedName, isEditedName };

/**
 * Archivos subidos en la carpeta pública (desarrollo).
 *
 * Implementa la misma interfaz que el adaptador de S3, así que la ruta no sabe
 * cuál de los dos está usando:
 *   list()                                  -> [{ name, url, bytes, ... }]
 *   save({ buffer, requestedName, ... })    -> { name, url, replaced }
 *   remove(name)                            -> { name }
 *   locate(name)                            -> { url } | null   (para descargar)
 */
const uploadsDir = config.paths.uploadsDir;
const publicPrefix = config.uploads.publicPrefix;

export function publicUrl(name) {
  return `${publicPrefix}${encodeURIComponent(name)}`;
}

async function uniqueName(name) {
  const parsed = path.parse(name);
  let candidate = name;
  let counter = 2;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      await fs.access(path.join(uploadsDir, candidate));
      candidate = `${parsed.name}-${counter}${parsed.ext}`;
      counter += 1;
    } catch {
      return candidate;
    }
  }
}

export async function list() {
  await fs.mkdir(uploadsDir, { recursive: true });
  const names = (await fs.readdir(uploadsDir)).filter((name) => !name.startsWith('.') && name !== 'README.md');

  const files = await Promise.all(names.map(async (name) => {
    const info = await fs.stat(path.join(uploadsDir, name));
    return {
      name,
      url: publicUrl(name),
      bytes: info.size,
      modifiedAt: info.mtime.toISOString(),
      isImage: isImageName(name),
      ...describeEdited(name)
    };
  }));

  files.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
  return files;
}

export async function save({ buffer, requestedName, derivedFrom, requestedExt }) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { status: 400, body: { ok: false, error: 'The request carried no file.' } };
  }

  let name;
  let replaced = [];

  if (derivedFrom) {
    const original = safeUploadName(derivedFrom);
    if (!original) return { status: 400, body: { ok: false, error: 'Invalid original file name.' } };

    name = derivedName(original, requestedExt);
    const base = baseNameOf(original);
    try {
      await fs.mkdir(uploadsDir, { recursive: true });
      replaced = (await fs.readdir(uploadsDir)).filter((file) => isEditedName(file, base) && file !== name);
    } catch {
      replaced = [];
    }
  } else {
    const clean = safeUploadName(requestedName);
    if (!clean) return { status: 400, body: { ok: false, error: 'Unsupported file type or invalid name.' } };
    name = await uniqueName(clean);
  }

  const target = path.join(uploadsDir, name);
  if (path.dirname(target) !== uploadsDir) {
    return { status: 400, body: { ok: false, error: 'Invalid file name.' } };
  }

  try {
    await fs.mkdir(uploadsDir, { recursive: true });
    await fs.writeFile(target, buffer);
    // Solo se conservan el original y esta última edición
    await Promise.all(replaced.map((file) => fs.rm(path.join(uploadsDir, file), { force: true })));
  } catch (error) {
    console.error('[uploads] Could not write the file:', error);
    return { status: 500, body: { ok: false, error: 'The server could not write the file.' } };
  }

  return {
    status: 200,
    body: {
      ok: true,
      name,
      url: publicUrl(name),
      bytes: buffer.length,
      replaced,
      derivedFrom: derivedFrom ? safeUploadName(derivedFrom) : null
    }
  };
}

export async function remove(rawName) {
  const name = safeUploadName(rawName);
  if (!name) return { status: 400, body: { ok: false, error: 'Invalid file name.' } };

  const target = path.join(uploadsDir, name);
  if (path.dirname(target) !== uploadsDir) {
    return { status: 400, body: { ok: false, error: 'Invalid file name.' } };
  }

  try {
    await fs.rm(target);
  } catch {
    return { status: 404, body: { ok: false, error: 'File not found.' } };
  }
  return { status: 200, body: { ok: true, name } };
}

/**
 * En local los archivos los sirve express.static, así que basta con la URL
 * pública. El adaptador de S3 devuelve aquí una URL firmada.
 */
export async function locate(rawName) {
  const name = safeUploadName(rawName);
  if (!name) return null;
  try {
    await fs.access(path.join(uploadsDir, name));
  } catch {
    return null;
  }
  return { name, url: publicUrl(name), redirect: true };
}

export const backendName = 'local';
