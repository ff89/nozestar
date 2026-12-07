import path from 'node:path';
import fs from 'node:fs/promises';
import { config } from '../config.js';

/**
 * Documentos en archivos JSON (desarrollo).
 *
 * Es el backend que se usa mientras no hay Firestore: cada herramienta escribe
 * su archivo en projects/. La forma de las respuestas es la MISMA que tendrá la
 * Cloud Function, para que el cliente no note el cambio:
 *   GET    /api/documents          -> { ok, files: [...] }
 *   GET    /api/documents/:kind    -> { ok, found, document }
 *   POST   /api/documents/:kind    -> { ok, kind, savedAt }
 */
const projectsDir = config.paths.projectsDir;

/** Un documento por herramienta; los de plugin llegan con id variable. */
export const DOCUMENT_KINDS = {
  site: { file: 'site.json', format: 'dom-css-studio.site', label: 'Pages' },
  body: { file: 'body.json', format: 'dom-css-studio.body-project', label: 'Appearance' },
  header: { file: 'header.json', format: 'dom-css-studio.header', label: 'Header' },
  custom: { file: 'custom.json', format: 'dom-css-studio.custom-html', label: 'Custom HTML' }
};

export const PLUGIN_KIND = /^plugin-[a-z0-9][a-z0-9-]{0,39}$/;

export function kindOf(rawKind) {
  const key = String(rawKind || '').toLowerCase();
  if (Object.prototype.hasOwnProperty.call(DOCUMENT_KINDS, key)) return { key, ...DOCUMENT_KINDS[key] };
  if (PLUGIN_KIND.test(key)) {
    return { key, file: `${key}.json`, format: 'dom-css-studio.plugin', label: `Plugin ${key.slice(7)}` };
  }
  return null;
}

function pathFor(kind) {
  const target = path.join(projectsDir, kind.file);
  // Los nombres son fijos, pero se comprueba igual que no salimos de projects/
  return path.dirname(target) === projectsDir ? target : null;
}

/** Datos de cabecera de un documento, para el panel Home. */
function summarize(doc) {
  const stats = { ...(doc?.project?.stats || {}) };
  if (Array.isArray(doc?.pages) && stats.pages === undefined) stats.pages = doc.pages.length;
  if (Array.isArray(doc?.sections) && stats.sections === undefined) stats.sections = doc.sections.length;
  if (doc?.classes && stats.classes === undefined) stats.classes = Object.keys(doc.classes).length;

  return {
    format: doc?.format || null,
    schemaVersion: doc?.schemaVersion || null,
    generator: doc?.generator?.version || null,
    project: doc?.project?.name || null,
    savedAt: doc?.project?.savedAt || doc?.project?.exportedAt || null,
    stats
  };
}

async function readRaw(kind) {
  const file = pathFor(kind);
  if (!file) return null;
  try {
    const content = await fs.readFile(file, 'utf8');
    const info = await fs.stat(file);
    return { content, bytes: info.size, modifiedAt: info.mtime.toISOString() };
  } catch {
    return null;
  }
}

export async function list() {
  let names = [];
  try {
    await fs.mkdir(projectsDir, { recursive: true });
    names = (await fs.readdir(projectsDir)).filter((name) => name.endsWith('.json'));
  } catch {
    names = [];
  }

  const keys = new Set(Object.keys(DOCUMENT_KINDS));
  names.forEach((name) => {
    const base = name.replace(/\.json$/, '');
    if (PLUGIN_KIND.test(base)) keys.add(base);
  });

  const files = [];
  for (const key of keys) {
    const kind = kindOf(key);
    if (!kind) continue;
    const stored = await readRaw(kind);
    if (!stored) continue;

    let summary;
    try {
      summary = summarize(JSON.parse(stored.content));
    } catch {
      summary = { format: null, error: 'The file is not valid JSON.' };
    }

    files.push({
      kind: key,
      label: kind.label,
      fileName: kind.file,
      bytes: stored.bytes,
      modifiedAt: stored.modifiedAt,
      summary
    });
  }
  return files;
}

export async function read(rawKind) {
  const kind = kindOf(rawKind);
  if (!kind) return { status: 404, body: { ok: false, error: `Unknown document "${rawKind}".` } };

  const stored = await readRaw(kind);
  if (!stored) return { status: 200, body: { ok: true, kind: kind.key, found: false, fileName: kind.file } };

  let document;
  try {
    document = JSON.parse(stored.content);
  } catch {
    return { status: 422, body: { ok: false, error: `${kind.file} is not valid JSON.` } };
  }

  return {
    status: 200,
    body: {
      ok: true,
      kind: kind.key,
      found: true,
      fileName: kind.file,
      bytes: stored.bytes,
      modifiedAt: stored.modifiedAt,
      document
    }
  };
}

export async function write(rawKind, content) {
  const kind = kindOf(rawKind);
  if (!kind) return { status: 404, body: { ok: false, error: `Unknown document "${rawKind}".` } };

  if (typeof content !== 'string' || !content.trim()) {
    return { status: 400, body: { ok: false, error: 'The request carried no document content.' } };
  }

  let parsed;
  try {
    parsed = JSON.parse(content);
  } catch {
    return { status: 400, body: { ok: false, error: 'The document is not valid JSON.' } };
  }
  if (!parsed || typeof parsed.format !== 'string') {
    return { status: 400, body: { ok: false, error: 'The document has no "format" field.' } };
  }
  if (kind.format && parsed.format !== kind.format) {
    return { status: 400, body: { ok: false, error: `Unexpected format for ${kind.file} (expected "${kind.format}").` } };
  }

  const file = pathFor(kind);
  if (!file) return { status: 400, body: { ok: false, error: 'Invalid document path.' } };

  try {
    await fs.mkdir(projectsDir, { recursive: true });
    await fs.writeFile(file, content, 'utf8');
  } catch (error) {
    console.error(`[documents] Could not write ${kind.file}:`, error);
    return { status: 500, body: { ok: false, error: 'The server could not write the document.' } };
  }

  return {
    status: 200,
    body: {
      ok: true,
      kind: kind.key,
      file: `projects/${kind.file}`,
      fileName: kind.file,
      bytes: Buffer.byteLength(content, 'utf8'),
      savedAt: new Date().toISOString()
    }
  };
}
