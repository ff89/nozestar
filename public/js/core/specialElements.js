/**
 * Elementos con tratamiento especial, definidos como ESQUEMAS:
 *  - defaults:   propiedades especiales iniciales (node.specialProps)
 *  - fields:     campos que el inspector pinta (genérico, en styleInspector.js)
 *  - attributes: cómo se traducen a atributos HTML. Se usa igual en el lienzo
 *                (mode 'editor') y en la exportación (mode 'export'), así lo
 *                que se ve y lo que se exporta salen de la misma fuente.
 *
 * Tipos de campo: text · textarea · number · checkbox · select ·
 *                 node-ref (otro elemento de la página) · page-ref (otra página)
 *
 * Valores de atributos: strings; los atributos booleanos se expresan como `true`.
 */

export const PAGE_LINK_PATTERN = '{slug}.html';

const INPUT_TYPES = ['text', 'email', 'tel', 'number', 'password', 'url', 'search', 'date', 'checkbox', 'radio'];

const nameField = { key: 'name', label: 'Field name (name)', type: 'text', placeholder: 'e.g. email', hint: 'This is the key the value is submitted with.' };
const requiredField = { key: 'required', label: 'Required', type: 'checkbox' };

function clean(attrs) {
  const out = {};
  Object.entries(attrs).forEach(([key, value]) => {
    if (value === undefined || value === null || value === false) return;
    if (typeof value === 'string' && value.trim() === '' && key !== 'alt') return;
    out[key] = typeof value === 'string' ? value.trim() : value;
  });
  return out;
}

export function resolveLinkHref(props = {}, ctx = {}) {
  switch (props.linkKind) {
    case 'anchor': {
      const target = props.anchorUid ? ctx.findNodeByUid?.(props.anchorUid) : null;
      return target ? `#${target.id}` : '';
    }
    case 'page': {
      const page = props.pageId ? ctx.findPageById?.(props.pageId) : null;
      return page ? (ctx.pageLinkPattern || PAGE_LINK_PATTERN).replace('{slug}', page.slug) : '';
    }
    case 'email':
      return props.email ? `mailto:${String(props.email).trim()}` : '';
    case 'tel':
      return props.tel ? `tel:${String(props.tel).replace(/[^\d+]/g, '')}` : '';
    default:
      return String(props.href || '').trim();
  }
}

export function parseSelectOptions(raw = '') {
  return String(raw)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [value, ...rest] = line.split('|');
      const label = rest.join('|').trim();
      return { value: value.trim(), label: label || value.trim() };
    });
}

