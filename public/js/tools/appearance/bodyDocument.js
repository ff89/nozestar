import { BREAKPOINTS, buildMediaQueryText } from '../../core/breakpoints.js';
import {
  normalizeClassEntry,
  optimizeClassEntry,
  applyMobileStackingDefaults,
  classEntryToExport,
  classEntryFromExport,
  buildClassesStyleSheet,
  hasDeclarations
} from '../../core/cssModifier.js';
import { getElementDef, isKnownTag, supportsText, isVoidTag } from '../../core/nodeFactory.js';
import {
  buildNodeAttributes,
  getSelectOptions,
  migrateSpecialProps,
  PAGE_LINK_PATTERN,
  resolveLinkHref
} from '../../core/specialElements.js';
import { getBehaviorClassNames, normalizeBehavior } from '../../core/behaviors.js';
import { BEHAVIOR_RUNTIME_VERSION, HIDDEN_ATTR } from '../../core/behaviorRuntime.js';
import { state, applyBodyProject, setProjectName, getFooter } from '../../core/store.js';
import { SCHEMA_VERSION as DOC_SCHEMA_VERSION, GENERATOR as DOC_GENERATOR, DOCUMENT_FILES } from '../../core/documents.js';

/**
 * body.json — el documento de la herramienta Appearance.
 *
 * Formato de proyecto: un único JSON que sirve para
 *  · la herramienta externa (atributos HTML resueltos, CSS en kebab-case,
 *    comportamientos con selectores, hoja CSS compilada), y
 *  · volver a abrirlo en este editor (uids y props semánticas).
 * Ver README de la entrega para la descripción completa del esquema.
 */
export const PROJECT_FORMAT = 'dom-css-studio.body-project';
export const SCHEMA_VERSION = DOC_SCHEMA_VERSION;
export const GENERATOR = { ...DOC_GENERATOR };

const EDITOR_ONLY_PROPS = ['previewState', 'stateClasses', 'activeUntilCompile'];

function walk(node, fn, parent = null) {
  if (!node) return;
  fn(node, parent);
  (node.children || []).forEach((child) => walk(child, fn, node));
}

function findByUid(root, uid) {
  let found = null;
  walk(root, (n) => { if (!found && n.uid === uid) found = n; });
  return found;
}

function classMentionedInSelector(selector, className) {
  if (!selector) return false;
  const escaped = className.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
  return new RegExp(`\\.${escaped}(?![\\w-])`).test(selector);
}

/* =================== EXPORTACIÓN =================== */

function exportProps(node) {
  if (!node.specialProps) return null;
  const props = migrateSpecialProps(node.tag, node.specialProps);
  if (!props) return null;
  EDITOR_ONLY_PROPS.forEach((key) => delete props[key]);
  return Object.keys(props).length ? props : null;
}

function exportNode(node, ctx, report) {
  // Sección externa: solo su referencia; el contenido vive en custom.json
  if (node.tag === 'custom-section') {
    return {
      uid: node.uid,
      tag: 'custom-section',
      id: node.id,
      displayName: node.name || node.customId,
      customId: node.customId || '',
      source: DOCUMENT_FILES.custom,
      classes: [],
      attributes: {},
      children: []
    };
  }

  const def = getElementDef(node.tag);
  const out = {
    uid: node.uid,
    tag: node.tag,
    id: node.id,
    displayName: node.name || node.id,
    classes: [...new Set((node.classes || []).filter(Boolean))],
    attributes: buildNodeAttributes(node, ctx, 'export')
  };

  if (def.text) {
    out.text = String(node.text || '');
  } else if (node.text && String(node.text).trim()) {
    report.warnings.push({
      page: ctx.page.name,
      node: `#${node.id}`,
      message: `The text of <${node.tag}> is dropped: containers carry no text of their own.`
    });
  }

  if (node.tag === 'select') out.options = getSelectOptions(node);

  const props = exportProps(node);
  if (props) out.props = props;

  out.children = isVoidTag(node.tag) ? [] : (node.children || []).map((child) => exportNode(child, ctx, report));
  return out;
}

function exportRef(ref, ctx) {
  if (!ref || ref.kind === 'self') return { type: 'self', selector: null };
  if (ref.kind === 'node') {
    const node = ctx.findNodeByUid(ref.uid);
    return node ? { type: 'node', selector: `#${node.id}`, nodeUid: node.uid } : null;
  }
  if (ref.kind === 'selector' && ref.value) return { type: 'selector', selector: ref.value };
  return null;
}

