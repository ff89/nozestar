import { getDefaultSpecialProps } from './specialElements.js';

/**
 * Catálogo de elementos.
 *
 * Cada etiqueta declara:
 *  - kind:   root | container | text | inline | list | interactive | void | field
 *  - label:  nombre legible en la interfaz
 *  - text:   si admite texto propio (los contenedores NO)
 *  - layout: si puede distribuir sus hijos en columnas / fila
 *  - defaultChildren: hijos que se crean junto al elemento (p. ej. <li> en una lista)
 *
 * Etapa 4: se han retirado las reglas de anidamiento (children,
 * requiresAncestor, forbiddenAncestors). Cualquier elemento puede colocarse
 * dentro de cualquier otro que admita hijos; el editor ya no obliga a empezar
 * por una <section> ni restringe dónde van los campos de formulario.
 */

export const ELEMENT_CATALOG = {
  body: { kind: 'root', label: 'Page body', text: false },
  footer: { kind: 'root', label: 'Site footer', text: false, layout: true },
  // Sección que llega de un proveedor externo: en Appearance solo se mueve
  'custom-section': { kind: 'custom', label: 'Custom HTML section', text: false },

  section: { kind: 'container', label: 'Section', text: false, layout: true },
  div: { kind: 'container', label: 'Block', text: false, layout: true },
  article: { kind: 'container', label: 'Card / article', text: false, layout: true },

  h1: { kind: 'text', label: 'Main heading', text: true },
  h2: { kind: 'text', label: 'Section heading', text: true },
  h3: { kind: 'text', label: 'Subheading', text: true },
  h4: { kind: 'text', label: 'Small subheading', text: true },
  p: { kind: 'text', label: 'Paragraph', text: true },
  blockquote: { kind: 'text', label: 'Quote', text: true },
  span: { kind: 'inline', label: 'Inline text', text: true },

  ul: { kind: 'list', label: 'Bulleted list', text: false, defaultChildren: ['li', 'li'] },
  ol: { kind: 'list', label: 'Numbered list', text: false, defaultChildren: ['li', 'li'] },
  li: { kind: 'text', label: 'List item', text: true },

  a: { kind: 'interactive', label: 'Link', text: true },
  button: { kind: 'interactive', label: 'Button', text: true },

  img: { kind: 'void', label: 'Image', text: false },
  hr: { kind: 'void', label: 'Divider', text: false },

  form: { kind: 'container', label: 'Form', text: false, layout: true },
  label: { kind: 'field', label: 'Field label', text: true },
  input: { kind: 'field', label: 'Text field', text: false },
  textarea: { kind: 'field', label: 'Text area', text: false },
  select: { kind: 'field', label: 'Dropdown', text: false }
};

/** Grupos de la barra "Add elements" (orden de aparición). */
export const ELEMENT_GROUPS = [
  { id: 'structure', label: 'Structure', tags: ['section', 'div', 'article'] },
  { id: 'text', label: 'Text', tags: ['h1', 'h2', 'h3', 'h4', 'p', 'blockquote', 'span'] },
  { id: 'lists', label: 'Lists', tags: ['ul', 'ol', 'li'] },
  { id: 'interactive', label: 'Interaction', tags: ['a', 'button'] },
  { id: 'media', label: 'Media', tags: ['img', 'hr'] },
  { id: 'form', label: 'Form', tags: ['form', 'label', 'input', 'textarea', 'select'] }
];

const FALLBACK_DEF = ELEMENT_CATALOG.div;

export function getElementDef(tag) {
  return ELEMENT_CATALOG[tag] || FALLBACK_DEF;
}

export function isKnownTag(tag) {
  return Object.prototype.hasOwnProperty.call(ELEMENT_CATALOG, tag);
}

export function supportsText(tag) {
  return Boolean(getElementDef(tag).text);
}

export function supportsLayout(tag) {
  return Boolean(getElementDef(tag).layout);
}

export function isVoidTag(tag) {
  const kind = getElementDef(tag).kind;
  return kind === 'void' || kind === 'custom' || ['input', 'textarea', 'select'].includes(tag);
}

/** Secciones de HTML externo: se colocan y se ordenan, pero no se editan aquí. */
export function isCustomTag(tag) {
  return getElementDef(tag).kind === 'custom';
}

