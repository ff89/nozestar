import {
  state,
  getCustomSections,
  setCustomSections,
  setCustomProvider,
  getCustomProvider,
  syncCustomPlacements
} from '../../core/store.js';
import { SCHEMA_VERSION, GENERATOR, DOCUMENT_FILES } from '../../core/documents.js';

/**
 * custom.json — el documento de la herramienta Custom HTML.
 *
 * Guarda las secciones que llegan de un proveedor externo: su HTML y su CSS
 * (con sus propias media queries), la copia original tal y como la envió el
 * proveedor y en qué página va cada una.
 *
 * En body.json solo queda un nodo marcador por sección (`tag: "custom-section"`
 * con su `customId`), así que el contenido no se duplica y Appearance puede
 * ordenarlas junto al resto sin poder editarlas.
 */
export const CUSTOM_FORMAT = 'dom-css-studio.custom-html';

/** '*' = todas las páginas · '' = sin colocar · si no, el id de una página. */
function resolvePageTarget(raw) {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const text = String(value ?? '').trim();
  if (!text) return '';
  if (text === '*' || text.toLowerCase() === 'all') return '*';
  const page = state.pages.find((p) => p.slug === text || p.id === text || p.name === text);
  return page ? page.id : '';
}

function normalizeEditable(raw) {
  return {
    texts: raw?.texts !== false,
    images: raw?.images !== false,
    colors: raw?.colors !== false
  };
}

/**
 * Mete en el proyecto lo que ha enviado el proveedor.
 * `overwrite` vuelve a poner el HTML y el CSS originales en las secciones que
 * ya existían (si no, se respeta lo editado aquí).
 */
export function ingestProviderDocument(doc, { overwrite = false, source = null } = {}) {
  const result = { added: 0, updated: 0, kept: 0, warnings: [] };

  if (doc?.format && doc.format !== CUSTOM_FORMAT) {
    result.warnings.push(`The provider sent "${doc.format}"; "${CUSTOM_FORMAT}" was expected.`);
  }
  const incoming = Array.isArray(doc?.sections) ? doc.sections : [];
  if (incoming.length === 0) result.warnings.push('The provider sent no sections.');

  const sections = getCustomSections();
  const byId = new Map(sections.map((section) => [section.id, section]));
  const fetchedAt = new Date().toISOString();

  incoming.forEach((raw, index) => {
    const id = String(raw?.id || '').trim();
    if (!id) {
      result.warnings.push(`Section ${index + 1} has no id and was skipped.`);
      return;
    }

    const providerPage = Array.isArray(raw?.page) ? raw.page.join(',') : String(raw?.page ?? raw?.pageSlug ?? '');
    const html = String(raw?.html || '');
    const css = String(raw?.css || '');
    const existing = byId.get(id);

    if (!existing) {
      const pageId = resolvePageTarget(raw?.page ?? raw?.pageSlug ?? raw?.pages);
      if (providerPage && !pageId && providerPage !== '*') {
        result.warnings.push(`"${raw?.name || id}" points at page "${providerPage}", which does not exist: left unplaced.`);
      }
      sections.push({
        id,
        name: String(raw?.name || id),
        pageId,
        providerPage,
        order: Number.isFinite(Number(raw?.order)) ? Number(raw.order) : index,
        html,
        css,
        providerHtml: html,
        providerCss: css,
        editable: normalizeEditable(raw?.editable),
        fetchedAt
      });
      result.added += 1;
      return;
    }

    existing.name = String(raw?.name || existing.name);
    existing.providerHtml = html;
    existing.providerCss = css;
    existing.providerPage = providerPage;
    existing.editable = normalizeEditable(raw?.editable);
    existing.fetchedAt = fetchedAt;

    if (overwrite) {
      existing.html = html;
      existing.css = css;
      result.updated += 1;
    } else {
      result.kept += 1;
    }
  });

  sections.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  setCustomProvider({
    name: doc?.provider?.name || 'External provider',
    note: doc?.provider?.note || '',
    version: doc?.version || null,
    source,
    fetchedAt
  });

  const placement = syncCustomPlacements();
  result.placed = placement.added;
  result.unplaced = placement.removed;
  return result;
}

/** Secciones que puede editar el usuario, sin la copia del proveedor. */
export function exportSection(section) {
  return {
    id: section.id,
    name: section.name,
    pageId: section.pageId || '',
    providerPage: section.providerPage || '',
    order: section.order ?? 0,
    html: section.html,
    css: section.css,
    editable: { ...section.editable },
    provider: { html: section.providerHtml, css: section.providerCss, fetchedAt: section.fetchedAt || null }
  };
}

function buildCustomDocument(now = new Date()) {
  const sections = getCustomSections();
  const provider = getCustomProvider();

  return {
    format: CUSTOM_FORMAT,
    schemaVersion: SCHEMA_VERSION,
    generator: { ...GENERATOR },
    project: {
      name: state.projectName || 'Untitled project',
      savedAt: now.toISOString(),
      stats: { sections: sections.length }
    },
    provider: provider ? { ...provider } : null,
    conventions: {
      role: 'Sections that come from an external provider, with their own HTML, CSS and media queries.',
      placement: `${DOCUMENT_FILES.body} marks where each one goes with a node of tag "custom-section" carrying its "customId".`,
      pageIdentity: 'pageId is the page id, "*" means every page and an empty string means it is not placed.',
      editing: 'html and css are what you edit here; provider.html and provider.css keep what the provider sent.',
      documents: { ...DOCUMENT_FILES }
    },
    sections: sections.map(exportSection)
  };
}

function loadCustomDocument(doc) {
  const warnings = [];
  if (doc?.format !== CUSTOM_FORMAT) {
    throw new Error(`Unrecognised format: "${CUSTOM_FORMAT}" was expected.`);
  }
  const major = String(doc.schemaVersion || '').split('.')[0];
  if (major !== SCHEMA_VERSION.split('.')[0]) {
    throw new Error(`Schema version ${doc.schemaVersion} is not supported.`);
  }

  const sections = (Array.isArray(doc.sections) ? doc.sections : [])
    .filter((raw) => raw && String(raw.id || '').trim())
    .map((raw, index) => ({
      id: String(raw.id),
      name: String(raw.name || raw.id),
      pageId: String(raw.pageId || ''),
      providerPage: String(raw.providerPage || ''),
      order: Number.isFinite(Number(raw.order)) ? Number(raw.order) : index,
      html: String(raw.html || ''),
      css: String(raw.css || ''),
      providerHtml: String(raw.provider?.html || raw.html || ''),
      providerCss: String(raw.provider?.css || raw.css || ''),
      editable: normalizeEditable(raw.editable),
      fetchedAt: raw.provider?.fetchedAt || null
    }));

  setCustomSections(sections);
  setCustomProvider(doc.provider || null);

  const placement = syncCustomPlacements();
  if (placement.orphans.length) {
    warnings.push(`${placement.orphans.length} placed section(s) are not in this document and show as unavailable: ${placement.orphans.join(', ')}.`);
  }
  return { warnings };
}

export const customDocument = {
  kind: 'custom',
  label: 'Custom HTML',
  fileName: DOCUMENT_FILES.custom,
  format: CUSTOM_FORMAT,
  order: 40,
  build: buildCustomDocument,
  load: loadCustomDocument
};