function exportBehaviors(page, ctx, report) {
  const out = [];
  (page.behaviors || []).forEach((bhv) => {
    const source = exportRef(bhv.source, ctx);
    const target = exportRef(bhv.target || { kind: 'self' }, ctx);
    if (!source || source.type === 'self' || !target) {
      report.droppedBehaviors.push({ page: page.name, id: bhv.id, reason: 'It points to an element that no longer exists.' });
      return;
    }
    out.push({
      id: bhv.id,
      event: bhv.event,
      action: bhv.action,
      source,
      target,
      params: { ...(bhv.params || {}) },
      preventDefault: Boolean(bhv.preventDefault),
      enabled: bhv.enabled !== false
    });
  });
  return out;
}

/**
 * Avisos de buenas prácticas (no bloquean el guardado).
 * Etapa 4: ya no se avisa de anidamientos "no permitidos"; la estructura es
 * libre y solo se señala lo que puede dar problemas reales (accesibilidad,
 * campos sin nombre, enlaces sin destino…).
 */
function validatePage(page, ctx, report, { emptyMessage = 'The page is empty.' } = {}) {
  const warn = (node, message) => report.warnings.push({ page: page.name, node: node ? `#${node.id}` : null, message });
  const root = page.root;

  if (!root.children?.length) warn(null, emptyMessage);

  let h1Count = 0;
  walk(root, (node) => {
    const props = node.specialProps || {};
    switch (node.tag) {
      case 'section':
      case 'div':
      case 'article':
      case 'form':
        if (!node.children?.length) warn(node, `Empty <${node.tag}>.`);
        break;
      case 'h1':
        h1Count += 1;
        break;
      case 'img':
        if (!props.src) warn(node, 'Image without a source (src).');
        if (props.alt === undefined || props.alt === null || props.alt === '') {
          warn(node, 'Image without alternative text: add it unless the image is decorative.');
        }
        break;
      case 'a':
        if (!resolveLinkHref(props, ctx)) warn(node, 'Link without a destination.');
        break;
      case 'input':
      case 'textarea':
      case 'select':
        if (!props.name) warn(node, `Field <${node.tag}> without a name: its value will not be submitted.`);
        break;
      case 'label':
        if (!props.forUid || !ctx.findNodeByUid(props.forUid)) warn(node, 'Label without a linked field.');
        break;
      default:
        break;
    }
  });

  if (h1Count > 1) warn(null, `There are ${h1Count} <h1> headings; one per page is the recommendation.`);
}

/**
 * Construye el documento a guardar/exportar a partir del estado del editor.
 * No modifica el estado. Devuelve { document, report, purgedClassNames }.
 * `purgeUnused: false` conserva las clases sin uso (lo usa el autoguardado,
 * para no perder clases creadas que aún no se han asignado).
 */
