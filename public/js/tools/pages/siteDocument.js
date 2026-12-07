import { state, applySitePages, setProjectName } from '../../core/store.js';
import { SCHEMA_VERSION, GENERATOR, DOCUMENT_FILES } from '../../core/documents.js';
import { PAGE_LINK_PATTERN } from '../../core/specialElements.js';

/**
 * site.json — el registro de páginas del proyecto.
 *
 * Es el documento de la herramienta Pages y la lista buena: manda en el orden,
 * el nombre y el slug de cada página. Las demás herramientas (Appearance y, más
 * adelante, Header y Footer) guardan su contenido referenciando estos `id`.
 */
export const SITE_FORMAT = 'dom-css-studio.site';

function buildSiteDocument(now = new Date()) {
  return {
    format: SITE_FORMAT,
    schemaVersion: SCHEMA_VERSION,
    generator: { ...GENERATOR },
    project: {
      name: state.projectName || 'Untitled project',
      savedAt: now.toISOString(),
      pages: state.pages.length
    },
    conventions: {
      role: 'Page registry: the list of pages and their general details.',
      pageIdentity: 'Every other document refers to a page by its "id"; the slug is only for links and file names.',
      pageLinkPattern: PAGE_LINK_PATTERN,
      documents: { ...DOCUMENT_FILES }
    },
    pages: state.pages.map((page, index) => ({
      id: page.id,
      order: index,
      name: page.name,
      slug: page.slug,
      file: PAGE_LINK_PATTERN.replace('{slug}', page.slug),
      title: page.title || '',
      description: page.description || ''
    }))
  };
}

function loadSiteDocument(doc) {
  const warnings = [];
  if (doc?.format !== SITE_FORMAT) {
    throw new Error(`Unrecognised format: "${SITE_FORMAT}" was expected.`);
  }
  const major = String(doc.schemaVersion || '').split('.')[0];
  if (major !== SCHEMA_VERSION.split('.')[0]) {
    throw new Error(`Schema version ${doc.schemaVersion} is not supported.`);
  }

  setProjectName(doc.project?.name);

  const pages = Array.isArray(doc.pages) ? [...doc.pages] : [];
  pages.sort((a, b) => (Number(a?.order) || 0) - (Number(b?.order) || 0));
  if (pages.length === 0) warnings.push('It lists no pages; a first page was created.');

  const result = applySitePages(pages);
  if (result.keptOutsideSite.length) {
    warnings.push(`${result.keptOutsideSite.length} page(s) came from another document and were added back: ${result.keptOutsideSite.join(', ')}.`);
  }
  return { warnings };
}

export const siteDocument = {
  kind: 'site',
  label: 'Pages',
  fileName: DOCUMENT_FILES.site,
  format: SITE_FORMAT,
  order: 10,
  build: buildSiteDocument,
  load: loadSiteDocument
};
