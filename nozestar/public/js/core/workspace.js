import { state, beginDocumentLoad, finishDocumentLoad } from './store.js';
import {
  getDocumentDefs,
  getDocumentDef,
  buildDocument,
  applyDocument,
  markDirty,
  clearDirty,
  dirtyKinds
} from './documents.js';
import { listDocuments, loadDocument, saveDocument } from './requests.js';
import { getActiveProjectId, DEFAULT_PROJECT_ID } from './project.js';
import { userStorageKey } from './auth.js';

/**
 * Espacio de trabajo: carga los documentos de todas las herramientas al
 * arrancar, guarda el de una herramienta concreta y mantiene una copia local
 * por si el servidor no está disponible.
 *
 * Ninguna herramienta llama al servidor directamente: piden guardar su `kind`
 * y este módulo se encarga del resto.
 */
const AUTOSAVE_BASE_KEY = 'dom-css-studio.workspace.v2';
const AUTOSAVE_DELAY = 900;

/**
 * Una copia local por usuario y proyecto: si fuese una sola, al abrir un
 * proyecto vacío (o al entrar otro usuario en este navegador) se "recuperaría"
 * el contenido de otro. Sin sesión (desarrollo) y en "default" se conserva la
 * clave de siempre para no perder las copias que ya existían.
 */
function autosaveKeyFor(projectId) {
  const base = userStorageKey(AUTOSAVE_BASE_KEY);
  return projectId === DEFAULT_PROJECT_ID ? base : `${base}:${projectId}`;
}

function autosaveKey() {
  return autosaveKeyFor(getActiveProjectId());
}

/** Borra la copia local de un proyecto (al eliminarlo). */
export function forgetProjectAutosave(projectId) {
  if (!projectId || projectId === DEFAULT_PROJECT_ID) return;
  try {
    localStorage.removeItem(autosaveKeyFor(projectId));
  } catch {
    /* almacenamiento no disponible */
  }
}

let autosaveTimer = null;
let lastServerList = { files: [], checkedAt: null, error: null };

/* ---------- copia local ---------- */

function buildAllDocuments() {
  const documents = {};
  getDocumentDefs().forEach((def) => {
    try {
      documents[def.kind] = buildDocument(def.kind);
    } catch (err) {
      console.warn(`[workspace] ${def.kind} could not be built for the local copy:`, err);
    }
  });
  return documents;
}

function writeAutosave() {
  try {
    localStorage.setItem(autosaveKey(), JSON.stringify({
      savedAt: new Date().toISOString(),
      documents: buildAllDocuments()
    }));
  } catch (err) {
    console.warn('[workspace] The local copy could not be written:', err);
  }
}

function readAutosave() {
  try {
    const raw = localStorage.getItem(autosaveKey());
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function clearAutosave() {
  clearTimeout(autosaveTimer);
  autosaveTimer = null;
  try {
    localStorage.removeItem(autosaveKey());
  } catch {
    /* almacenamiento no disponible */
  }
}

export function scheduleAutosave() {
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => {
    autosaveTimer = null;
    writeAutosave();
  }, AUTOSAVE_DELAY);
}

export function flushAutosave() {
  if (!autosaveTimer) return;
  clearTimeout(autosaveTimer);
  autosaveTimer = null;
  writeAutosave();
}

/* ---------- carga ---------- */

function applyDocuments(documents, result) {
  beginDocumentLoad();
  const context = { hasSite: Boolean(documents.site) };

  getDocumentDefs().forEach((def) => {
    const doc = documents[def.kind];
    if (!doc) return;
    try {
      const out = applyDocument(def.kind, doc, context);
      (out?.warnings || []).forEach((w) => result.warnings.push(`${def.label}: ${w}`));
      result.loaded.push(def.kind);
    } catch (err) {
      result.warnings.push(`${def.label}: ${err.message}`);
    }
  });

  finishDocumentLoad();
}

/**
 * Arranque: documentos del servidor y, si no hay ninguno o no responde, la
 * copia local. Devuelve de dónde salió el proyecto y los avisos de la carga.
 */
export async function loadWorkspace() {
  const result = { source: 'new', loaded: [], missing: [], warnings: [], serverReachable: true };
  const documents = {};

  for (const def of getDocumentDefs()) {
    const response = await loadDocument(def.kind);
    if (response.error) {
      result.serverReachable = false;
      result.warnings.push(`${def.label}: ${response.error}`);
      break;
    }
    if (response.found) documents[def.kind] = response.document;
    else result.missing.push(def.kind);
  }

  if (Object.keys(documents).length > 0) {
    applyDocuments(documents, result);
    result.source = 'server';
    writeAutosave();
    return result;
  }

  const local = readAutosave();
  if (local && local.documents && Object.keys(local.documents).length > 0) {
    applyDocuments(local.documents, result);
    result.source = 'autosave';
    result.savedAt = local.savedAt;
    // Lo recuperado no está en el servidor: queda pendiente de guardar
    Object.keys(local.documents).forEach((kind) => markDirty(kind));
    return result;
  }

  finishDocumentLoad();
  return result;
}

/* ---------- guardado ---------- */

/** Guarda el documento de una herramienta. Devuelve { file, bytes, savedAt } o { error }. */
export async function saveWorkspaceDocument(kind) {
  const def = getDocumentDef(kind);
  if (!def) return { error: `There is no document registered for "${kind}".` };

  let doc;
  try {
    doc = buildDocument(kind);
  } catch (err) {
    return { error: err.message };
  }

  const response = await saveDocument(kind, doc);
  if (response.error) return response;

  clearDirty(kind);
  writeAutosave();
  lastServerList.checkedAt = null; // obliga a releer el estado en Home
  return response;
}

/** Documento tal y como se guardaría ahora (vista previa del diálogo de Appearance). */
export function previewDocument(kind) {
  return buildDocument(kind);
}

/* ---------- estado para Home ---------- */

export async function refreshServerDocuments() {
  const response = await listDocuments();
  lastServerList = {
    files: response.error ? [] : (response.files || []),
    checkedAt: new Date().toISOString(),
    error: response.error || null
  };
  return lastServerList;
}

export function serverDocuments() {
  return lastServerList;
}

export function pendingDocuments() {
  return dirtyKinds();
}

export function workspaceState() {
  return state;
}