export function buildProjectDocument(state, { includeCss = true, purgeUnused = true, now = new Date() } = {}) {
  const report = {
    stats: {},
    removedClasses: [],
    optimizedDeclarations: 0,
    droppedBehaviors: [],
    warnings: []
  };

  const pages = state.pages.map((page) => {
    const ctx = {
      page,
      findNodeByUid: (uid) => findByUid(page.root, uid),
      findPageById: (id) => state.pages.find((p) => p.id === id) || null,
      pageLinkPattern: PAGE_LINK_PATTERN
    };
    validatePage(page, ctx, report);
    return {
      id: page.id,
      name: page.name,
      slug: page.slug,
      body: exportNode(page.root, ctx, report),
      behaviors: exportBehaviors(page, ctx, report)
    };
  });

  // --- Footer: uno solo para todo el proyecto ---
  const footerRecord = getFooter(state);
  const footerCtx = {
    page: { name: 'Footer' },
    findNodeByUid: (uid) => findByUid(footerRecord.root, uid),
    findPageById: (id) => state.pages.find((p) => p.id === id) || null,
    pageLinkPattern: PAGE_LINK_PATTERN
  };
  validatePage({ name: 'Footer', root: footerRecord.root }, footerCtx, report, { emptyMessage: 'The footer is empty.' });
  const footer = {
    root: exportNode(footerRecord.root, footerCtx, report),
    behaviors: exportBehaviors({ name: 'Footer', behaviors: footerRecord.behaviors }, footerCtx, report)
  };

  // --- Depuración de clases ---
  const usedByNodes = new Set();
  let nodeCount = 0;
  let footerNodeCount = 0;
  state.pages.forEach((page) => walk(page.root, (node) => {
    nodeCount += 1;
    (node.classes || []).forEach((cls) => usedByNodes.add(cls));
  }));
  walk(footerRecord.root, (node) => {
    footerNodeCount += 1;
    (node.classes || []).forEach((cls) => usedByNodes.add(cls));
  });

  const behaviorSelectors = [];
  const behaviorClassNames = new Set();
  [...pages.map((page) => page.behaviors), footer.behaviors].forEach((list) => list.forEach((bhv) => {
    behaviorSelectors.push(bhv.source.selector, bhv.target.selector, bhv.params.groupSelector);
    getBehaviorClassNames(bhv).forEach((cls) => behaviorClassNames.add(cls));
  }));

  const keptEntries = {};
  const classes = {};
  Object.keys(state.classes).sort().forEach((name) => {
    const { entry, removed } = optimizeClassEntry(state.classes[name]);
    const usedByBehavior = behaviorClassNames.has(name)
      || behaviorSelectors.some((sel) => classMentionedInSelector(sel, name));

    if (purgeUnused && !usedByNodes.has(name) && !(usedByBehavior && hasDeclarations(entry))) {
      report.removedClasses.push(name);
      return;
    }
    report.optimizedDeclarations += removed;
    // El apilado de móvil se escribe explícito: lo que se ve es lo que se exporta
    keptEntries[name] = applyMobileStackingDefaults(entry);
    classes[name] = classEntryToExport(keptEntries[name]);
  });

  // Clases asignadas a nodos pero sin regla: se declaran vacías para que el consumidor no falle
  [...usedByNodes].sort().forEach((name) => {
    if (!classes[name]) {
      keptEntries[name] = normalizeClassEntry({});
      classes[name] = classEntryToExport(keptEntries[name]);
    }
  });

  const behaviorCount = pages.reduce((sum, p) => sum + p.behaviors.length, 0) + footer.behaviors.length;
  report.stats = {
    pages: pages.length,
    nodes: nodeCount + footerNodeCount,
    footerNodes: footerNodeCount,
    classes: Object.keys(classes).length,
    behaviors: behaviorCount
  };

  const document = {
    format: PROJECT_FORMAT,
    schemaVersion: SCHEMA_VERSION,
    generator: { ...GENERATOR },
    project: {
      name: state.projectName || 'Untitled project',
      exportedAt: now.toISOString(),
      stats: { ...report.stats }
    },
    conventions: {
      scope: 'body',
      role: 'Body content of each page, the shared footer, and the style rules both use.',
      customSections: `A node with tag "custom-section" is a slot: its HTML and CSS live in ${DOCUMENT_FILES.custom}, matched by "customId".`,
      footer: 'One footer for the whole project: render it on every page. It shares the same classes as the bodies.',
      pageRegistry: `The page list lives in ${DOCUMENT_FILES.site}; pages are matched by "id".`,
      rootElement: 'Each page exports only the contents of its <body>; header and footer are handled outside.',
      cssPropertyCase: 'kebab-case',
      breakpointStrategy: 'desktop-first: base styles always apply and each breakpoint uses @media (max-width).',
      mobileStacking: 'At the narrowest breakpoint, grids drop to a single column and rows switch to a column, unless that width declares otherwise.',
      stateKeys: "':hover', ':focus' and ':active' are pseudo-classes; '.name' is a state class (selector .class.name).",
      booleanAttributes: 'Boolean attributes are expressed as true.',
      nodeText: 'Only text elements carry the "text" key.',
      pageLinkPattern: PAGE_LINK_PATTERN,
      behaviorRuntime: {
        version: BEHAVIOR_RUNTIME_VERSION,
        hiddenAttribute: HIDDEN_ATTR,
        note: 'bindBehaviors(document.body, page.behaviors) from behaviorRuntime.js runs the behaviors.'
      }
    },
    breakpoints: BREAKPOINTS.map((bp) => ({
      id: bp.id,
      label: bp.label,
      maxWidth: bp.maxWidth,
      media: bp.maxWidth ? buildMediaQueryText(bp) : null,
      stacksByDefault: Boolean(bp.stacksByDefault)
    })),
    classes,
    pages,
    footer
  };

  if (includeCss) {
    document.css = buildClassesStyleSheet(keptEntries, { mode: 'export' });
  }

  return { document, report, purgedClassNames: [...report.removedClasses] };
}

