import {
  getPresetForTag,
  getElementDef,
  createBodyRootNode,
  createFooterRootNode,
  buildElementNode,
  resolveInsertion,
  supportsText,
  isKnownTag,
  isVoidTag,
  canContain
} from './nodeFactory.js';
import { normalizeClassEntry } from './cssModifier.js';
import { migrateSpecialProps, getDefaultSpecialProps } from './specialElements.js';
import {
  normalizeBehavior,
  behaviorReferencesUid,
  getBehaviorClassNames
} from './behaviors.js';

/* ---------- utilidades ---------- */

/**
 * uid interno de nodo: inmutable y distinto del id HTML (que el usuario puede
 * renombrar). Es la referencia estable para comportamientos y exportación.
 */
export function generateNodeUid() {
  return `n-${Date.now().toString(36).slice(-4)}${Math.random().toString(36).slice(2, 7)}`;
}

export function walkTree(node, fn, parent = null) {
  if (!node) return;
  fn(node, parent);
  (node.children || []).forEach((child) => walkTree(child, fn, node));
}

export function slugify(text, fallback = 'page') {
  const slug = String(text || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || fallback;
}

/** Estilos por defecto del <body>: anchura máxima recomendada y tipografía base. */
export const BODY_DEFAULT_STYLES = {
  maxWidth: '1200px',
  margin: '0 auto',
  padding: '24px 16px',
  fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  fontSize: '16px',
  lineHeight: '1.5',
  color: '#111827',
  backgroundColor: '#ffffff'
};

/** En pantallas pequeñas se recorta el relleno para ganar ancho útil. */
export const BODY_RESPONSIVE_STYLES = {
  md: { padding: '20px 14px' },
  sm: { padding: '16px 12px' }
};

/**
 * El footer es una región aparte del cuerpo, pero se edita igual y comparte el
 * mismo registro de clases. Es único: el mismo para todas las páginas.
 */
export const FOOTER_DEFAULT_STYLES = {
  maxWidth: '1200px',
  margin: '0 auto',
  padding: '32px 16px',
  borderTopWidth: '1px',
  borderTopStyle: 'solid',
  borderTopColor: '#e2e8f0',
  fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  fontSize: '14px',
  lineHeight: '1.6',
  color: '#475569',
  backgroundColor: '#ffffff'
};

export const FOOTER_RESPONSIVE_STYLES = {
  md: { padding: '28px 14px' },
  sm: { padding: '24px 12px' }
};

function createInitialClasses() {
  return {
    'body-base': normalizeClassEntry({
      base: { ...BODY_DEFAULT_STYLES },
      responsive: BODY_RESPONSIVE_STYLES
    }),
    'footer-base': normalizeClassEntry({
      base: { ...FOOTER_DEFAULT_STYLES },
      responsive: FOOTER_RESPONSIVE_STYLES
    })
  };
}

function createFooterRecord(className = 'footer-base') {
  return {
    root: createFooterRootNode({ className, uid: generateNodeUid() }),
    behaviors: []
  };
}

/**
 * Registro de una página. `root` es su <body>: puede nacer vacío (null) cuando
 * la página viene de site.json y su cuerpo lo traerá body.json.
 */
function createPageRecord({ id = null, index = 1, baseClassName = 'body-base', name = '', withBody = true } = {}) {
  const pageId = id || `page-${index}-${Math.random().toString(36).substring(2, 6)}`;
  const pageName = name || (index === 1 ? 'Home' : `Page ${index}`);
  return {
    id: pageId,
    name: pageName,
    slug: slugify(pageName),
    title: '',
    description: '',
    root: withBody ? createBodyRootNode({ pageId, className: baseClassName, uid: generateNodeUid() }) : null,
    behaviors: []
  };
}

/** Clase base de un cuerpo nuevo, con los estilos por defecto del <body>. */
function createBodyClassFor(index) {
  const className = generateUniqueClassName(`body-page-${index}`);
  createClassRule(className, { ...BODY_DEFAULT_STYLES }, BODY_RESPONSIVE_STYLES);
  return className;
}

/** Da cuerpo a una página que no lo tenga (página creada en la herramienta Pages). */
export function ensureBodyForPage(page, indexHint = 1) {
  if (!page || page.root) return page;
  const className = state.classes['body-base'] && !state.pages.some((p) => p !== page && p.root?.classes?.includes('body-base'))
    ? 'body-base'
    : createBodyClassFor(indexHint);
  if (!state.classes[className]) {
    createClassRule(className, { ...BODY_DEFAULT_STYLES }, BODY_RESPONSIVE_STYLES);
  }
  page.root = createBodyRootNode({ pageId: page.id, className, uid: generateNodeUid() });
  if (!Array.isArray(page.behaviors)) page.behaviors = [];
  return page;
}

export function ensurePageBodies() {
  state.pages.forEach((page, index) => ensureBodyForPage(page, index + 1));
}

function buildInitialState() {
  const classes = createInitialClasses();
  const firstPage = createPageRecord({ index: 1, baseClassName: 'body-base' });
  return {
    projectName: 'Untitled project',
    pages: [firstPage],
    selectedPageId: firstPage.id,
    // Footer y header son únicos para todo el proyecto
    footer: createFooterRecord(),
    header: null,
    // Secciones de HTML que llegan del proveedor externo
    customSections: [],
    customProvider: null,
    // Respuestas de las utilidades que llegan como plugin, por id
    pluginData: {},
    classes,
    selectedNodeId: null,
    // Región que se está editando en Appearance: 'body' o 'footer'
    activeRegion: 'body',
    classCounter: 1,
    pageCounter: 1,
    // Estado de VISTA (no se guarda ni se exporta)
    activeBreakpointId: 'base',
    viewportWidth: 0
  };
}

export const state = buildInitialState();

/* ---------- páginas ---------- */

export function getActivePage(currentState = state) {
  if (!Array.isArray(currentState.pages) || currentState.pages.length === 0) {
    const fallback = createPageRecord({ index: 1, baseClassName: 'body-base' });
    currentState.pages = [fallback];
    currentState.selectedPageId = fallback.id;
    return fallback;
  }

  const page = currentState.pages.find((p) => p.id === currentState.selectedPageId) || currentState.pages[0];
  if (!page.root) ensureBodyForPage(page, currentState.pages.indexOf(page) + 1);
  return page;
}

/* ---------- regiones (cuerpo y footer) ---------- */

export const REGIONS = [
  { id: 'body', label: 'Body' },
  { id: 'footer', label: 'Footer' }
];

export function ensureFooter(currentState = state) {
  if (!currentState.footer || typeof currentState.footer !== 'object') {
    currentState.footer = createFooterRecord(currentState.classes?.['footer-base'] ? 'footer-base' : createFooterClass());
  }
  if (!currentState.footer.root) {
    currentState.footer.root = createFooterRootNode({
      className: currentState.classes?.['footer-base'] ? 'footer-base' : createFooterClass(),
      uid: generateNodeUid()
    });
  }
  if (!Array.isArray(currentState.footer.behaviors)) currentState.footer.behaviors = [];
  return currentState.footer;
}

function createFooterClass() {
  return createClassRule('footer-base', { ...FOOTER_DEFAULT_STYLES }, FOOTER_RESPONSIVE_STYLES) || 'footer-base';
}

export function getFooter(currentState = state) {
  return ensureFooter(currentState);
}

export function getActiveRegion(currentState = state) {
  return currentState.activeRegion === 'footer' ? 'footer' : 'body';
}

export function setActiveRegion(regionId) {
  state.activeRegion = regionId === 'footer' ? 'footer' : 'body';
  return state.activeRegion;
}

/** Raíz de una región: el <body> de la página activa o el <footer> compartido. */
export function getRegionRoot(regionId = getActiveRegion(), currentState = state) {
  return regionId === 'footer' ? getFooter(currentState).root : getActivePage(currentState).root;
}

export function getRegionBehaviors(regionId = getActiveRegion(), currentState = state) {
  if (regionId === 'footer') return getFooter(currentState).behaviors;
  return getPageBehaviors(getActivePage(currentState));
}

function setRegionBehaviors(regionId, list) {
  if (regionId === 'footer') getFooter().behaviors = list;
  else getActivePage().behaviors = list;
}

export function getActiveBehaviors(currentState = state) {
  return getRegionBehaviors(getActiveRegion(currentState), currentState);
}

/** Las dos regiones que Appearance pinta a la vez, en orden. */
export function getEditableRegions(currentState = state) {
  const page = getActivePage(currentState);
  const footer = getFooter(currentState);
  return [
    { id: 'body', label: 'Body', note: page.name, root: page.root, behaviors: getPageBehaviors(page) },
    { id: 'footer', label: 'Footer', note: 'shared by every page', root: footer.root, behaviors: footer.behaviors }
  ];
}

export function findNodeRegion(nodeId, currentState = state) {
  if (!nodeId) return null;
  if (findNodeById(getActivePage(currentState).root, nodeId)) return 'body';
  if (findNodeById(getFooter(currentState).root, nodeId)) return 'footer';
  return null;
}

/** Selecciona un nodo esté donde esté y deja activa su región. */
export function selectNodeAnywhere(nodeId) {
  const region = findNodeRegion(nodeId);
  if (!region) {
    state.selectedNodeId = null;
    return null;
  }
  state.activeRegion = region;
  state.selectedNodeId = nodeId;
  return region;
}

export function getActiveTree(currentState = state) {
  return getRegionRoot(getActiveRegion(currentState), currentState);
}

export function findPageById(pageId) {
  return state.pages.find((p) => p.id === pageId) || null;
}

export function ensureUniqueSlug(desired, ignorePage = null) {
  const base = slugify(desired);
  const taken = (slug) => state.pages.some((p) => p !== ignorePage && p.slug === slug);
  if (!taken(base)) return base;
  let counter = 2;
  while (taken(`${base}-${counter}`)) counter += 1;
  return `${base}-${counter}`;
}

export function createPage(customName = '') {
  state.pageCounter += 1;
  const pageNum = state.pageCounter;
  const pageClass = createBodyClassFor(pageNum);

  const newPage = createPageRecord({ index: pageNum, baseClassName: pageClass, name: customName.trim() });
  newPage.slug = ensureUniqueSlug(newPage.name, newPage);

  state.pages.push(newPage);
  state.selectedPageId = newPage.id;
  state.selectedNodeId = null;
  return newPage;
}

export function selectPage(pageId) {
  const target = findPageById(pageId);
  if (!target) return null;

  state.selectedPageId = target.id;
  state.selectedNodeId = null;
  return target;
}

export function updatePageMeta(pageId, { name, slug, title, description } = {}) {
  const page = findPageById(pageId);
  if (!page) return null;

  if (typeof name === 'string' && name.trim()) {
    const previousAutoSlug = slugify(page.name);
    page.name = name.trim();
    // Si el slug seguía el nombre, se actualiza con él
    if (page.slug === previousAutoSlug || page.slug.startsWith(`${previousAutoSlug}-`)) {
      page.slug = ensureUniqueSlug(page.name, page);
    }
  }
  if (typeof slug === 'string' && slug.trim()) {
    page.slug = ensureUniqueSlug(slug, page);
  }
  if (typeof title === 'string') page.title = title.trim();
  if (typeof description === 'string') page.description = description.trim();
  return page;
}

/**
 * Quien guarde referencias a páginas (la utilidad Header, por ejemplo) se
 * apunta aquí para limpiarlas cuando una desaparece. Así el store no necesita
 * conocer la forma de los datos de otras herramientas.
 */
const pageRemovalHandlers = new Set();

export function onPageRemoved(handler) {
  pageRemovalHandlers.add(handler);
  return () => pageRemovalHandlers.delete(handler);
}

export function deletePage(pageId) {
  if (state.pages.length <= 1) return { error: 'The project needs at least one page.' };
  const index = state.pages.findIndex((p) => p.id === pageId);
  if (index === -1) return { error: 'Page not found.' };

  state.pages.splice(index, 1);
  // Los enlaces que apuntaban a esta página se quedan sin destino
  state.pages.forEach((page) => walkTree(page.root, (node) => {
    if (node.tag === 'a' && node.specialProps?.pageId === pageId) node.specialProps.pageId = '';
  }));

  pageRemovalHandlers.forEach((handler) => {
    try {
      handler(pageId);
    } catch (err) {
      console.warn('[store] A page-removal handler failed:', err);
    }
  });

  if (state.selectedPageId === pageId) {
    state.selectedPageId = state.pages[Math.max(0, index - 1)].id;
    state.selectedNodeId = null;
  }
  return { ok: true };
}

/* ---------- secciones de HTML externo ---------- */

export function getCustomSections(currentState = state) {
  if (!Array.isArray(currentState.customSections)) currentState.customSections = [];
  return currentState.customSections;
}

export function setCustomSections(list) {
  state.customSections = Array.isArray(list) ? list : [];
  return state.customSections;
}

export function getCustomProvider(currentState = state) {
  return currentState.customProvider || null;
}

export function setCustomProvider(provider) {
  state.customProvider = provider || null;
  return state.customProvider;
}

export function findCustomSection(sectionId, currentState = state) {
  return getCustomSections(currentState).find((section) => section.id === sectionId) || null;
}

function sectionTargetsPage(section, page) {
  if (!section || !section.pageId) return false;
  return section.pageId === '*' || section.pageId === page.id;
}

/** Nodo marcador: el contenido real vive en custom.json, aquí solo su sitio. */
export function createCustomSectionNode(section) {
  return {
    id: ensureUniqueId(`custom-${section.id}`),
    uid: generateNodeUid(),
    tag: 'custom-section',
    name: section.name || section.id,
    customId: section.id,
    text: '',
    isExpanded: false,
    classes: [],
    activeClass: null,
    activeState: 'base',
    previewState: 'base',
    specialProps: null,
    children: []
  };
}

export function isSectionPlaced(sectionId, currentState = state) {
  return currentState.pages.some((page) => (page.root?.children || [])
    .some((child) => child.tag === 'custom-section' && child.customId === sectionId));
}

export function pagesWithSection(sectionId, currentState = state) {
  return currentState.pages.filter((page) => (page.root?.children || [])
    .some((child) => child.tag === 'custom-section' && child.customId === sectionId));
}

/**
 * Coloca cada sección en la página que le toca y retira las que están donde ya
 * no corresponde. Las secciones desconocidas (su contenido no está cargado) se
 * dejan en su sitio para no perder nada.
 * Se llama al cargar el documento, al traer secciones del proveedor y al
 * cambiar la página de una sección; no en cada repintado.
 */
export function syncCustomPlacements() {
  const sections = getCustomSections();
  const known = new Map(sections.map((section) => [section.id, section]));
  const result = { added: 0, removed: 0, orphans: [] };

  state.pages.forEach((page) => {
    page.root.children = (page.root.children || []).filter((child) => {
      if (child.tag !== 'custom-section') return true;
      const section = known.get(child.customId);
      if (!section) {
        if (!result.orphans.includes(child.customId)) result.orphans.push(child.customId);
        return true;
      }
      if (sectionTargetsPage(section, page)) return true;
      result.removed += 1;
      return false;
    });
  });

  sections.forEach((section) => {
    state.pages.forEach((page) => {
      if (!sectionTargetsPage(section, page)) return;
      const exists = (page.root.children || []).some((child) => child.tag === 'custom-section' && child.customId === section.id);
      if (exists) return;
      page.root.children.push(createCustomSectionNode(section));
      result.added += 1;
    });
  });

  return result;
}

/* ---------- datos de las utilidades que llegan como plugin ---------- */

export function getPluginData(pluginId, currentState = state) {
  if (!currentState.pluginData || typeof currentState.pluginData !== 'object') currentState.pluginData = {};
  if (!currentState.pluginData[pluginId]) currentState.pluginData[pluginId] = {};
  return currentState.pluginData[pluginId];
}

export function setPluginData(pluginId, values) {
  if (!state.pluginData || typeof state.pluginData !== 'object') state.pluginData = {};
  state.pluginData[pluginId] = values && typeof values === 'object' ? values : {};
  return state.pluginData[pluginId];
}

/* ---------- datos de la utilidad Header ---------- */

/**
 * El store solo guarda el objeto: su forma y sus valores por defecto los
 * define tools/header (headerDocument.js).
 */
export function getHeaderData(currentState = state) {
  return currentState.header || null;
}

export function setHeaderData(header) {
  state.header = header || null;
  return state.header;
}

/* ---------- nombres e ids ---------- */

export function sanitizeCssClassName(rawName) {
  if (!rawName || typeof rawName !== 'string') return '';
  let cleaned = rawName
    .trim()
    .toLowerCase()
    .replace(/^\./, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');

  if (!cleaned) return '';
  if (!/^[a-z_-]/.test(cleaned)) {
    cleaned = `cls-${cleaned}`;
  }
  return cleaned;
}

export function sanitizeHtmlId(rawId, fallbackId = 'element') {
  if (!rawId || typeof rawId !== 'string') return fallbackId;
  let cleaned = rawId
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+/, '');

  if (!cleaned) return fallbackId;
  if (!/^[a-zA-Z]/.test(cleaned)) {
    cleaned = `id-${cleaned}`;
  }
  return cleaned;
}

function isIdUsedInTree(id, ignoreNode, current) {
  if (!current) return false;
  if (current !== ignoreNode && current.id === id) return true;
  for (const child of current.children || []) {
    if (isIdUsedInTree(id, ignoreNode, child)) return true;
  }
  return false;
}

/** Un id que ya usa la propia interfaz del editor romperia sus controles. */
function isReservedEditorId(id) {
  if (typeof document === 'undefined') return false;
  const el = document.getElementById(id);
  return Boolean(el && !el.closest('#canvas-root'));
}

function isIdUsed(id, ignoreNode = null) {
  return isReservedEditorId(id) || state.pages.some((page) => isIdUsedInTree(id, ignoreNode, page.root));
}

export function ensureUniqueId(desiredId, ignoreNode = null) {
  const base = sanitizeHtmlId(desiredId, 'node');
  if (!isIdUsed(base, ignoreNode)) return base;

  let counter = 2;
  while (isIdUsed(`${base}-${counter}`, ignoreNode)) {
    counter += 1;
  }
  return `${base}-${counter}`;
}

export function generateUniqueClassName(basePrefix = 'class') {
  const prefix = sanitizeCssClassName(basePrefix) || 'class';
  let candidate = `${prefix}-${state.classCounter}`;
  state.classCounter += 1;

  while (Object.prototype.hasOwnProperty.call(state.classes, candidate)) {
    candidate = `${prefix}-${state.classCounter}`;
    state.classCounter += 1;
  }
  return candidate;
}

/**
 * Crea la regla de una clase si no existía.
 * `responsiveStyles` permite que un preset traiga ya sus ajustes por ancho.
 */
export function createClassRule(className, initialStyles = {}, responsiveStyles = null) {
  const cleanName = sanitizeCssClassName(className);
  if (!cleanName) return null;

  if (!Object.prototype.hasOwnProperty.call(state.classes, cleanName)) {
    state.classes[cleanName] = responsiveStyles
      ? normalizeClassEntry({ base: { ...initialStyles }, responsive: responsiveStyles })
      : normalizeClassEntry(initialStyles);
  }
  return cleanName;
}

/* ---------- búsqueda ---------- */

export function findNodeById(node, id) {
  if (!node || !id) return null;
  if (node.id === id) return node;

  for (const child of node.children || []) {
    const found = findNodeById(child, id);
    if (found) return found;
  }
  return null;
}

export function findNodeByUid(node, uid) {
  if (!node || !uid) return null;
  if (node.uid === uid) return node;
  for (const child of node.children || []) {
    const found = findNodeByUid(child, uid);
    if (found) return found;
  }
  return null;
}

export function findParentNode(currentNode, targetId) {
  if (!currentNode || !Array.isArray(currentNode.children)) return null;

  for (const child of currentNode.children) {
    if (child.id === targetId) return currentNode;
    const found = findParentNode(child, targetId);
    if (found) return found;
  }
  return null;
}

/** Ruta raíz → nodo (incluidos ambos), o null. */
export function findPathToNode(root, targetId) {
  if (!root) return null;
  if (root.id === targetId) return [root];
  for (const child of root.children || []) {
    const sub = findPathToNode(child, targetId);
    if (sub) return [root, ...sub];
  }
  return null;
}

/** Lista plana de nodos de un árbol con su profundidad (para selectores de la UI). */
export function collectTreeNodes(root) {
  const list = [];
  const visit = (node, depth) => {
    list.push({ node, depth });
    (node.children || []).forEach((child) => visit(child, depth + 1));
  };
  if (root) visit(root, 0);
  return list;
}

/* ---------- creación e inserción guiada ---------- */

function createNodeRecord(tag, sharedClassName = null) {
  const preset = getPresetForTag(tag);
  const seq = state.classCounter;
  let className = sharedClassName;
  if (!className) {
    className = generateUniqueClassName(tag);
    createClassRule(className, preset.styles, preset.responsive || null);
  }

  const node = buildElementNode({
    tag,
    className,
    uniqueId: ensureUniqueId(`${tag}-${seq}`),
    sequenceNumber: seq,
    uid: generateNodeUid()
  });

  // Hijos por defecto (p. ej. dos <li> en una lista), compartiendo una clase
  let childClass = null;
  (getElementDef(tag).defaultChildren || []).forEach((childTag) => {
    const child = createNodeRecord(childTag, childClass);
    childClass = childClass || child.classes[0];
    node.children.push(child);
  });
  return node;
}

function getInsertionPath() {
  const root = getActiveTree();
  return (state.selectedNodeId && findPathToNode(root, state.selectedNodeId)) || [root];
}

/** Vista previa de dónde iría `tag` con la selección actual (sin modificar nada). */
export function getInsertionPreview(tag) {
  return resolveInsertion(getInsertionPath(), tag);
}

/**
 * Inserta un elemento donde encaje con la selección actual.
 * Devuelve { node } o { error } con el motivo.
 */
export function addNode(tag) {
  const placement = resolveInsertion(getInsertionPath(), tag);
  if (placement.error) return placement;

  const { parent, index } = placement;
  parent.children = parent.children || [];

  // Un <li> nuevo reutiliza la clase de sus hermanos: los elementos de una
  // misma lista suelen compartir estilo (enfoque orientado a clases)
  const siblingSameTag = tag === 'li' ? parent.children.find((c) => c.tag === 'li' && c.classes?.[0]) : null;
  const newNode = createNodeRecord(tag, siblingSameTag ? siblingSameTag.classes[0] : null);

  parent.children.splice(index, 0, newNode);
  parent.isExpanded = true;
  state.selectedNodeId = newNode.id;
  return { node: newNode };
}

/* ---------- clases del nodo ---------- */

export function assignClassToNode(nodeId, className) {
  const rootTree = getActiveTree();
  const node = findNodeById(rootTree, nodeId);
  const cleanClass = sanitizeCssClassName(className);
  if (!node || !cleanClass) return false;

  if (!Object.prototype.hasOwnProperty.call(state.classes, cleanClass)) {
    state.classes[cleanClass] = normalizeClassEntry({});
  }

  node.classes = Array.isArray(node.classes) ? node.classes : [];
  if (!node.classes.includes(cleanClass)) {
    node.classes.push(cleanClass);
  }

  node.activeClass = cleanClass;
  return true;
}

export function removeClassFromNode(nodeId, className) {
  const rootTree = getActiveTree();
  const node = findNodeById(rootTree, nodeId);
  if (!node || !Array.isArray(node.classes)) return false;

  node.classes = node.classes.filter((cls) => cls !== className);
  if (node.activeClass === className) {
    node.activeClass = node.classes[node.classes.length - 1] || null;
  }
  return true;
}

export function setNodeActiveClass(nodeId, className) {
  const rootTree = getActiveTree();
  const node = findNodeById(rootTree, nodeId);
  if (!node) return false;

  if (className && Object.prototype.hasOwnProperty.call(state.classes, className)) {
    if (!Array.isArray(node.classes)) node.classes = [];
    if (!node.classes.includes(className)) {
      node.classes.push(className);
    }
    node.activeClass = className;
    return true;
  }
  return false;
}

/**
 * Clase sobre la que se editan los estilos del nodo. Si el nodo se quedó sin
 * clases, crea una nueva vacía en vez de ignorar los cambios en silencio.
 */
export function ensureNodeEditableClass(nodeId) {
  const node = findNodeById(getActiveTree(), nodeId);
  if (!node) return null;

  const current = node.activeClass && node.classes?.includes(node.activeClass)
    ? node.activeClass
    : node.classes?.[0];
  if (current) {
    if (!state.classes[current]) state.classes[current] = normalizeClassEntry({});
    node.activeClass = current;
    return current;
  }

  const created = createClassRule(generateUniqueClassName(node.tag), {});
  node.classes = [created];
  node.activeClass = created;
  return created;
}

/* ---------- propiedades del nodo ---------- */

export function updateNodeIdentity(nodeId, { name, id }) {
  const rootTree = getActiveTree();
  const node = findNodeById(rootTree, nodeId);
  if (!node) return null;

  if (typeof name === 'string') {
    node.name = name.trim();
  }

  if (typeof id === 'string' && id.trim() !== '' && node.id !== rootTree.id) {
    const nextId = ensureUniqueId(id, node);
    node.id = nextId;
    if (state.selectedNodeId === nodeId) {
      state.selectedNodeId = nextId;
    }
  }

  return node;
}

/** Solo los elementos de texto aceptan texto propio. */
export function setNodeText(nodeId, text) {
  const node = findNodeById(getActiveTree(), nodeId);
  if (!node || !supportsText(node.tag)) return false;
  node.text = String(text ?? '');
  return true;
}

export function updateNodeSpecialProps(nodeId, patch = {}) {
  const rootTree = getActiveTree();
  const node = findNodeById(rootTree, nodeId);
  if (!node) return null;

  node.specialProps = {
    ...(node.specialProps || getDefaultSpecialProps(node.tag) || {}),
    ...patch
  };
  return node;
}

export function setNodeEditState(nodeId, stateKey) {
  const node = findNodeById(getActiveTree(), nodeId);
  if (node) node.activeState = stateKey || 'base';
  return node;
}

export function setNodePreviewState(nodeId, stateKey) {
  const node = findNodeById(getActiveTree(), nodeId);
  if (node) node.previewState = stateKey || 'base';
  return node;
}

/* ---------- operaciones sobre el árbol ---------- */

export function deleteNode(nodeId) {
  const rootTree = getActiveTree();
  if (!rootTree || !nodeId || nodeId === rootTree.id) return false;

  const parent = findParentNode(rootTree, nodeId);
  if (!parent) return false;

  // Comportamientos que apuntaban (como origen u objetivo) al subárbol borrado
  // ya no tienen sentido: se eliminan. Los basados en selector se conservan.
  const removed = findNodeById(rootTree, nodeId);
  const removedUids = new Set();
  walkTree(removed, (n) => n.uid && removedUids.add(n.uid));
  const region = getActiveRegion();
  setRegionBehaviors(region, getRegionBehaviors(region).filter((bhv) => !behaviorReferencesUid(bhv, removedUids)));

  parent.children = parent.children.filter((child) => child.id !== nodeId);
  // Si la selección estaba dentro de lo borrado, pasa al padre
  if (state.selectedNodeId && !findNodeById(rootTree, state.selectedNodeId)) {
    state.selectedNodeId = parent.id === rootTree.id ? null : parent.id;
  }
  return true;
}

/** Mueve un nodo entre sus hermanos (direction -1 sube, +1 baja). */
export function moveNode(nodeId, direction) {
  const parent = findParentNode(getActiveTree(), nodeId);
  if (!parent) return false;
  const index = parent.children.findIndex((c) => c.id === nodeId);
  const target = index + direction;
  if (index === -1 || target < 0 || target >= parent.children.length) return false;

  const [node] = parent.children.splice(index, 1);
  parent.children.splice(target, 0, node);
  return true;
}

/**
 * Reubica un nodo respecto a otro (arrastrar y soltar).
 * position: 'inside' (último hijo del destino) | 'before' | 'after'.
 * Si el destino no admite hijos, 'inside' pasa a 'after'.
 * Devuelve { ok, node, parent, position } o { error }.
 */
/**
 * Reubica un nodo respecto a otro (arrastrar y soltar).
 * position: 'inside' (último hijo del destino) | 'before' | 'after'.
 * Si el destino no admite hijos, 'inside' pasa a 'after'.
 * Funciona entre regiones: al pasar un elemento del cuerpo al footer (o al
 * revés) sus comportamientos se mudan con él.
 * Devuelve { ok, node, parent, position, region } o { error }.
 */
export function moveNodeToTarget(nodeId, targetId, position = 'inside') {
  if (!nodeId || !targetId) return { error: 'Drag an element onto another one.' };

  const fromRegion = findNodeRegion(nodeId);
  const toRegion = findNodeRegion(targetId);
  if (!fromRegion || !toRegion) return { error: 'Element not found in this page or footer.' };

  const fromRoot = getRegionRoot(fromRegion);
  const toRoot = getRegionRoot(toRegion);
  if (nodeId === fromRoot.id) {
    return { error: fromRegion === 'footer' ? 'The footer cannot be moved.' : 'The page body cannot be moved.' };
  }

  const node = findNodeById(fromRoot, nodeId);
  const target = findNodeById(toRoot, targetId);
  if (!node || !target) return { error: 'Element not found in this page or footer.' };
  if (node === target) return { error: 'Drop it on a different element.' };
  if (findNodeById(node, targetId)) return { error: 'An element cannot be moved inside itself.' };

  let finalPosition = position;
  if (finalPosition === 'inside' && !canContain(target.tag)) finalPosition = 'after';

  let parent;
  let index;

  if (finalPosition === 'inside') {
    parent = target;
    parent.children = parent.children || [];
    index = parent.children.length;
  } else {
    parent = findParentNode(toRoot, target.id);
    if (!parent) return { error: 'A region root has no siblings: drop it inside.' };
    parent.children = parent.children || [];
    index = parent.children.indexOf(target) + (finalPosition === 'after' ? 1 : 0);
  }

  const previousParent = findParentNode(fromRoot, nodeId);
  if (!previousParent) return { error: 'Element not found in this page or footer.' };

  const from = previousParent.children.indexOf(node);
  previousParent.children.splice(from, 1);
  // Mismo padre: al quitarlo antes, los índices posteriores se desplazan uno
  if (previousParent === parent && from < index) index -= 1;

  parent.children.splice(Math.max(0, Math.min(index, parent.children.length)), 0, node);
  parent.isExpanded = true;

  if (fromRegion !== toRegion) moveBehaviorsBetweenRegions(node, fromRegion, toRegion);

  state.activeRegion = toRegion;
  state.selectedNodeId = node.id;

  return { ok: true, node, parent, position: finalPosition, region: toRegion };
}

/** Los comportamientos que apuntan al subárbol movido cambian de lista. */
function moveBehaviorsBetweenRegions(node, fromRegion, toRegion) {
  const uids = new Set();
  walkTree(node, (n) => n.uid && uids.add(n.uid));

  const source = getRegionBehaviors(fromRegion);
  const moved = source.filter((bhv) => behaviorReferencesUid(bhv, uids));
  if (moved.length === 0) return;

  setRegionBehaviors(fromRegion, source.filter((bhv) => !behaviorReferencesUid(bhv, uids)));
  getRegionBehaviors(toRegion).push(...moved);
}

/** Duplica un nodo (con sus hijos) justo después; comparte clases, no comportamientos. */
export function duplicateNode(nodeId) {
  const root = getActiveTree();
  const parent = findParentNode(root, nodeId);
  const original = findNodeById(root, nodeId);
  if (!parent || !original) return null;

  const cloneDeep = (node) => {
    const copy = JSON.parse(JSON.stringify({ ...node, children: [] }));
    copy.uid = generateNodeUid();
    copy.id = ensureUniqueId(`${node.id}-copy`);
    copy.name = node.name ? `${node.name} (copy)` : copy.id;
    copy.children = (node.children || []).map(cloneDeep);
    return copy;
  };

  const clone = cloneDeep(original);
  const index = parent.children.findIndex((c) => c.id === nodeId);
  parent.children.splice(index + 1, 0, clone);
  state.selectedNodeId = clone.id;
  return clone;
}

export function toggleNodeExpand(nodeId) {
  const rootTree = getActiveTree();
  const node = findNodeById(rootTree, nodeId);
  if (node && Array.isArray(node.children) && node.children.length > 0) {
    node.isExpanded = !node.isExpanded;
    return true;
  }
  return false;
}

export function resetTree() {
  const fresh = buildInitialState();
  state.projectName = fresh.projectName;
  state.pages = fresh.pages;
  state.selectedPageId = fresh.selectedPageId;
  state.classes = fresh.classes;
  state.selectedNodeId = fresh.selectedNodeId;
  state.classCounter = fresh.classCounter;
  state.pageCounter = fresh.pageCounter;
  state.footer = fresh.footer;
  state.header = null;
  state.customSections = [];
  state.pluginData = {};
  state.activeRegion = 'body';
}

/** Sustituye el proyecto por uno cargado (ver projectIO.parseProjectDocument). */
export function replaceProject(project) {
  state.projectName = project.projectName || 'Untitled project';
  state.pages = project.pages;
  state.classes = project.classes;
  state.classCounter = project.classCounter || 1;
  state.pageCounter = project.pageCounter || project.pages.length;
  state.selectedPageId = project.pages[0]?.id || null;
  state.selectedNodeId = null;
  ensureStructuralIds(state);
}

/**
 * Migración de estados antiguos o cargados: uid en cada nodo, behaviors y
 * slug en cada página, props especiales al formato actual y, para estados
 * de editor, el previewState del botón movido al nodo.
 */
export function ensureStructuralIds(currentState = state) {
  // El footer puede faltar en proyectos de etapas anteriores
  const footer = ensureFooter(currentState);
  [footer.root].forEach((root) => walkTree(root, (node) => {
    if (!node.uid) node.uid = generateNodeUid();
    if (!Array.isArray(node.children)) node.children = [];
    if (!node.previewState) node.previewState = 'base';
    if (!node.activeState) node.activeState = 'base';
    if (isKnownTag(node.tag)) node.specialProps = migrateSpecialProps(node.tag, node.specialProps);
    if (!supportsText(node.tag)) node.text = '';
    if (isVoidTag(node.tag)) node.children = [];
  }));
  if (currentState.activeRegion !== 'footer') currentState.activeRegion = 'body';

  (currentState.pages || []).forEach((page, index) => {
    if (!Array.isArray(page.behaviors)) page.behaviors = [];
    if (!page.slug) page.slug = slugify(page.name);
    if (typeof page.title !== 'string') page.title = '';
    if (typeof page.description !== 'string') page.description = '';
    if (!page.root) ensureBodyForPage(page, index + 1);
    walkTree(page.root, (node) => {
      if (!node.uid) node.uid = generateNodeUid();
      if (!Array.isArray(node.children)) node.children = [];
      if (!node.previewState) node.previewState = node.specialProps?.previewState || 'base';
      if (!node.activeState) node.activeState = 'base';
      if (isKnownTag(node.tag)) node.specialProps = migrateSpecialProps(node.tag, node.specialProps);
      if (!supportsText(node.tag)) node.text = '';
      if (isVoidTag(node.tag)) node.children = [];
    });
  });
}

/* ===== Comportamientos JS ===== */

export function getPageBehaviors(page = getActivePage()) {
  if (!page) return [];
  if (!Array.isArray(page.behaviors)) page.behaviors = [];
  return page.behaviors;
}

/** Clases de estado que usan los comportamientos del proyecto (para el inspector). */
export function getProjectBehaviorClassNames() {
  const names = new Set();
  const collect = (list) => list.forEach((bhv) => {
    getBehaviorClassNames(bhv).forEach((cls) => names.add(cls));
  });
  state.pages.forEach((page) => collect(getPageBehaviors(page)));
  collect(getFooter().behaviors);
  return [...names].sort();
}

function findBehaviorIndex(list, behaviorId) {
  return list.findIndex((bhv) => bhv.id === behaviorId);
}

/** Los comportamientos viven dentro de su región: sus nodos deben estar ahí. */
function validateBehaviorRefs(root, bhv) {
  for (const ref of [bhv.source, bhv.target]) {
    if (ref?.kind === 'node' && !findNodeByUid(root, ref.uid)) {
      return 'The referenced element is not in this region.';
    }
  }
  return null;
}

export function addBehavior(draft) {
  const region = getActiveRegion();
  const result = normalizeBehavior(draft, { sanitizeClassName: sanitizeCssClassName });
  if (result.error) return result;

  const refError = validateBehaviorRefs(getRegionRoot(region), result.behavior);
  if (refError) return { error: refError };

  getRegionBehaviors(region).push(result.behavior);
  return result;
}

export function updateBehavior(behaviorId, patch = {}) {
  const region = getActiveRegion();
  const list = getRegionBehaviors(region);
  const index = findBehaviorIndex(list, behaviorId);
  if (index === -1) return { error: 'Behavior not found.' };

  const current = list[index];
  const merged = {
    ...current,
    ...patch,
    params: { ...(current.params || {}), ...(patch.params || {}) },
    id: current.id
  };
  const result = normalizeBehavior(merged, { sanitizeClassName: sanitizeCssClassName });
  if (result.error) return result;

  const refError = validateBehaviorRefs(getRegionRoot(region), result.behavior);
  if (refError) return { error: refError };

  list[index] = result.behavior;
  return result;
}

export function removeBehavior(behaviorId) {
  const list = getActiveBehaviors();
  const index = findBehaviorIndex(list, behaviorId);
  if (index === -1) return false;
  list.splice(index, 1);
  return true;
}

/* ===== Carga de documentos (site.json, body.json) =====
 *
 * Las herramientas no se hablan entre ellas: cada una guarda su documento y,
 * al arrancar, el armazón los aplica aquí en orden (primero site, luego body).
 * Las funciones de esta sección son el único punto donde el estado se sustituye
 * por el contenido de un archivo.
 */

export function setProjectName(name) {
  const clean = String(name || '').trim();
  state.projectName = clean || 'Untitled project';
  return state.projectName;
}

function dedupeSlugs() {
  const taken = new Set();
  state.pages.forEach((page) => {
    let slug = slugify(page.slug || page.name);
    let counter = 2;
    while (taken.has(slug)) {
      slug = `${slugify(page.slug || page.name)}-${counter}`;
      counter += 1;
    }
    page.slug = slug;
    taken.add(slug);
  });
}

/** Deja el estado vacío antes de aplicar los documentos del servidor. */
export function beginDocumentLoad() {
  state.pages = [];
  state.classes = {};
  state.classCounter = 1;
  state.pageCounter = 0;
  state.selectedPageId = null;
  state.selectedNodeId = null;
  state.activeRegion = 'body';
  state.footer = null;
  state.header = null;
  state.customSections = [];
  state.customProvider = null;
  state.pluginData = {};
}

/** Cierra la carga: garantiza una página con cuerpo, slugs únicos y migraciones. */
export function finishDocumentLoad() {
  if (!state.pages.length) {
    if (!state.classes['body-base']) {
      createClassRule('body-base', { ...BODY_DEFAULT_STYLES }, BODY_RESPONSIVE_STYLES);
    }
    state.pages = [createPageRecord({ index: 1, baseClassName: 'body-base' })];
  }
  ensurePageBodies();
  dedupeSlugs();
  state.pageCounter = Math.max(state.pageCounter, state.pages.length);
  if (!state.pages.some((p) => p.id === state.selectedPageId)) {
    state.selectedPageId = state.pages[0].id;
  }
  ensureFooter(state);
  state.activeRegion = 'body';
  ensureStructuralIds(state);
}

/**
 * Páginas declaradas en site.json. Es la lista buena: manda en el orden, el
 * nombre y el slug. Las páginas que ya estuvieran en memoria y no figuren en el
 * documento se conservan al final (p. ej. las que solo existen en body.json).
 */
export function applySitePages(pageDefs = []) {
  const byId = new Map(state.pages.map((page) => [page.id, page]));
  const seen = new Set();
  const ordered = [];
  const result = { added: 0, updated: 0, keptOutsideSite: [] };

  pageDefs.forEach((def, index) => {
    const id = String(def?.id || '').trim() || `page-${index + 1}-${Math.random().toString(36).substring(2, 6)}`;
    let page = byId.get(id);

    if (page) {
      result.updated += 1;
    } else {
      page = createPageRecord({
        id,
        index: index + 1,
        name: def?.name || `Page ${index + 1}`,
        withBody: false // lo traerá body.json; si no, se crea al cerrar la carga
      });
      result.added += 1;
    }

    if (typeof def?.name === 'string' && def.name.trim()) page.name = def.name.trim();
    page.slug = slugify(def?.slug || page.slug || page.name);
    if (typeof def?.title === 'string') page.title = def.title;
    if (typeof def?.description === 'string') page.description = def.description;

    seen.add(id);
    ordered.push(page);
  });

  state.pages.forEach((page) => {
    if (seen.has(page.id)) return;
    ordered.push(page);
    result.keptOutsideSite.push(page.name);
  });

  state.pages = ordered;
  state.pageCounter = Math.max(state.pageCounter, state.pages.length);
  return result;
}

/**
 * Cuerpos y clases de body.json. `trustMeta` es true cuando no hay site.json:
 * entonces el nombre y el slug de cada página se toman de este documento.
 */
export function applyBodyProject(project, { trustMeta = false } = {}) {
  const result = { attached: 0, pagesWithoutSiteEntry: [], footer: false };
  if (!project) return result;

  state.classes = project.classes || {};
  state.classCounter = Math.max(state.classCounter || 1, project.classCounter || 1);

  // El footer es único: viene en el mismo documento, fuera de las páginas
  if (project.footer?.root) {
    state.footer = { root: project.footer.root, behaviors: project.footer.behaviors || [] };
    result.footer = true;
  }

  const byId = new Map(state.pages.map((page) => [page.id, page]));
  const bySlug = new Map(state.pages.map((page) => [page.slug, page]));

  (project.pages || []).forEach((incoming) => {
    const page = byId.get(incoming.id) || (trustMeta ? null : bySlug.get(incoming.slug));

    if (!page) {
      state.pages.push(incoming);
      result.pagesWithoutSiteEntry.push(incoming.name);
      return;
    }

    page.root = incoming.root;
    page.behaviors = incoming.behaviors || [];
    if (trustMeta) {
      page.name = incoming.name || page.name;
      page.slug = incoming.slug || page.slug;
    }
    result.attached += 1;
  });

  return result;
}

/** Cifras de una página para los paneles de Home y Pages. */
export function pageStats(page) {
  let nodes = 0;
  if (page?.root) walkTree(page.root, () => { nodes += 1; });
  return {
    nodes,
    elements: Math.max(0, nodes - 1), // sin contar el propio <body>
    behaviors: Array.isArray(page?.behaviors) ? page.behaviors.length : 0,
    isEmpty: !page?.root || (page.root.children || []).length === 0
  };
}

/** Cifras del footer compartido. */
export function footerStats(currentState = state) {
  const footer = getFooter(currentState);
  let nodes = 0;
  walkTree(footer.root, () => { nodes += 1; });
  return {
    elements: Math.max(0, nodes - 1),
    behaviors: footer.behaviors.length,
    isEmpty: (footer.root.children || []).length === 0
  };
}

/** Resumen del proyecto para la herramienta Home. */
export function projectStats() {
  const pages = state.pages.map((page) => pageStats(page));
  const footer = footerStats();
  return {
    pages: state.pages.length,
    elements: pages.reduce((sum, p) => sum + p.elements, 0) + footer.elements,
    behaviors: pages.reduce((sum, p) => sum + p.behaviors, 0) + footer.behaviors,
    classes: Object.keys(state.classes || {}).length,
    emptyPages: pages.filter((p) => p.isEmpty).length,
    footer
  };
}