/** Contenedores que se marcan visualmente cuando están vacíos en el lienzo. */
export function isContainerLike(tag) {
  const kind = getElementDef(tag).kind;
  return kind === 'root' || kind === 'container' || kind === 'list';
}

/* ---------- presets ---------- */

const FIELD_STYLES = {
  display: 'block',
  boxSizing: 'border-box', // sin esto, width:100% + padding desborda en la página real
  width: '100%',
  padding: '8px 10px',
  fontSize: '15px',
  color: '#0f172a',
  backgroundColor: '#ffffff',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: '#cbd5e1',
  borderRadius: '6px'
};

/**
 * Valores por defecto de cada etiqueta.
 *  - styles:     estilos base (escritorio)
 *  - responsive: ajustes por breakpoint; en móvil se reduce el relleno y el
 *                tamaño de los títulos para aprovechar el ancho disponible.
 * Etapa 4: el fondo por defecto es blanco en todos los elementos.
 */
export const DEFAULT_PRESETS = {
  section: {
    text: '',
    styles: { padding: '32px 24px', margin: '0 0 24px', backgroundColor: '#ffffff', borderRadius: '8px' },
    responsive: {
      md: { padding: '24px 18px', margin: '0 0 20px' },
      sm: { padding: '20px 14px', margin: '0 0 16px' }
    }
  },
  div: {
    text: '',
    styles: { padding: '16px', backgroundColor: '#ffffff', borderRadius: '6px' },
    responsive: { sm: { padding: '12px' } }
  },
  article: {
    text: '',
    styles: {
      padding: '20px',
      backgroundColor: '#ffffff',
      borderWidth: '1px',
      borderStyle: 'solid',
      borderColor: '#e2e8f0',
      borderRadius: '8px',
      boxShadow: '0 1px 3px rgba(15, 23, 42, 0.12)'
    },
    responsive: { sm: { padding: '16px' } }
  },

  h1: {
    text: 'Main heading',
    styles: { margin: '0 0 16px', fontSize: '40px', fontWeight: '700', lineHeight: '1.2', color: '#0f172a' },
    responsive: { md: { fontSize: '34px' }, sm: { fontSize: '28px', margin: '0 0 12px' } }
  },
  h2: {
    text: 'Section heading',
    styles: { margin: '0 0 12px', fontSize: '30px', fontWeight: '700', lineHeight: '1.25', color: '#0f172a' },
    responsive: { md: { fontSize: '26px' }, sm: { fontSize: '22px' } }
  },
  h3: {
    text: 'Subheading',
    styles: { margin: '0 0 10px', fontSize: '22px', fontWeight: '600', lineHeight: '1.3', color: '#0f172a' },
    responsive: { sm: { fontSize: '19px' } }
  },
  h4: {
    text: 'Small subheading',
    styles: { margin: '0 0 8px', fontSize: '18px', fontWeight: '600', lineHeight: '1.35', color: '#1e293b' }
  },
  p: {
    text: 'New paragraph of text.',
    styles: { margin: '0 0 12px', fontSize: '16px', lineHeight: '1.6', color: '#334155' }
  },
  blockquote: {
    text: 'A highlighted quote.',
    styles: { margin: '0 0 16px', padding: '12px 16px', borderLeft: '4px solid #94a3b8', fontStyle: 'italic', color: '#475569' },
    responsive: { sm: { padding: '10px 12px' } }
  },
  span: {
    text: 'inline text',
    styles: { padding: '2px 6px', backgroundColor: '#ffffff', borderRadius: '4px' }
  },

  ul: { text: '', styles: { margin: '0 0 12px', padding: '0 0 0 24px', lineHeight: '1.6', listStyleType: 'disc' }, responsive: { sm: { padding: '0 0 0 20px' } } },
  ol: { text: '', styles: { margin: '0 0 12px', padding: '0 0 0 24px', lineHeight: '1.6', listStyleType: 'decimal' }, responsive: { sm: { padding: '0 0 0 20px' } } },
  li: { text: 'List item', styles: { margin: '0 0 4px' } },

  a: { text: 'Example link', styles: { color: '#2563eb', textDecoration: 'underline' } },
  // Fondo blanco como el resto: el borde lo mantiene visible hasta que se le
  // dé color desde el inspector
  button: {
    text: 'Click here',
    styles: {
      padding: '10px 18px',
      fontSize: '15px',
      fontWeight: '600',
      color: '#0f172a',
      backgroundColor: '#ffffff',
      borderWidth: '1px',
      borderStyle: 'solid',
      borderColor: '#cbd5e1',
      borderRadius: '6px',
      cursor: 'pointer'
    }
  },

  img: { text: '', styles: { display: 'block', maxWidth: '100%', height: 'auto', borderRadius: '6px' } },
  // El separador es una línea: su color vive en el fondo, no es un "fondo" de caja
  hr: { text: '', styles: { height: '1px', margin: '24px 0', backgroundColor: '#e2e8f0', borderWidth: '0' } },

  form: {
    text: '',
    styles: {
      display: 'grid',
      gap: '12px',
      padding: '20px',
      backgroundColor: '#ffffff',
      borderWidth: '1px',
      borderStyle: 'solid',
      borderColor: '#e2e8f0',
      borderRadius: '8px'
    },
    responsive: { sm: { padding: '16px' } }
  },
  label: { text: 'Label', styles: { display: 'block', fontSize: '14px', fontWeight: '600', color: '#334155' } },
  input: { text: '', styles: { ...FIELD_STYLES } },
  textarea: { text: '', styles: { ...FIELD_STYLES, minHeight: '96px' } },
  select: { text: '', styles: { ...FIELD_STYLES } }
};