export function projectFileName(projectName) {
  const base = String(projectName || 'project')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${base || 'project'}.body.json`;
}

/* =================== IMPORTACIÓN =================== */

function importRef(ref, root) {
  if (!ref || ref.type === 'self') return { kind: 'self' };
  if (ref.type === 'node' && ref.nodeUid && findByUid(root, ref.nodeUid)) {
    return { kind: 'node', uid: ref.nodeUid };
  }
  if (ref.selector) return { kind: 'selector', value: ref.selector };
  return null;
}

function sanitizeId(raw, fallback) {
  let id = String(raw || '').trim().replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+/, '');
  if (!id) id = fallback;
  if (!/^[a-zA-Z]/.test(id)) id = `id-${id}`;
  return id;
}

function sanitizeClass(raw) {
  let cls = String(raw || '').trim().toLowerCase().replace(/^\./, '').replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  if (!cls) return '';
  if (!/^[a-z_-]/.test(cls)) cls = `cls-${cls}`;
  return cls;
}

function newUid() {
  return `n-${Date.now().toString(36).slice(-4)}${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Lee un documento (objeto o texto JSON) y lo convierte al estado del editor.
 * Corrige lo que puede (ids duplicados, etiquetas desconocidas…) y lo informa
 * en `warnings`. Lanza Error con un mensaje claro si no es válido.
 * Etapa 4: la estructura se importa tal cual; ya no se agrupan en secciones
 * los elementos que están directamente en el <body>.
 */
export function parseProjectDocument(input) {
  let doc = input;
  if (typeof input === 'string') {
    try {
      doc = JSON.parse(input);
    } catch {
      throw new Error('The file is not valid JSON.');
    }
  }
  if (!doc || typeof doc !== 'object') throw new Error('The file is empty or is not a JSON object.');
  if (doc.format !== PROJECT_FORMAT) {
    throw new Error(`Unrecognised format: "${PROJECT_FORMAT}" was expected.`);
  }
  const major = String(doc.schemaVersion || '').split('.')[0];
  if (major !== SCHEMA_VERSION.split('.')[0]) {
    throw new Error(`Schema version ${doc.schemaVersion} is not supported (${SCHEMA_VERSION.split('.')[0]}.x is).`);
  }
  if (!Array.isArray(doc.pages) || doc.pages.length === 0) throw new Error('The project contains no pages.');

  const warnings = [];
  const classes = {};
  Object.entries(doc.classes || {}).forEach(([rawName, entry]) => {
    const name = sanitizeClass(rawName);
    if (name) classes[name] = classEntryFromExport(entry);
  });

  const usedIds = new Set();
  const uniqueId = (raw, fallback) => {
    const base = sanitizeId(raw, fallback);
    let id = base;
    let n = 2;
    while (usedIds.has(id)) { id = `${base}-${n}`; n += 1; }
    if (id !== base) warnings.push(`Duplicate id "${base}" renamed to "${id}".`);
    usedIds.add(id);
    return id;
  };

  const ensureClass = (name, styles) => {
    if (!classes[name]) classes[name] = normalizeClassEntry(styles);
    return name;
  };

  const importNode = (raw, isRoot, rootTag = 'body') => {
    let tag = String(raw?.tag || '').toLowerCase();

    if (!isRoot && tag === 'custom-section') {
      return {
        id: uniqueId(raw?.id, 'custom-section'),
        uid: typeof raw?.uid === 'string' && raw.uid ? raw.uid : newUid(),
        tag: 'custom-section',
        name: String(raw?.displayName || raw?.customId || 'custom section'),
        customId: String(raw?.customId || ''),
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

    if (isRoot) {
      tag = rootTag;
    } else if (!isKnownTag(tag) || getElementDef(tag).kind === 'root') {
      warnings.push(`The <${raw?.tag}> tag is not supported: imported as <div>.`);
      tag = 'div';
    }

    const nodeClasses = (Array.isArray(raw?.classes) ? raw.classes : []).map(sanitizeClass).filter(Boolean);
    nodeClasses.forEach((cls) => ensureClass(cls, {}));

    const props = raw?.props && typeof raw.props === 'object' ? raw.props : null;
    const node = {
      id: uniqueId(raw?.id, tag),
      uid: typeof raw?.uid === 'string' && raw.uid ? raw.uid : newUid(),
      tag,
      name: String(raw?.displayName || raw?.id || tag),
      text: supportsText(tag) ? String(raw?.text ?? '') : '',
      isExpanded: true,
      classes: nodeClasses,
      activeClass: nodeClasses[0] || null,
      activeState: 'base',
      previewState: 'base',
      specialProps: migrateSpecialProps(tag, props),
      children: []
    };

    if (!isVoidTag(tag)) {
      node.children = (Array.isArray(raw?.children) ? raw.children : []).map((child) => importNode(child, false));
    }
    return node;
  };

  const importBehaviors = (list, root, label) => {
    const out = [];
    (Array.isArray(list) ? list : []).forEach((rawBhv) => {
      const result = normalizeBehavior({
        id: rawBhv?.id,
        event: rawBhv?.event,
        action: rawBhv?.action,
        source: importRef(rawBhv?.source, root),
        target: importRef(rawBhv?.target, root),
        params: rawBhv?.params,
        preventDefault: rawBhv?.preventDefault,
        enabled: rawBhv?.enabled
      }, { sanitizeClassName: sanitizeClass });
      if (result.error) warnings.push(`${label}: behavior ${rawBhv?.id || '?'} dropped: ${result.error}`);
      else out.push(result.behavior);
    });
    return out;
  };

  const pages = doc.pages.map((rawPage, index) => {
    const root = importNode(rawPage?.body || {}, true);

    const name = String(rawPage?.name || `Page ${index + 1}`);
    const behaviors = importBehaviors(rawPage?.behaviors, root, name);
    return {
      id: String(rawPage?.id || `page-${index + 1}-${Math.random().toString(36).slice(2, 6)}`),
      name,
      slug: String(rawPage?.slug || '') || name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      root,
      behaviors
    };
  });

  // Slugs únicos
  const slugs = new Set();
  pages.forEach((page) => {
    let slug = page.slug;
    let n = 2;
    while (slugs.has(slug)) { slug = `${page.slug}-${n}`; n += 1; }
    page.slug = slug;
    slugs.add(slug);
  });

  // Contador de clases por encima de cualquier sufijo numérico existente
  const maxSuffix = Object.keys(classes).reduce((max, name) => {
    const m = name.match(/-(\d+)$/);
    return m ? Math.max(max, Number(m[1])) : max;
  }, 0);

  // Footer: solo lo traen los documentos de la etapa 7 en adelante
  let footer = null;
  if (doc.footer?.root) {
    const footerRoot = importNode(doc.footer.root, true, 'footer');
    footer = { root: footerRoot, behaviors: importBehaviors(doc.footer.behaviors, footerRoot, 'Footer') };
  }

  return {
    project: {
      projectName: String(doc.project?.name || 'Untitled project'),
      pages,
      footer,
      classes,
      classCounter: maxSuffix + 1,
      pageCounter: pages.length
    },
    warnings
  };
}

/* =================== ADAPTADOR DE DOCUMENTO =================== */

/**
 * Cómo se guarda y se carga body.json. Lo registra main.js, así que el armazón
 * puede pedirlo sin saber nada de clases, nodos ni comportamientos.
 */
function loadBodyDocument(doc, context = {}) {
  const { project, warnings } = parseProjectDocument(doc);
  const trustMeta = !context.hasSite;

  if (trustMeta) setProjectName(project.projectName);
  const result = applyBodyProject(project, { trustMeta });

  const notes = [...warnings];
  if (result.pagesWithoutSiteEntry.length) {
    notes.push(`${result.pagesWithoutSiteEntry.length} page(s) had a body but no entry in ${DOCUMENT_FILES.site} and were added back: ${result.pagesWithoutSiteEntry.join(', ')}.`);
  }
  return { warnings: notes };
}

export const bodyDocument = {
  kind: 'body',
  label: 'Appearance',
  fileName: DOCUMENT_FILES.body,
  format: PROJECT_FORMAT,
  order: 20,
  build: () => buildProjectDocument(state).document,
  load: loadBodyDocument
};