export const SPECIAL_SCHEMAS = {
  // El <body> no tiene propiedades propias aquí: el nombre y el slug de la
  // página se editan en la herramienta Pages (site.json).

  a: {
    title: 'Link',
    note: 'It does not navigate while editing: the destination becomes active on export.',
    defaults: { linkKind: 'url', href: '', anchorUid: '', pageId: '', email: '', tel: '', target: '_self' },
    fields: [
      {
        key: 'linkKind',
        label: 'Destination type',
        type: 'select',
        options: [
          { value: 'url', label: 'URL' },
          { value: 'anchor', label: 'Element on this page (#anchor)' },
          { value: 'page', label: 'Another page of the project' },
          { value: 'email', label: 'Email address' },
          { value: 'tel', label: 'Phone number' }
        ]
      },
      { key: 'href', label: 'URL', type: 'text', placeholder: 'https://example.com', visibleIf: (p) => (p.linkKind || 'url') === 'url' },
      { key: 'anchorUid', label: 'Target element', type: 'node-ref', visibleIf: (p) => p.linkKind === 'anchor' },
      { key: 'pageId', label: 'Target page', type: 'page-ref', visibleIf: (p) => p.linkKind === 'page' },
      { key: 'email', label: 'Email', type: 'text', placeholder: 'hello@example.com', visibleIf: (p) => p.linkKind === 'email' },
      { key: 'tel', label: 'Phone', type: 'text', placeholder: '+34 600 000 000', visibleIf: (p) => p.linkKind === 'tel' },
      {
        key: 'target',
        label: 'Opens in',
        type: 'select',
        options: [
          { value: '_self', label: 'Same tab' },
          { value: '_blank', label: 'New tab' }
        ],
        visibleIf: (p) => ['url', 'page', undefined].includes(p.linkKind)
      }
    ],
    attributes(props, ctx, mode) {
      const href = resolveLinkHref(props, ctx);
      if (mode !== 'export') return clean({ 'data-href': href });
      const external = ['url', 'page', undefined].includes(props.linkKind);
      const blank = external && props.target === '_blank';
      return clean({
        href,
        target: blank ? '_blank' : undefined,
        rel: blank ? 'noopener noreferrer' : undefined
      });
    }
  },

  button: {
    title: 'Button',
    note: 'Its states (:hover, :focus…) are edited under "Classes and state → State".',
    defaults: { type: 'button', ariaLabel: '' },
    fields: [
      {
        key: 'type',
        label: 'Type',
        type: 'select',
        options: [
          { value: 'button', label: 'Plain button (button)' },
          { value: 'submit', label: 'Submit the form (submit)' },
          { value: 'reset', label: 'Reset the form (reset)' }
        ]
      },
      { key: 'ariaLabel', label: 'Accessible label (optional)', type: 'text', placeholder: 'Only if the text is not enough' }
    ],
    attributes(props) {
      return clean({ type: props.type || 'button', 'aria-label': props.ariaLabel });
    }
  },

  img: {
    title: 'Image',
    // originalSrc y editOpacity/editBlur recuerdan de dónde salió la imagen y
    // qué edición se le aplicó; no son atributos HTML, no se exportan como tal
    defaults: { src: '', alt: '', loading: 'lazy', originalSrc: '', editOpacity: 1, editBlur: 0 },
    fields: [
      { key: 'src', label: 'Source', type: 'image', placeholder: 'https://… or /uploads/photo.jpg' },
      { key: 'alt', label: 'Alternative text', type: 'text', placeholder: 'Describe the image', hint: 'Leave it empty only if the image is decorative.' },
      {
        key: 'loading',
        label: 'Loading',
        type: 'select',
        options: [
          { value: 'lazy', label: 'Deferred (lazy)' },
          { value: 'eager', label: 'Immediate (eager)' }
        ]
      }
    ],
    attributes(props, ctx, mode) {
      // En el lienzo el src lo gestiona canvas.js (muestra un marcador si falta)
      return clean({
        src: mode === 'export' ? props.src : undefined,
        alt: props.alt ?? '',
        loading: props.loading
      });
    }
  },

  input: {
    title: 'Field',
    defaults: { inputType: 'text', name: '', placeholder: '', required: false },
    fields: [
      { key: 'inputType', label: 'Data type', type: 'select', options: INPUT_TYPES.map((t) => ({ value: t, label: t })) },
      nameField,
      { key: 'placeholder', label: 'Hint text (placeholder)', type: 'text', visibleIf: (p) => !['checkbox', 'radio', 'date'].includes(p.inputType) },
      requiredField
    ],
    attributes(props) {
      return clean({
        type: props.inputType || 'text',
        name: props.name,
        placeholder: ['checkbox', 'radio', 'date'].includes(props.inputType) ? undefined : props.placeholder,
        required: Boolean(props.required)
      });
    }
  },

  textarea: {
    title: 'Text area',
    defaults: { name: '', placeholder: '', rows: 4, required: false },
    fields: [
      nameField,
      { key: 'placeholder', label: 'Hint text (placeholder)', type: 'text' },
      { key: 'rows', label: 'Visible rows', type: 'number', min: 1, max: 30 },
      requiredField
    ],
    attributes(props) {
      return clean({
        name: props.name,
        placeholder: props.placeholder,
        rows: props.rows ? String(props.rows) : undefined,
        required: Boolean(props.required)
      });
    }
  },

  select: {
    title: 'Dropdown',
    defaults: { name: '', options: 'option-1|Option 1\noption-2|Option 2', required: false },
    fields: [
      nameField,
      { key: 'options', label: 'Options', type: 'textarea', placeholder: 'value|Label', hint: 'One per line. Format: value|Label (the label is optional).' },
      requiredField
    ],
    attributes(props) {
      return clean({ name: props.name, required: Boolean(props.required) });
    }
  },

  label: {
    title: 'Field label',
    defaults: { forUid: '' },
    fields: [
      { key: 'forUid', label: 'Linked field', type: 'node-ref', filterTags: ['input', 'textarea', 'select'], hint: 'Clicking the label focuses the field.' }
    ],
    attributes(props, ctx) {
      const target = props.forUid ? ctx.findNodeByUid?.(props.forUid) : null;
      return clean({ for: target ? target.id : undefined });
    }
  },

  form: {
    title: 'Form',
    note: 'It is not submitted while editing or in test mode.',
    defaults: { action: '', method: 'post' },
    fields: [
      { key: 'action', label: 'Submit destination (action)', type: 'text', placeholder: '/contact' },
      {
        key: 'method',
        label: 'Method',
        type: 'select',
        options: [
          { value: 'post', label: 'POST' },
          { value: 'get', label: 'GET' }
        ]
      }
    ],
    attributes(props, ctx, mode) {
      if (mode !== 'export') return {};
      return clean({ action: props.action, method: props.method || 'post' });
    }
  },

  ol: {
    title: 'Numbered list',
    defaults: { start: '', reversed: false },
    fields: [
      { key: 'start', label: 'Start at', type: 'number', min: 0, placeholder: '1' },
      { key: 'reversed', label: 'Reverse order', type: 'checkbox' }
    ],
    attributes(props) {
      return clean({ start: props.start ? String(props.start) : undefined, reversed: Boolean(props.reversed) });
    }
  }
};

export function getSpecialHandler(tag) {
  return SPECIAL_SCHEMAS[tag] || null;
}

export function getDefaultSpecialProps(tag) {
  const schema = getSpecialHandler(tag);
  return schema?.defaults ? { ...schema.defaults } : null;
}

/** Atributos HTML del nodo (sin id ni class). */
export function buildNodeAttributes(node, ctx = {}, mode = 'export') {
  const schema = getSpecialHandler(node?.tag);
  if (!schema?.attributes) return {};
  const props = { ...(schema.defaults || {}), ...(node.specialProps || {}) };
  return schema.attributes(props, ctx, mode);
}

/** Opciones de un <select> listas para pintar o exportar. */
export function getSelectOptions(node) {
  if (node?.tag !== 'select') return [];
  return parseSelectOptions(node.specialProps?.options ?? SPECIAL_SCHEMAS.select.defaults.options);
}

/**
 * Normaliza props de versiones anteriores y descarta claves desconocidas.
 * (Etapa 2: <a> con href '#enlace-pendiente', <button> con previewState.)
 */
export function migrateSpecialProps(tag, props) {
  const schema = getSpecialHandler(tag);
  if (!schema?.defaults) return null;

  const source = { ...(props || {}) };
  if (tag === 'a') {
    if (!source.linkKind) source.linkKind = 'url';
    if (source.href === '#enlace-pendiente' || source.href === '#pending-link') source.href = '';
  }

  const out = { ...schema.defaults };
  Object.keys(schema.defaults).forEach((key) => {
    if (source[key] !== undefined && source[key] !== null) out[key] = source[key];
  });
  return out;
}
