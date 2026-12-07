import { state, getHeaderData, setHeaderData, onPageRemoved, findPageById } from '../../core/store.js';
import { SCHEMA_VERSION, GENERATOR, DOCUMENT_FILES, markDirty } from '../../core/documents.js';
import { PAGE_LINK_PATTERN } from '../../core/specialElements.js';

/**
 * header.json — el documento de la herramienta Header.
 *
 * El header no se dibuja elemento a elemento como el cuerpo: se describe con
 * un formulario (logo, un texto breve y los enlaces a las páginas) y de ahí
 * sale el HTML y el CSS ya resueltos, además de los datos en crudo para quien
 * prefiera montarlo a su manera.
 *
 * Es único para todo el proyecto, como el footer.
 */
export const HEADER_FORMAT = 'dom-css-studio.header';

export const HEADER_TEXT_TAGS = [
  { value: 'p', label: 'Paragraph (p)' },
  { value: 'h3', label: 'Subheading (h3)' },
  { value: 'h2', label: 'Heading (h2)' },
  { value: 'h1', label: 'Main heading (h1)' },
  { value: 'span', label: 'Inline text (span)' }
];

export const HEADER_LAYOUTS = [
  { value: 'logo-left', label: 'Logo left, links right' },
  { value: 'stacked', label: 'Stacked and centred' },
  { value: 'links-below', label: 'Logo on top, links below' }
];

export const LOGO_LINK_KINDS = [
  { value: 'none', label: 'Not a link' },
  { value: 'page', label: 'A page of the project' },
  { value: 'url', label: 'An external URL' }
];

function newLinkId() {
  return `lnk-${Date.now().toString(36).slice(-4)}${Math.random().toString(36).slice(2, 6)}`;
}

function defaultStyle() {
  return {
    layout: 'logo-left',
    backgroundColor: '#ffffff',
    textColor: '#0f172a',
    linkColor: '#2563eb',
    maxWidth: '1200px',
    padding: '16px 24px',
    borderBottom: true,
    sticky: false
  };
}

export function createPageLink(page) {
  return { id: newLinkId(), kind: 'page', pageId: page.id, url: '', label: page.name, newTab: false };
}

export function createCustomLink() {
  return { id: newLinkId(), kind: 'url', pageId: '', url: '', label: 'New link', newTab: false };
}

export function createDefaultHeader(pages = []) {
  return {
    logo: {
      src: '',
      alt: '',
      height: 40,
      link: { kind: pages.length ? 'page' : 'none', pageId: pages[0]?.id || '', url: '' }
    },
    text: { tag: 'p', content: '' },
    links: pages.map((page) => createPageLink(page)),
    style: defaultStyle()
  };
}

/** Rellena huecos y descarta enlaces a páginas que ya no existen. */
export function normalizeHeader(raw, pages = []) {
  if (!raw || typeof raw !== 'object') return createDefaultHeader(pages);

  const pageIds = new Set(pages.map((page) => page.id));
  const style = { ...defaultStyle(), ...(raw.style || {}) };
  if (!HEADER_LAYOUTS.some((l) => l.value === style.layout)) style.layout = 'logo-left';
  style.borderBottom = Boolean(style.borderBottom);
  style.sticky = Boolean(style.sticky);

  const logo = { ...createDefaultHeader([]).logo, ...(raw.logo || {}) };
  logo.height = Math.max(12, Math.min(200, Number(logo.height) || 40));
  logo.link = { kind: 'none', pageId: '', url: '', ...(raw.logo?.link || {}) };
  if (!LOGO_LINK_KINDS.some((k) => k.value === logo.link.kind)) logo.link.kind = 'none';
  if (logo.link.kind === 'page' && !pageIds.has(logo.link.pageId)) logo.link.pageId = pages[0]?.id || '';

  const text = { tag: 'p', content: '', ...(raw.text || {}) };
  if (!HEADER_TEXT_TAGS.some((t) => t.value === text.tag)) text.tag = 'p';
  text.content = String(text.content || '');

  const links = (Array.isArray(raw.links) ? raw.links : [])
    .map((link) => ({
      id: link?.id || newLinkId(),
      kind: link?.kind === 'url' ? 'url' : 'page',
      pageId: String(link?.pageId || ''),
      url: String(link?.url || ''),
      label: String(link?.label || ''),
      newTab: Boolean(link?.newTab)
    }))
    .filter((link) => link.kind !== 'page' || pageIds.has(link.pageId));

  return { logo, text, links, style };
}