export function getPresetForTag(tag) {
  return DEFAULT_PRESETS[tag] || DEFAULT_PRESETS.div;
}

/* ---------- creación de nodos ---------- */

/** Raíz del footer: única para todo el proyecto. */
export function createFooterRootNode({ className, uid }) {
  return {
    id: 'site-footer',
    uid,
    tag: 'footer',
    name: 'site-footer',
    text: '',
    isExpanded: true,
    classes: className ? [className] : [],
    activeClass: className || null,
    activeState: 'base',
    previewState: 'base',
    specialProps: null,
    children: []
  };
}

export function createBodyRootNode({ pageId, className, uid }) {
  return {
    id: `body-${pageId}`,
    uid, // referencia interna inmutable (comportamientos, exportación)
    tag: 'body',
    name: 'main-body',
    text: '',
    isExpanded: true,
    classes: [className],
    activeClass: className,
    activeState: 'base',
    previewState: 'base',
    specialProps: null,
    children: []
  };
}

export function buildElementNode({ tag, className, uniqueId, sequenceNumber, uid }) {
  const preset = getPresetForTag(tag);
  return {
    id: uniqueId,
    uid, // referencia interna inmutable: no cambia al renombrar el id HTML
    tag,
    name: `${tag}-${sequenceNumber}`,
    text: supportsText(tag) ? preset.text : '',
    isExpanded: true,
    classes: className ? [className] : [],
    activeClass: className || null,
    activeState: 'base',
    previewState: 'base',
    specialProps: getDefaultSpecialProps(tag),
    children: []
  };
}

/* ---------- reglas de inserción ---------- */

/** Solo se comprueba que el destino admita hijos (los vacíos como <img> no). */
export function canContain(parentTag) {
  return !isVoidTag(parentTag);
}

/**
 * Decide dónde se inserta `tag` a partir de la ruta raíz → seleccionado:
 * dentro del seleccionado si admite hijos y, si no, justo después de él.
 * Sin selección, al final del cuerpo de la página.
 * Devuelve { parent, index, position } o { error }.
 */
export function resolveInsertion(path, tag) {
  const chain = Array.isArray(path) && path.length > 0 ? path : [];
  if (chain.length === 0) return { error: 'There is no active page.' };
  if (!isKnownTag(tag) || getElementDef(tag).kind === 'root') {
    return { error: `The <${tag}> tag is not available.` };
  }

  const selected = chain[chain.length - 1];

  if (canContain(selected.tag)) {
    const children = selected.children || [];
    return { parent: selected, index: children.length, position: 'inside' };
  }

  // El seleccionado no admite hijos (imagen, campo…): va justo detrás
  const parent = chain[chain.length - 2];
  if (!parent) return { error: 'Select an element that can hold content.' };
  const children = parent.children || [];
  return { parent, index: children.indexOf(selected) + 1, position: 'after', reference: selected };
}
