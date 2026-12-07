import path from 'node:path';

/**
 * Reglas de nombres de los archivos subidos, compartidas por los dos backends
 * (carpeta local y bucket S3). Son solo cadenas: ni tocan disco ni red, así
 * que valen igual para una clave de S3 que para un nombre de archivo.
 */
export const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.svg', '.ico']);
export const UPLOAD_EXTENSIONS = new Set([...IMAGE_EXTENSIONS, '.pdf', '.woff', '.woff2', '.txt', '.json', '.csv']);

/** Nombre seguro: sin rutas, en minúsculas, sin acentos y con extensión permitida. */
export function safeUploadName(raw) {
  const parsed = path.parse(path.basename(String(raw || '')));
  const ext = parsed.ext.toLowerCase();
  if (!UPLOAD_EXTENSIONS.has(ext)) return null;

  const base = parsed.name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '');

  if (!base) return null;
  const name = `${base}${ext}`;
  return name.length > 120 ? null : name;
}

export function isImageName(name) {
  return IMAGE_EXTENSIONS.has(path.extname(String(name || '')).toLowerCase());
}

/** El nombre base de un original, quitando el sufijo de edición si lo trae. */
export function baseNameOf(name) {
  return path.parse(String(name || '')).name.replace(/--edit-[^.]*$/, '');
}

/** ¿`name` es una versión editada de `base`? (da igual la extensión) */
export function isEditedName(name, base) {
  return path.parse(String(name || '')).name.startsWith(`${base}--edit-`);
}

/** Nombre de una versión editada: siempre a partir del original. */
export function derivedName(originalName, requestedExt) {
  const parsed = path.parse(originalName);
  const ext = IMAGE_EXTENSIONS.has(String(requestedExt || '').toLowerCase()) ? requestedExt.toLowerCase() : parsed.ext;
  return `${baseNameOf(originalName)}--edit-${Date.now().toString(36)}${ext}`;
}

/** De un nombre a { isEdited, editedFrom }, para que el cliente los distinga. */
export function describeEdited(name) {
  const parsed = path.parse(String(name || ''));
  const match = parsed.name.match(/^(.*)--edit-[^.]*$/);
  return {
    isEdited: Boolean(match),
    editedFrom: match ? `${match[1]}${parsed.ext}` : null
  };
}