/** Datos del header listos para usar, creándolos la primera vez. */
export function ensureHeaderData() {
  const header = normalizeHeader(getHeaderData(), state.pages);
  setHeaderData(header);
  return header;
}

export function linkHref(link) {
  if (link.kind === 'page') {
    const page = findPageById(link.pageId);
    return page ? PAGE_LINK_PATTERN.replace('{slug}', page.slug) : '';
  }
  return String(link.url || '').trim();
}

export function linkLabel(link) {
  if (link.label.trim()) return link.label.trim();
  if (link.kind === 'page') return findPageById(link.pageId)?.name || 'Page';
  return link.url || 'Link';
}

function logoHref(header) {
  const link = header.logo.link;
  if (link.kind === 'page') {
    const page = findPageById(link.pageId);
    return page ? PAGE_LINK_PATTERN.replace('{slug}', page.slug) : '';
  }
  if (link.kind === 'url') return String(link.url || '').trim();
  return '';
}

/* ---------- HTML y CSS resueltos ---------- */

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function escapeAttr(value) {
  return escapeHtml(value).replaceAll('"', '&quot;');
}

export function buildHeaderHtml(header) {
  const logoTag = header.logo.src
    ? `<img class="site-header-logo" src="${escapeAttr(header.logo.src)}" alt="${escapeAttr(header.logo.alt)}">`
    : '';
  const href = logoHref(header);
  const brandParts = [];

  if (logoTag) brandParts.push(href ? `<a class="site-header-logo-link" href="${escapeAttr(href)}">${logoTag}</a>` : logoTag);
  if (header.text.content.trim()) {
    const tag = header.text.tag;
    brandParts.push(`<${tag} class="site-header-text">${escapeHtml(header.text.content.trim())}</${tag}>`);
  }

  const links = header.links
    .map((link) => {
      const target = link.newTab ? ' target="_blank" rel="noopener noreferrer"' : '';
      return `        <a class="site-header-link" href="${escapeAttr(linkHref(link))}"${target}>${escapeHtml(linkLabel(link))}</a>`;
    })
    .join('\n');

  const brand = brandParts.length
    ? `      <div class="site-header-brand">\n        ${brandParts.join('\n        ')}\n      </div>\n`
    : '';
  const nav = links
    ? `      <nav class="site-header-nav" aria-label="Main navigation">\n${links}\n      </nav>\n`
    : '';

  return `<header class="site-header">\n    <div class="site-header-inner">\n${brand}${nav}    </div>\n  </header>`;
}

export function buildHeaderCss(header) {
  const s = header.style;
  const rules = [];

  rules.push(`.site-header {
  background-color: ${s.backgroundColor};
  color: ${s.textColor};${s.borderBottom ? '\n  border-bottom: 1px solid #e2e8f0;' : ''}${s.sticky ? '\n  position: sticky;\n  top: 0;\n  z-index: 50;' : ''}
}`);

  const inner = s.layout === 'logo-left'
    ? 'display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 24px;\n  flex-wrap: wrap;'
    : s.layout === 'stacked'
      ? 'display: flex;\n  flex-direction: column;\n  align-items: center;\n  gap: 12px;\n  text-align: center;'
      : 'display: flex;\n  flex-direction: column;\n  align-items: flex-start;\n  gap: 12px;';

  rules.push(`.site-header-inner {
  max-width: ${s.maxWidth};
  margin: 0 auto;
  padding: ${s.padding};
  ${inner}
}`);

  rules.push(`.site-header-brand {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}`);

  if (s.layout === 'stacked') {
    rules.push(`.site-header-brand {
  flex-direction: column;
  gap: 8px;
}`);
  }

  rules.push(`.site-header-logo {
  display: block;
  height: ${header.logo.height}px;
  width: auto;
}`);

  rules.push(`.site-header-logo-link {
  display: inline-flex;
  text-decoration: none;
}`);

  rules.push(`.site-header-text {
  margin: 0;
  color: ${s.textColor};
}`);

  rules.push(`.site-header-nav {
  display: flex;
  align-items: center;
  gap: 18px;
  flex-wrap: wrap;
}`);

  rules.push(`.site-header-link {
  color: ${s.linkColor};
  font-size: 15px;
  text-decoration: none;
}`);

  rules.push(`.site-header-link:hover,
.site-header-link:focus {
  text-decoration: underline;
}`);

  // Como en el resto del proyecto: en móvil todo apilado
  rules.push(`@media (max-width: 480px) {
  .site-header-inner {
    flex-direction: column;
    align-items: ${s.layout === 'stacked' ? 'center' : 'flex-start'};
    gap: 12px;
    padding: 14px 12px;
  }

  .site-header-nav {
    gap: 12px;
  }
}`);

  return rules.join('\n\n');
}

