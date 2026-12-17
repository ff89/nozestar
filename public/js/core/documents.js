/**
 * Registro de documentos: el contrato entre herramientas.
 *
 * Cada herramienta declara un documento con su `kind` (que es también el
 * nombre del archivo: site -> site.json), cómo se construye desde el estado
 * y cómo se aplica al cargarlo. El armazón no sabe nada del contenido: pide
 * documentos por `kind` y los guarda o los carga en orden.
 *
 * Añadir header o footer será registrar otro documento aquí.
 */
export const SCHEMA_VERSION = '1.1.0';
export const GENERATOR = { name: 'DOM & CSS Studio', version: '5.0.0' };

/**
 * Nombres de archivo por herramienta (el servidor usa los mismos).
 * El footer no tiene documento propio: se edita en Appearance y viaja dentro
 * de body.json, porque comparte con los cuerpos el registro de clases.
 */
export const DOCUMENT_FILES = {
  site: 'site.json',
  body: 'body.json',
  header: 'header.json',
  custom: 'custom.json'
};

const registry = new Map();

export function registerDocument(definition) {
  if (!definition?.kind) throw new Error('A document needs a kind.');
  registry.set(definition.kind, { order: 50, ...definition });
}

export function getDocumentDef(kind) {
  return registry.get(kind) || null;
}

/** Documentos registrados, en el orden en que deben cargarse. */
export function getDocumentDefs() {
  return [...registry.values()].sort((a, b) => a.order - b.order);
}

export function buildDocument(kind) {
  const def = getDocumentDef(kind);
  if (!def) throw new Error(`There is no document registered for "${kind}".`);
  return def.build();
}

/** Aplica un documento cargado al estado. Devuelve { warnings: [] }. */
export function applyDocument(kind, doc, context = {}) {
  const def = getDocumentDef(kind);
  if (!def) return { warnings: [`Unknown document "${kind}": ignored.`] };
  return def.load(doc, context) || { warnings: [] };
}

/* ---------- cambios sin guardar ---------- */

const dirty = new Set();
const listeners = new Set();

function emit() {
  listeners.forEach((fn) => fn([...dirty]));
}

export function markDirty(kind) {
  if (!kind || dirty.has(kind)) return;
  dirty.add(kind);
  emit();
}

export function clearDirty(kind) {
  if (!dirty.delete(kind)) return;
  emit();
}

export function isDirty(kind) {
  return dirty.has(kind);
}

export function dirtyKinds() {
  return [...dirty];
}

export function onDirtyChange(fn) {
  listeners.add(fn);
  fn([...dirty]);
  return () => listeners.delete(fn);
}