/* ---------- documento ---------- */

function buildHeaderDocument(now = new Date()) {
  const header = ensureHeaderData();

  return {
    format: HEADER_FORMAT,
    schemaVersion: SCHEMA_VERSION,
    generator: { ...GENERATOR },
    project: {
      name: state.projectName || 'Untitled project',
      savedAt: now.toISOString(),
      stats: { links: header.links.length, hasLogo: Boolean(header.logo.src), hasText: Boolean(header.text.content.trim()) }
    },
    conventions: {
      role: 'One header for the whole project: render it on every page, above the body.',
      pageIdentity: 'Page links keep the page "id"; "href" is the resolved link and changes with the slug.',
      pageLinkPattern: PAGE_LINK_PATTERN,
      markup: 'The "html" and "css" fields are ready to drop in; "header" holds the same thing as data.',
      documents: { ...DOCUMENT_FILES }
    },
    header: {
      logo: {
        src: header.logo.src,
        alt: header.logo.alt,
        height: header.logo.height,
        href: logoHref(header),
        link: { ...header.logo.link }
      },
      text: { ...header.text },
      links: header.links.map((link) => ({
        id: link.id,
        kind: link.kind,
        pageId: link.kind === 'page' ? link.pageId : null,
        url: link.kind === 'url' ? link.url : null,
        label: linkLabel(link),
        href: linkHref(link),
        newTab: link.newTab
      })),
      style: { ...header.style }
    },
    html: buildHeaderHtml(header),
    css: buildHeaderCss(header)
  };
}

function loadHeaderDocument(doc) {
  const warnings = [];
  if (doc?.format !== HEADER_FORMAT) {
    throw new Error(`Unrecognised format: "${HEADER_FORMAT}" was expected.`);
  }
  const major = String(doc.schemaVersion || '').split('.')[0];
  if (major !== SCHEMA_VERSION.split('.')[0]) {
    throw new Error(`Schema version ${doc.schemaVersion} is not supported.`);
  }

  const incoming = doc.header || {};
  const before = Array.isArray(incoming.links) ? incoming.links.length : 0;
  const header = normalizeHeader(incoming, state.pages);
  setHeaderData(header);

  const dropped = before - header.links.length;
  if (dropped > 0) warnings.push(`${dropped} link(s) pointed to pages that no longer exist and were dropped.`);

  return { warnings };
}

// Si Pages elimina una página, sus enlaces desaparecen del header
onPageRemoved((pageId) => {
  const header = getHeaderData();
  if (!header) return;

  const before = header.links.length;
  header.links = header.links.filter((link) => link.kind !== 'page' || link.pageId !== pageId);
  let changed = header.links.length !== before;

  if (header.logo.link.kind === 'page' && header.logo.link.pageId === pageId) {
    header.logo.link = { kind: 'none', pageId: '', url: '' };
    changed = true;
  }
  if (changed) markDirty('header');
});

export const headerDocument = {
  kind: 'header',
  label: 'Header',
  fileName: DOCUMENT_FILES.header,
  format: HEADER_FORMAT,
  order: 30,
  build: buildHeaderDocument,
  load: loadHeaderDocument
};
