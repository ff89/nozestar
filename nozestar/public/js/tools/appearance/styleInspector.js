import {
  findNodeById,
  getActiveTree,
  getActivePage,
  collectTreeNodes,
  getProjectBehaviorClassNames,
  findCustomSection
} from '../../core/store.js';
import {
  getClassStylesForState,
  getResolvedClassStyles,
  getEffectiveClassStyles,
  formatStylesToCssText,
  parseCssTextToStyles,
  PSEUDO_STATES,
  normalizeStateKey,
  describeStateKey,
  isClassStateKey,
  parseColumnCount,
  MAX_COLUMNS,
  normalizeClassEntry
} from '../../core/cssModifier.js';
import { BASE_BREAKPOINT_ID, BREAKPOINTS, describeBreakpoint } from '../../core/breakpoints.js';
import { getSpecialHandler } from '../../core/specialElements.js';
import {
  pickImageUrl,
  bakeImageEdit,
  normalizeEdit,
  hasEdit,
  editFilterCss,
  canBake
} from '../../core/imageTools.js';
import { originalUrlFor, isUploadUrl } from '../../core/uploads.js';
import { getElementDef, supportsText, supportsLayout, isCustomTag } from '../../core/nodeFactory.js';
import {
  el,
  lengthControl,
  boxControl,
  colorControl,
  selectControl,
  segmentedControl,
  propertyRow,
  parseBox,
  formatBox,
  flattenOptions
} from './styleControls.js';

let currentState = null;
let emit = () => {};
let isEditingRawCss = false;
const ui = {};

/* ---------- opciones ---------- */

/**
 * Tipografías agrupadas por familia. Son pilas de fuentes de sistema: el
 * navegador usa la primera que tenga instalada, así que no hace falta cargar
 * nada. Para una fuente web propia está el campo "Custom font stack".
 */
export const FONT_FAMILIES = [
  {
    group: 'Sans serif',
    options: [
      { value: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif', label: 'System sans' },
      { value: 'Helvetica, Arial, sans-serif', label: 'Helvetica · Arial' },
      { value: '"Helvetica Neue", Helvetica, Arial, sans-serif', label: 'Helvetica Neue' },
      { value: '"Segoe UI", Roboto, "Noto Sans", sans-serif', label: 'Segoe UI' },
      { value: 'Roboto, "Helvetica Neue", Arial, sans-serif', label: 'Roboto' },
      { value: 'Verdana, Geneva, sans-serif', label: 'Verdana' },
      { value: 'Tahoma, Geneva, Verdana, sans-serif', label: 'Tahoma' },
      { value: '"Trebuchet MS", "Gill Sans", sans-serif', label: 'Trebuchet MS' },
      { value: '"Gill Sans", "Gill Sans MT", Calibri, sans-serif', label: 'Gill Sans' },
      { value: 'Calibri, Candara, Segoe, sans-serif', label: 'Calibri' },
      { value: 'Optima, Candara, "Gill Sans", sans-serif', label: 'Optima' },
      { value: '"Avenir Next", Avenir, "Segoe UI", sans-serif', label: 'Avenir Next' },
      { value: '"Lucida Grande", "Lucida Sans Unicode", sans-serif', label: 'Lucida Grande' },
      { value: '"Franklin Gothic Medium", "Arial Narrow", Arial, sans-serif', label: 'Franklin Gothic' },
      { value: '"Arial Narrow", Arial, sans-serif', label: 'Arial Narrow' },
      { value: '"Century Gothic", "Apple Gothic", AppleGothic, sans-serif', label: 'Century Gothic' }
    ]
  },
  {
    group: 'Serif',
    options: [
      { value: 'ui-serif, Charter, Georgia, serif', label: 'System serif' },
      { value: 'Georgia, "Times New Roman", serif', label: 'Georgia' },
      { value: '"Times New Roman", Times, serif', label: 'Times New Roman' },
      { value: 'Cambria, Georgia, serif', label: 'Cambria' },
      { value: '"Palatino Linotype", Palatino, "Book Antiqua", serif', label: 'Palatino' },
      { value: 'Garamond, "EB Garamond", Baskerville, serif', label: 'Garamond' },
      { value: 'Baskerville, "Baskerville Old Face", Georgia, serif', label: 'Baskerville' },
      { value: '"Book Antiqua", Palatino, Georgia, serif', label: 'Book Antiqua' },
      { value: 'Didot, "Playfair Display", Georgia, serif', label: 'Didot' },
      { value: 'Rockwell, "Courier Bold", Georgia, serif', label: 'Rockwell (slab)' },
      { value: '"Hoefler Text", "Baskerville Old Face", Garamond, serif', label: 'Hoefler Text' }
    ]
  },
  {
    group: 'Monospace',
    options: [
      { value: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', label: 'System mono' },
      { value: '"Courier New", Courier, monospace', label: 'Courier New' },
      { value: 'Consolas, "Lucida Console", monospace', label: 'Consolas' },
      { value: 'Menlo, Monaco, "Cascadia Mono", monospace', label: 'Menlo · Monaco' },
      { value: '"Lucida Console", Monaco, monospace', label: 'Lucida Console' },
      { value: '"Andale Mono", "Courier New", monospace', label: 'Andale Mono' }
    ]
  },
  {
    group: 'Display and handwriting',
    options: [
      { value: 'Impact, Haettenschweiler, "Arial Narrow Bold", sans-serif', label: 'Impact' },
      { value: '"Arial Black", "Arial Bold", Gadget, sans-serif', label: 'Arial Black' },
      { value: 'Copperplate, "Copperplate Gothic Light", fantasy', label: 'Copperplate' },
      { value: 'Luminari, Papyrus, fantasy', label: 'Luminari' },
      { value: 'Papyrus, Luminari, fantasy', label: 'Papyrus' },
      { value: '"Brush Script MT", "Segoe Script", cursive', label: 'Brush Script' },
      { value: '"Segoe Script", "Bradley Hand", cursive', label: 'Segoe Script' },
      { value: '"Bradley Hand", "Segoe Script", cursive', label: 'Bradley Hand' },
      { value: '"Comic Sans MS", "Comic Neue", cursive', label: 'Comic Sans' },
      { value: '"Snell Roundhand", "Brush Script MT", cursive', label: 'Snell Roundhand' }
    ]
  },
  {
    group: 'Generic families',
    options: [
      { value: 'sans-serif', label: 'sans-serif' },
      { value: 'serif', label: 'serif' },
      { value: 'monospace', label: 'monospace' },
      { value: 'cursive', label: 'cursive' },
      { value: 'fantasy', label: 'fantasy' },
      { value: '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif', label: 'Emoji' }
    ]
  }
];

const FONT_WEIGHTS = [
  { value: '300', label: 'Light (300)' },
  { value: '400', label: 'Normal (400)' },
  { value: '500', label: 'Medium (500)' },
  { value: '600', label: 'Semibold (600)' },
  { value: '700', label: 'Bold (700)' },
  { value: '800', label: 'Extrabold (800)' }
];
const SHADOWS = [
  { value: 'none', label: 'None' },
  { value: '0 1px 3px rgba(15, 23, 42, 0.12)', label: 'Soft' },
  { value: '0 4px 12px rgba(15, 23, 42, 0.15)', label: 'Medium' },
  { value: '0 12px 32px rgba(15, 23, 42, 0.2)', label: 'Strong' }
];
const BODY_WIDTHS = [
  { value: '960px', label: '960' },
  { value: '1140px', label: '1140' },
  { value: '1200px', label: '1200' },
  { value: '1320px', label: '1320' },
  { value: 'none', label: 'No limit' }
];
const INLINE_TAGS = new Set(['a', 'span']);

/**
 * Símbolos y emojis para insertar en el texto del elemento. Son caracteres
 * normales: viajan en el JSON y en el HTML sin necesidad de iconos ni fuentes
 * especiales (el navegador usa su propia fuente de emoji).
 */
export const CHARACTER_SETS = [
  {
    label: 'Punctuation',
    chars: ['—', '–', '·', '•', '…', '«', '»', '“', '”', '‘', '’', '„', '¿', '¡', '§', '¶', '†', '‡', '′', '″', '‹', '›', '⁄', '\u00a0']
  },
  {
    label: 'Arrows',
    chars: ['→', '←', '↑', '↓', '↔', '↕', '⇒', '⇐', '⇔', '⇑', '⇓', '➜', '➔', '➤', '⟶', '↗', '↘', '↙', '↖', '⤴', '⤵', '⟲', '⟳', '⏎']
  },
  {
    label: 'Math and money',
    chars: ['±', '×', '÷', '≈', '≠', '≡', '≤', '≥', '√', '∞', '∑', '∏', '∆', 'π', 'µ', '°', '%', '‰', '№', '€', '$', '£', '¥', '¢', '₽', '₹', '₿', 'ƒ']
  },
  {
    label: 'Marks',
    chars: ['✓', '✔', '✗', '✘', '★', '☆', '♥', '♡', '●', '○', '◉', '■', '□', '▲', '▼', '◆', '◇', '☑', '☐', '⚑', '⚐', '©', '®', '™', '℠', '✝', '☯', '♻']
  },
  {
    label: 'Faces',
    chars: ['😀', '😃', '😄', '😁', '😆', '😊', '🙂', '😉', '😍', '🤩', '😘', '😎', '🤓', '🤔', '🤨', '😐', '😴', '😅', '😂', '🥲', '😢', '😭', '😡', '🤯', '🥳', '😇', '🤗', '🤫', '🙄', '😬']
  },
  {
    label: 'People',
    chars: ['👍', '👎', '👏', '🙌', '🙏', '👋', '🤝', '💪', '👌', '🤞', '✌️', '👇', '👆', '👈', '👉', '✍️', '🧑', '👩', '👨', '👶', '🧓', '👥', '🗣', '👀', '🧠', '❤️', '💔', '💬', '💭', '🎉']
  },
  {
    label: 'Objects',
    chars: ['🔥', '⭐', '✨', '💡', '📌', '📎', '📐', '📏', '📊', '📈', '📉', '🗂', '📁', '📄', '📝', '✉️', '📧', '📞', '📱', '💻', '🖥', '⌨️', '🖨', '🔒', '🔓', '🔑', '⚙️', '🔧', '🛠', '🧩', '🎯', '🏆', '🎁', '🛒', '💳', '🏷️', '🔍', '🔎', '📦', '🧾']
  },
  {
    label: 'Nature and food',
    chars: ['🌱', '🌿', '🍀', '🌳', '🌸', '🌻', '🌞', '🌙', '⛅', '🌧', '⛈', '❄️', '🌊', '🏔', '🌍', '🌈', '🐝', '🐾', '🐶', '🐱', '🍎', '🍋', '🥑', '🥕', '🍞', '🧁', '🍰', '🍕', '☕', '🍵', '🍷', '🥂', '🍺', '🥗']
  },
  {
    label: 'Places and travel',
    chars: ['🏠', '🏡', '🏢', '🏬', '🏨', '🏖', '🗺', '📍', '🧭', '🚗', '🚕', '🚲', '🛴', '✈️', '🚀', '🚢', '🚇', '🚌', '⛳', '🎪', '🎓', '🏥', '🏦', '🏫', '⛪', '🗼', '🎡']
  },
  {
    label: 'Time and status',
    chars: ['⏱', '⏳', '⌛', '⏰', '📅', '🗓', '🔔', '🔕', '⚠️', '❗', '❓', 'ℹ️', '✅', '❌', '🚫', '⛔', '♻️', '🆕', '🆗', '🔄', '⏩', '⏪', '▶️', '⏸', '🔴', '🟢', '🟡', '🔵', '⚫', '⚪']
  }
];

let activeCharGroup = CHARACTER_SETS[0].label;
let charPickerOpen = false;

/**
 * Valores de opacidad y desenfoque que se están probando, por elemento y
 * destino ('img' o el fondo). Viven aquí mientras se ajustan; lo que queda
 * guardado es la imagen horneada.
 */
const editDrafts = new Map();

function editDraft(key, initial) {
  if (!editDrafts.has(key)) editDrafts.set(key, normalizeEdit(initial));
  return editDrafts.get(key);
}
/** Estructuras que admiten imagen de fondo (las grandes, no los textos). */
const BACKGROUND_IMAGE_TAGS = new Set(['body', 'footer', 'section', 'div', 'article', 'form']);
const BACKGROUND_IMAGE_PROPS = ['backgroundImage', 'backgroundSize', 'backgroundPosition', 'backgroundRepeat'];

/* ---------- contexto de edición ---------- */

function getSelectedNode() {
  if (!currentState) return null;
  return findNodeById(getActiveTree(currentState), currentState.selectedNodeId);
}

function editContext(node) {
  const classes = currentState.classes || {};
  const cls = node.activeClass && node.classes?.includes(node.activeClass) ? node.activeClass : (node.classes?.[0] || null);
  const stateKey = node.activeState || 'base';
  const bp = currentState.activeBreakpointId || BASE_BREAKPOINT_ID;
  const baseResolved = cls ? getResolvedClassStyles(classes, cls, 'base', bp) : {};
  const stateResolved = cls && stateKey !== 'base' ? getResolvedClassStyles(classes, cls, stateKey, bp) : {};
  return {
    node,
    cls,
    stateKey,
    bp,
    display: { ...baseResolved, ...stateResolved },
    own: cls ? getClassStylesForState(classes, cls, stateKey, bp) : {},
    baseResolved
  };
}

const live = (patch) => emit('setStyles', { patch, commit: false });
const commit = (patch) => emit('setStyles', { patch, commit: true });

/* ---------- inicialización ---------- */

function group(id, title, open = true) {
  const details = el('details', { id, className: 'inspector-group' });
  details.open = open;
  const summary = el('summary', { text: title });
  const body = el('div', { className: 'inspector-group-body' });
  details.append(summary, body);
  return { details, summary, body };
}

export function initStyleInspector(state, onAction) {
  currentState = state;
  emit = onAction;

  const container = document.getElementById('inspector-container');
  if (!container || ui.container) return;
  ui.container = container;

  ui.empty = el('p', { className: 'inspector-empty', text: 'Select an element in the tree or on the canvas to edit it.' });
  ui.custom = el('div', { id: 'inspector-custom-section', className: 'inspector-custom', hidden: true });
  ui.banner = el('div', { id: 'inspector-bp-banner', className: 'bp-banner' });
  ui.identity = group('inspector-identity-group', 'Identity');
  ui.classes = group('inspector-classes-group', 'Classes and state');
  ui.content = group('inspector-content-group', 'Content');
  ui.special = group('inspector-special-group', 'Special properties');

  ui.styleGroups = {};
  ui.styleWrap = el('div', { id: 'inspector-style-groups' });
  STYLE_GROUPS.forEach((def) => {
    const g = group(`inspector-style-${def.id}`, def.title, def.open !== false);
    ui.styleGroups[def.id] = g;
    ui.styleWrap.appendChild(g.details);
  });

  ui.rawCss = group('inspector-rawcss-group', 'Own CSS', false);
  ui.rawCss.details.classList.add('raw-css-group');

  container.append(
    ui.empty,
    ui.custom,
    ui.banner,
    ui.identity.details,
    ui.classes.details,
    ui.content.details,
    ui.special.details,
    ui.styleWrap,
    ui.rawCss.details
  );

  syncInspectorWithSelection(state);
}

/* ---------- sincronización ---------- */

export function syncInspectorWithSelection(state) {
  currentState = state;
  isEditingRawCss = false;
  const node = getSelectedNode();
  const isCustom = Boolean(node) && isCustomTag(node.tag);

  renderBanner(node);
  const groups = [ui.identity, ui.classes, ui.content, ui.special, ui.rawCss];
  ui.empty.hidden = Boolean(node);
  ui.styleWrap.hidden = !node || isCustom;
  groups.forEach((g) => { g.details.hidden = !node || isCustom; });
  ui.custom.hidden = !isCustom;
  ui.banner.hidden = isCustom;
  if (!node) return;

  if (isCustom) {
    renderCustomSectionPanel(node);
    return;
  }

  const c = editContext(node);
  renderIdentity(node);
  renderClasses(node, c);
  renderContent(node);
  renderSpecial(node);
  renderStyleGroups(c);
  renderRawCss(c);
}

/**
 * Tras confirmar un valor, actualiza solo los indicadores "definido aquí" y
 * el CSS propio, sin reconstruir los controles (no se pierde el foco).
 */
export function refreshInspectorMarkers() {
  const node = getSelectedNode();
  if (!node) return;
  const c = editContext(node);
  ui.styleWrap.querySelectorAll('[data-props]').forEach((row) => {
    const props = row.dataset.props.split(',');
    const isOwn = props.some((p) => p in c.own);
    row.querySelector('.prop-label')?.classList.toggle('is-own', isOwn);
    const reset = row.querySelector('.prop-reset');
    if (reset) reset.hidden = !isOwn;
  });
  if (!isEditingRawCss && ui.rawTextarea) ui.rawTextarea.value = formatStylesToCssText(c.own);
  renderBanner(node);
}

/* ---------- sección de HTML externo (solo lectura) ---------- */

function renderCustomSectionPanel(node) {
  const section = findCustomSection(node.customId);
  const body = ui.custom;
  body.innerHTML = '';

  body.append(
    el('p', { className: 'element-kind', text: 'custom-section · external HTML' }),
    el('h3', { className: 'inspector-custom-name', text: section?.name || node.customId }),
    el('p', {
      className: 'special-hint',
      text: section
        ? 'It comes from the provider with its own HTML, CSS and breakpoints. Here you can only move it up or down; its content and styles are edited in the Custom HTML tool.'
        : `This slot points at "${node.customId}", which is not in the Custom HTML document. Fetch the sections again or remove the slot there.`
    })
  );

  if (section) {
    const rows = [
      ['Identifier', section.id],
      ['Placed on', section.pageId === '*' ? 'Every page' : (currentState.pages.find((p) => p.id === section.pageId)?.name || 'Not placed')],
      ['Editable', Object.entries(section.editable || {}).filter(([, on]) => on).map(([key]) => key).join(', ') || 'nothing'],
      ['CSS', `${section.css.split('\n').length} line(s)`]
    ];
    const list = el('dl', { className: 'inspector-custom-facts' });
    rows.forEach(([label, value]) => {
      list.append(el('dt', { text: label }), el('dd', { text: String(value) }));
    });
    body.appendChild(list);
  }

  body.appendChild(el('button', {
    type: 'button',
    className: 'btn btn-secondary',
    text: 'Open the Custom HTML tool',
    onclick: () => document.dispatchEvent(new CustomEvent('dcs:navigate', { detail: { tool: 'custom' } }))
  }));
}

/* ---------- banner de ancho y estado ---------- */

function renderBanner(node) {
  const bpId = currentState.activeBreakpointId || BASE_BREAKPOINT_ID;
  const isBase = bpId === BASE_BREAKPOINT_ID;
  ui.banner.classList.toggle('is-responsive', !isBase);
  ui.banner.innerHTML = '';

  const stateKey = node?.activeState || 'base';
  const statePart = node && stateKey !== 'base' ? ` · state ${describeStateKey(stateKey)}` : '';
  ui.banner.appendChild(el('div', { className: 'bp-banner-title', text: `Editing: ${describeBreakpoint(bpId)}${statePart}` }));
  ui.banner.appendChild(el('div', {
    className: 'bp-banner-hint',
    text: isBase
      ? 'These are the default styles; narrower widths inherit them. On mobile, columns and rows stack unless you change that width.'
      : 'It only affects this width and narrower ones; everything else is inherited.'
  }));

  if (node && !isBase) {
    const c = editContext(node);
    if (Object.keys(c.own).length > 0) {
      ui.banner.appendChild(el('button', {
        type: 'button',
        className: 'btn-mini',
        text: 'Remove the tweaks for this width',
        onclick: () => emit('resetVariant')
      }));
    }
  }
}

/* ---------- identidad ---------- */

function renderIdentity(node) {
  const body = ui.identity.body;
  body.innerHTML = '';
  const isRoot = node.id === getActiveTree(currentState).id;
  const def = getElementDef(node.tag);

  body.appendChild(el('p', { className: 'element-kind', text: `<${node.tag}> · ${def.label}` }));

  const name = el('input', { type: 'text', placeholder: 'e.g. main-card', id: 'prop-node-name' });
  name.value = node.name || '';
  name.addEventListener('input', () => emit('identity', { name: name.value }));
  body.appendChild(el('div', { className: 'control-row' }, [el('label', { for: 'prop-node-name', text: 'Name in the editor' }), name]));

  const id = el('input', { type: 'text', placeholder: 'e.g. hero-section', id: 'prop-node-id', spellcheck: 'false' });
  id.value = node.id || '';
  id.disabled = isRoot;
  id.addEventListener('change', () => emit('identity', { id: id.value }));
  body.appendChild(el('div', { className: 'control-row' }, [
    el('label', { for: 'prop-node-id', text: 'ID (id attribute)' }),
    id,
    isRoot ? el('p', {
      className: 'special-hint',
      text: node.tag === 'footer'
        ? 'One footer for the whole project: what you build here shows on every page.'
        : 'The body id comes from the page. Its name, identifier (slug) and description are edited in the Pages tool.'
    }) : null
  ]));
}

/* ---------- clases y estado ---------- */

function stateOptions(node, cls) {
  const entry = cls ? normalizeClassEntry(currentState.classes[cls]) : { states: {} };
  const classStates = new Set(Object.keys(entry.states).filter(isClassStateKey));
  getProjectBehaviorClassNames().forEach((name) => classStates.add(`.${name}`));
  [node.activeState, node.previewState].forEach((key) => { if (isClassStateKey(key)) classStates.add(key); });

  return [
    { value: 'base', label: 'Normal' },
    ...PSEUDO_STATES.map((k) => ({ value: k, label: `:${k}` })),
    ...[...classStates].sort().map((k) => ({ value: k, label: `${k} (state class)` }))
  ];
}

function plainSelect(options, value, onChange, attrs = {}) {
  const select = el('select', { className: 'inspector-select', ...attrs });
  options.forEach((o) => select.appendChild(el('option', { value: o.value, text: o.label })));
  select.value = value;
  select.addEventListener('change', () => onChange(select.value));
  return select;
}

function renderClasses(node, c) {
  const body = ui.classes.body;
  body.innerHTML = '';
  const nodeClasses = node.classes || [];

  if (nodeClasses.length === 0) {
    body.appendChild(el('p', { className: 'special-hint', text: 'No class yet: editing a style will create one for this element.' }));
  } else {
    body.appendChild(el('div', { className: 'control-row' }, [
      el('label', { text: 'Class you are editing' }),
      plainSelect(nodeClasses.map((cls) => ({ value: cls, label: `.${cls}` })), c.cls, (v) => emit('setActiveClass', v))
    ]));

    const chips = el('div', { className: 'assigned-classes-list' });
    nodeClasses.forEach((cls) => {
      const chip = el('span', { className: `class-chip${cls === c.cls ? ' is-active' : ''}` });
      chip.appendChild(el('button', { type: 'button', className: 'class-chip-name', text: `.${cls}`, title: 'Edit this class', onclick: () => emit('setActiveClass', cls) }));
      chip.appendChild(el('button', { type: 'button', className: 'class-chip-remove', title: 'Remove from the element', text: '×', onclick: () => emit('removeClass', cls) }));
      chips.appendChild(chip);
    });
    body.appendChild(chips);
  }

  const others = Object.keys(currentState.classes || {}).filter((cls) => !nodeClasses.includes(cls)).sort();
  if (others.length) {
    const assign = plainSelect(others.map((cls) => ({ value: cls, label: `.${cls}` })), others[0], () => {});
    body.appendChild(el('div', { className: 'control-row' }, [
      el('label', { text: 'Add an existing class' }),
      el('div', { className: 'inline-action-row' }, [
        assign,
        el('button', { type: 'button', className: 'btn-mini', text: 'Add', onclick: () => emit('assignClass', assign.value) })
      ])
    ]));
  }

  const newClass = el('input', { type: 'text', placeholder: 'e.g. primary-button', spellcheck: 'false' });
  const create = () => { if (newClass.value.trim()) emit('createAndAssignClass', newClass.value); };
  newClass.addEventListener('keydown', (e) => { if (e.key === 'Enter') create(); });
  body.appendChild(el('div', { className: 'control-row' }, [
    el('label', { text: 'New class (copies the current one)' }),
    el('div', { className: 'inline-action-row' }, [newClass, el('button', { type: 'button', className: 'btn-mini', text: 'Create', onclick: create })])
  ]));

  // Estado
  const options = stateOptions(node, c.cls);
  body.appendChild(el('div', { className: 'control-row' }, [
    el('label', { text: 'State you are editing' }),
    plainSelect(options, c.stateKey, (v) => emit('setActiveState', v))
  ]));

  const newState = el('input', { type: 'text', placeholder: 'is-open', spellcheck: 'false' });
  const addState = () => {
    const key = normalizeStateKey(newState.value);
    if (key && isClassStateKey(key)) emit('setActiveState', key);
  };
  newState.addEventListener('keydown', (e) => { if (e.key === 'Enter') addState(); });
  body.appendChild(el('div', { className: 'control-row' }, [
    el('label', { text: 'New state class' }),
    el('div', { className: 'inline-action-row' }, [newState, el('button', { type: 'button', className: 'btn-mini', text: 'Edit', onclick: addState })]),
    el('p', { className: 'special-hint', text: 'Styles that apply when the element carries that class (for example the one a JS behavior adds).' })
  ]));

  body.appendChild(el('div', { className: 'control-row' }, [
    el('label', { text: 'Preview on the canvas as' }),
    plainSelect(options, node.previewState || 'base', (v) => emit('setPreviewState', v))
  ]));
}

/* ---------- contenido ---------- */

/** Inserta un carácter donde esté el cursor, sin perder el resto del texto. */
function insertCharacter(textarea, character) {
  const start = textarea.selectionStart ?? textarea.value.length;
  const end = textarea.selectionEnd ?? start;

  if (typeof textarea.setRangeText === 'function') {
    textarea.setRangeText(character, start, end, 'end');
  } else {
    textarea.value = `${textarea.value.slice(0, start)}${character}${textarea.value.slice(end)}`;
    textarea.selectionStart = start + character.length;
    textarea.selectionEnd = textarea.selectionStart;
  }

  textarea.focus();
  emit('text', textarea.value);
}

function characterPicker(textarea) {
  const details = el('details', { className: 'char-picker' });
  details.open = charPickerOpen;
  details.addEventListener('toggle', () => { charPickerOpen = details.open; });
  details.appendChild(el('summary', { text: 'Symbols and emoji' }));

  const groups = el('div', { className: 'char-groups' });
  const grid = el('div', { className: 'char-grid' });

  const fillGrid = () => {
    grid.innerHTML = '';
    const set = CHARACTER_SETS.find((g) => g.label === activeCharGroup) || CHARACTER_SETS[0];
    set.chars.forEach((character) => {
      grid.appendChild(el('button', {
        type: 'button',
        className: 'char-btn',
        text: character,
        title: character === '\u00a0' ? 'Insert a non-breaking space' : `Insert ${character}`,
        onclick: () => insertCharacter(textarea, character)
      }));
    });
  };

  CHARACTER_SETS.forEach((set) => {
    groups.appendChild(el('button', {
      type: 'button',
      className: `btn-mini char-group${set.label === activeCharGroup ? ' is-active' : ''}`,
      text: set.label,
      onclick: () => {
        activeCharGroup = set.label;
        groups.querySelectorAll('.char-group').forEach((b) => b.classList.toggle('is-active', b.textContent === set.label));
        fillGrid();
      }
    }));
  });

  fillGrid();
  details.append(
    groups,
    grid,
    el('p', { className: 'special-hint', text: 'Inserted where the cursor is in the text above.' })
  );
  return details;
}

function renderContent(node) {
  const body = ui.content.body;
  body.innerHTML = '';
  const def = getElementDef(node.tag);

  if (supportsText(node.tag)) {
    const text = el('textarea', { rows: '2', className: 'content-text', placeholder: 'Type the text…', id: 'prop-text' });
    text.value = node.text || '';
    text.addEventListener('input', () => emit('text', text.value));
    body.appendChild(el('div', { className: 'control-row' }, [el('label', { for: 'prop-text', text: 'Text' }), text]));
    body.appendChild(characterPicker(text));
    return;
  }

  const hints = {
    root: node.tag === 'footer'
      ? 'The footer holds the content shared by every page. Add blocks and sections inside it.'
      : 'The body holds the page content. Add blocks and sections inside it.',
    container: 'Containers carry no text of their own: add a heading, paragraph or list inside.',
    list: 'The text lives in each <li> item of the list.',
    void: 'This element has no content; it is configured in its properties.',
    field: 'The hint text is set in its properties (placeholder). Add a <label> for the field title.'
  };
  body.appendChild(el('p', { className: 'special-hint', text: hints[def.kind] || 'This element takes no text.' }));
}

/* ---------- propiedades especiales ---------- */

function fieldControl(field, props, node, rerender) {
  const value = props[field.key] ?? '';
  const send = (v) => emit('specialProp', { [field.key]: v });

  switch (field.type) {
    case 'select': {
      return plainSelect(field.options, value || field.options[0].value, (v) => { send(v); rerender(); });
    }
    case 'checkbox': {
      const check = el('input', { type: 'checkbox' });
      check.checked = Boolean(value);
      check.addEventListener('change', () => { send(check.checked); rerender(); });
      return el('label', { className: 'behavior-check' }, [check, field.label]);
    }
    case 'number': {
      const input = el('input', { type: 'number', min: field.min ?? undefined, max: field.max ?? undefined, placeholder: field.placeholder || '' });
      input.value = value;
      input.addEventListener('input', () => send(input.value === '' ? '' : Number(input.value)));
      return input;
    }
    case 'textarea': {
      const area = el('textarea', { rows: '4', placeholder: field.placeholder || '', spellcheck: 'false' });
      area.value = value;
      area.addEventListener('input', () => send(area.value));
      return area;
    }
    case 'node-ref': {
      const nodes = collectTreeNodes(getActiveTree(currentState))
        .filter(({ node: n }) => n.uid !== node.uid && n.tag !== 'body')
        .filter(({ node: n }) => !field.filterTags || field.filterTags.includes(n.tag));
      const options = [{ value: '', label: nodes.length ? 'Pick an element…' : 'No elements available' }]
        .concat(nodes.map(({ node: n, depth }) => ({ value: n.uid, label: `${'  '.repeat(depth)}<${n.tag}> #${n.id}` })));
      return plainSelect(options, value, (v) => send(v));
    }
    case 'page-ref': {
      const current = getActivePage(currentState);
      const pages = currentState.pages.filter((p) => p.id !== current.id);
      const options = [{ value: '', label: pages.length ? 'Pick a page…' : 'Create another page first' }]
        .concat(pages.map((p) => ({ value: p.id, label: `${p.name} (${p.slug})` })));
      return plainSelect(options, value, (v) => send(v));
    }
    case 'image': {
      const input = el('input', { type: 'text', placeholder: field.placeholder || '', spellcheck: 'false' });
      input.value = value;
      input.addEventListener('change', () => { send(input.value.trim()); rerender(); });
      const choose = el('button', {
        type: 'button',
        className: 'btn-mini',
        text: 'Choose…',
        title: 'Pick one of the uploaded files',
        onclick: async () => {
          const url = await pickImageUrl({ currentUrl: value, title: field.label });
          if (url === null) return;
          send(url);
          rerender();
        }
      });
      return el('div', { className: 'inline-action-row' }, [input, choose]);
    }
    default: {
      const input = el('input', { type: 'text', placeholder: field.placeholder || '', spellcheck: 'false' });
      input.value = value;
      input.addEventListener('input', () => send(input.value));
      return input;
    }
  }
}

/**
 * Editor de imagen: opacidad y desenfoque. La vista previa usa filtros CSS,
 * pero al guardar se hornean sobre los píxeles y se sube una imagen nueva
 * (el servidor deja solo el original y esta última versión).
 */
function imageEditBlock({ key, url, initialEdit, onApplied, onRestored }) {
  const box = el('details', { className: 'image-edit' });
  box.open = hasEdit(initialEdit);
  box.appendChild(el('summary', { text: 'Edit the image' }));

  const draft = editDraft(key, initialEdit);
  const original = originalUrlFor(url);

  if (!canBake(original)) {
    box.appendChild(el('p', {
      className: 'special-hint',
      text: 'Only uploaded images can be edited: add it in the Uploads tool and pick it here.'
    }));
    return box;
  }

  const preview = el('img', { className: 'image-edit-preview', src: original, alt: '' });
  const status = el('p', { className: 'special-hint', text: '' });
  const syncPreview = () => {
    preview.style.filter = editFilterCss(draft);
    status.textContent = `Opacity ${Math.round(draft.opacity * 100)}% · blur ${draft.blur}px. Saving writes a new image and drops the previous edited version.`;
  };

  const slider = (label, value, min, max, step, onInput) => {
    const range = el('input', { type: 'range', min: String(min), max: String(max), step: String(step) });
    range.value = String(value);
    const output = el('span', { className: 'val-display', text: String(value) });
    range.addEventListener('input', () => {
      output.textContent = range.value;
      onInput(Number(range.value));
      syncPreview();
    });
    return el('div', { className: 'control-row' }, [
      el('div', { className: 'prop-head' }, [el('span', { className: 'prop-label', text: label }), output]),
      range
    ]);
  };

  const apply = el('button', { type: 'button', className: 'btn-mini btn-save-css', text: 'Save as a new image' });
  apply.addEventListener('click', async () => {
    apply.disabled = true;
    apply.textContent = 'Saving…';
    const result = await bakeImageEdit({ sourceUrl: url, edit: draft });
    apply.disabled = false;
    apply.textContent = 'Save as a new image';

    if (result.error) {
      status.textContent = result.error;
      return;
    }
    onApplied(result.url, { ...draft });
  });

  const actions = el('div', { className: 'raw-css-actions' }, [apply]);
  if (isUploadUrl(url) && url !== original) {
    actions.appendChild(el('button', {
      type: 'button',
      className: 'btn-mini',
      text: 'Back to the original',
      onclick: () => {
        editDrafts.delete(key);
        onRestored(original);
      }
    }));
  }

  box.append(
    preview,
    slider('Opacity (%)', Math.round(draft.opacity * 100), 5, 100, 1, (v) => { draft.opacity = v / 100; }),
    slider('Blur (px)', draft.blur, 0, 40, 1, (v) => { draft.blur = v; }),
    status,
    actions
  );
  syncPreview();
  return box;
}

function renderSpecial(node) {
  const schema = getSpecialHandler(node.tag);
  const body = ui.special.body;
  body.innerHTML = '';
  ui.special.details.hidden = !schema;
  if (!schema) return;

  ui.special.summary.textContent = schema.title;

  const props = { ...(schema.defaults || {}), ...(node.specialProps || {}) };
  if (schema.note) body.appendChild(el('p', { className: 'special-hint', text: schema.note }));

  (schema.fields || []).forEach((field) => {
    if (field.visibleIf && !field.visibleIf(props)) return;
    const control = fieldControl(field, props, node, () => renderSpecial(getSelectedNode() || node));
    if (field.type === 'checkbox') {
      body.appendChild(el('div', { className: 'control-row' }, [control]));
    } else {
      body.appendChild(el('div', { className: 'control-row' }, [
        el('label', { text: field.label }),
        control,
        field.hint ? el('p', { className: 'special-hint', text: field.hint }) : null
      ]));
    }
  });

  if (node.tag === 'img' && props.src) {
    body.appendChild(imageEditBlock({
      key: `${node.id}:img`,
      url: props.src,
      initialEdit: { opacity: props.editOpacity, blur: props.editBlur },
      onApplied: (newUrl, edit) => {
        emit('specialProp', {
          src: newUrl,
          originalSrc: originalUrlFor(props.src) || props.src,
          editOpacity: edit.opacity,
          editBlur: edit.blur
        });
        renderSpecial(getSelectedNode() || node);
      },
      onRestored: (originalUrl) => {
        emit('specialProp', { src: originalUrl, originalSrc: originalUrl, editOpacity: 1, editBlur: 0 });
        renderSpecial(getSelectedNode() || node);
      }
    }));
  }
}

/* ---------- grupos de estilo ---------- */

function row(c, { label, props, control, hint }) {
  const isOwn = props.some((p) => p in c.own);
  const r = propertyRow({
    label,
    control,
    isOwn: true,
    hint,
    onReset: () => {
      const patch = {};
      props.forEach((p) => { patch[p] = null; });
      emit('setStyles', { patch, commit: true, resync: true });
    }
  });
  r.dataset.props = props.join(',');
  r.querySelector('.prop-label').classList.toggle('is-own', isOwn);
  const reset = r.querySelector('.prop-reset');
  if (reset) reset.hidden = !isOwn;
  return r;
}

function lengthRow(c, prop, label, options = {}) {
  return row(c, {
    label,
    props: [prop],
    hint: options.hint,
    control: lengthControl({
      value: c.display[prop] ?? '',
      ...options,
      onInput: (v) => live({ [prop]: v }),
      onCommit: (v) => commit({ [prop]: v })
    })
  });
}

function colorRow(c, prop, label) {
  return row(c, {
    label,
    props: [prop],
    control: colorControl({ value: c.display[prop] ?? '', onInput: (v) => live({ [prop]: v }), onCommit: (v) => commit({ [prop]: v }) })
  });
}

function selectRow(c, prop, label, options, hint, extra = {}) {
  return row(c, {
    label,
    props: [prop],
    hint,
    control: selectControl({
      value: c.display[prop] ?? '',
      options,
      ...extra,
      onCommit: (v) => commit({ [prop]: v })
    })
  });
}

function blockPositionOf(display) {
  const [, right, , left] = parseBox(display.margin || '');
  if (right === 'auto' && left === 'auto') return 'center';
  if (left === 'auto') return 'right';
  if (right === 'auto') return 'left';
  return '';
}

function renderLayoutGroup(body, c) {
  const { node } = c;
  const isRoot = node.tag === 'body' || node.tag === 'footer';

  // Posición del bloque (centrar)
  if (INLINE_TAGS.has(node.tag)) {
    body.appendChild(el('p', { className: 'special-hint', text: 'To centre a link or inline text, align the text of the element that contains it.' }));
  } else {
    const hasWidth = ['width', 'maxWidth'].some((p) => c.display[p] && !['auto', 'none', '100%'].includes(c.display[p]));
    const needsWidth = !['img', 'button'].includes(node.tag) && !hasWidth;
    body.appendChild(row(c, {
      label: 'Block position',
      props: ['margin'],
      hint: needsWidth ? 'For the centring to show, set a width or maximum width smaller than its container.' : '',
      control: segmentedControl({
        value: blockPositionOf(c.display),
        options: [
          { value: 'left', label: 'Left' },
          { value: 'center', label: 'Centre' },
          { value: 'right', label: 'Right' }
        ],
        onCommit: (position) => emit('setBlockPosition', { position })
      })
    }));
  }

  if (isRoot) {
    body.appendChild(row(c, {
      label: 'Maximum content width',
      props: ['maxWidth'],
      hint: 'Recommended: 1200 px. The content is centred on wide screens.',
      control: segmentedControl({
        value: c.display.maxWidth || '',
        options: BODY_WIDTHS,
        allowClear: false,
        onCommit: (v) => emit('setStyles', { patch: { maxWidth: v }, commit: true, resync: true })
      })
    }));
  }

  body.appendChild(lengthRow(c, 'width', 'Width', { units: ['%', 'px', 'vw', 'rem'], keywords: ['auto', 'fit-content'], sliderMax: 1400 }));
  body.appendChild(lengthRow(c, 'maxWidth', 'Maximum width', { units: ['px', '%', 'vw', 'rem'], keywords: ['none'], sliderMax: 1600 }));
  body.appendChild(lengthRow(c, 'minHeight', 'Minimum height', { units: ['px', 'vh', 'rem', '%'], keywords: ['auto'], sliderMax: 800 }));

  // Ocultar por ancho
  const isBase = c.bp === BASE_BREAKPOINT_ID;
  const hidden = c.own.display === 'none';
  const check = el('input', { type: 'checkbox', disabled: isBase });
  check.checked = hidden;
  check.addEventListener('change', () => emit('setStyles', { patch: { display: check.checked ? 'none' : null }, commit: true, resync: true }));
  body.appendChild(el('div', { className: 'control-row' }, [
    el('label', { className: 'behavior-check' }, [check, 'Hide at this width']),
    el('p', {
      className: 'special-hint',
      text: isBase
        ? 'Pick a narrower width under View width (tablet, mobile) to hide it only there.'
        : 'It is hidden at this width and at narrower ones.'
    })
  ]));
}

function layoutModeOf(display) {
  if (display.display === 'grid') return 'columns';
  if (display.display === 'flex') return 'row';
  return 'stack';
}

/** Resumen por ancho contando el apilado automático del móvil. */
function columnsSummary(cls) {
  if (!cls) return '';
  return BREAKPOINTS.map((bp) => {
    const resolved = getEffectiveClassStyles(currentState.classes, cls, 'base', bp.id);
    if (resolved.display === 'none') return `${bp.label} hidden`;
    if (resolved.display === 'grid') return `${bp.label} ${parseColumnCount(resolved.gridTemplateColumns) || 1}`;
    if (resolved.display === 'flex') {
      return `${bp.label} ${String(resolved.flexDirection || 'row').startsWith('column') ? 'stacked' : 'row'}`;
    }
    return `${bp.label} 1`;
  }).join(' · ');
}

function renderDistributionGroup(body, c) {
  const mode = layoutModeOf(c.baseResolved);

  body.appendChild(el('div', { className: 'control-row' }, [
    el('span', { className: 'prop-label', text: 'How the children are laid out' }),
    segmentedControl({
      value: mode,
      allowClear: false,
      options: [
        { value: 'stack', label: 'Stacked', title: 'One below the other' },
        { value: 'columns', label: 'Columns', title: 'Grid of equal columns' },
        { value: 'row', label: 'Row', title: 'In line, wrapping when they do not fit' }
      ],
      onCommit: (v) => emit('setLayoutMode', { mode: v })
    })
  ]));

  if (mode === 'columns') {
    const count = parseColumnCount(c.baseResolved.gridTemplateColumns) || 1;
    const isBase = c.bp === BASE_BREAKPOINT_ID;
    body.appendChild(row(c, {
      label: 'Number of columns',
      props: ['gridTemplateColumns'],
      hint: isBase
        ? 'They spread out on their own at narrower widths and always stack on mobile. To set them by hand, switch the view width.'
        : 'It only changes at this width and narrower ones.',
      control: segmentedControl({
        value: String(count),
        allowClear: false,
        options: Array.from({ length: MAX_COLUMNS }, (_, i) => ({ value: String(i + 1), label: String(i + 1) })),
        onCommit: (v) => emit('setColumns', { count: Number(v) })
      })
    }));
    body.appendChild(el('p', { className: 'columns-summary', text: columnsSummary(c.cls) }));
  }

  if (mode === 'row') {
    body.appendChild(el('p', { className: 'columns-summary', text: columnsSummary(c.cls) }));
  }

  if (mode !== 'stack') {
    body.appendChild(lengthRow(c, 'gap', 'Space between children', { units: ['px', 'rem', '%', 'em'], sliderMax: 80 }));
    body.appendChild(selectRow(c, 'alignItems', mode === 'columns' ? 'Vertical alignment in the row' : 'Vertical alignment', [
      { value: 'stretch', label: 'Stretch' },
      { value: 'start', label: 'Top' },
      { value: 'center', label: 'Centre' },
      { value: 'end', label: 'Bottom' }
    ]));
  }
  if (mode === 'row') {
    body.appendChild(selectRow(c, 'justifyContent', 'Horizontal distribution', [
      { value: 'flex-start', label: 'At the start' },
      { value: 'center', label: 'Centred' },
      { value: 'flex-end', label: 'At the end' },
      { value: 'space-between', label: 'Spread out' }
    ]));
  }
}

function boxRow(c, prop, label, options) {
  return row(c, {
    label,
    props: [prop],
    control: boxControl({
      value: c.display[prop] ?? '',
      ...options,
      onInput: (v) => live({ [prop]: v }),
      onCommit: (v) => commit({ [prop]: v })
    })
  });
}

function renderSpacingGroup(body, c) {
  body.appendChild(boxRow(c, 'padding', 'Inner spacing (padding)', { units: ['px', '%', 'rem', 'em'] }));
  body.appendChild(boxRow(c, 'margin', 'Outer spacing (margin)', { units: ['px', '%', 'rem', 'em'], keywords: ['auto'], allowNegative: true }));
}

function renderTypographyGroup(body, c) {
  body.appendChild(lengthRow(c, 'fontSize', 'Font size', { units: ['px', 'rem', 'em', '%'], sliderMax: 96 }));
  body.appendChild(selectRow(c, 'fontWeight', 'Weight', FONT_WEIGHTS));
  body.appendChild(lengthRow(c, 'lineHeight', 'Line height', { units: ['', 'px', 'rem'] }));
  body.appendChild(row(c, {
    label: 'Text alignment',
    props: ['textAlign'],
    control: segmentedControl({
      value: c.display.textAlign || '',
      options: [
        { value: 'left', label: 'Left' },
        { value: 'center', label: 'Centre' },
        { value: 'right', label: 'Right' },
        { value: 'justify', label: 'Just.', title: 'Justified' }
      ],
      onCommit: (v) => emit('setStyles', { patch: { textAlign: v }, commit: true, resync: true })
    })
  }));
  body.appendChild(colorRow(c, 'color', 'Text color'));
  body.appendChild(selectRow(c, 'fontFamily', 'Font family', FONT_FAMILIES, '', { fontPreview: true }));
  body.appendChild(customFontRow(c));
  if (supportsText(c.node.tag)) {
    body.appendChild(selectRow(c, 'textDecoration', 'Decoration', [
      { value: 'none', label: 'None' },
      { value: 'underline', label: 'Underline' },
      { value: 'line-through', label: 'Strikethrough' }
    ]));
  }
}

/** 'url("foto.jpg")' -> 'foto.jpg' (y deja pasar gradientes u otros valores CSS). */
export function parseBackgroundImage(value) {
  const text = String(value || '').trim();
  if (!text || text === 'none') return '';
  const match = text.match(/^url\((['"]?)([\s\S]*?)\1\)$/i);
  return match ? match[2] : text;
}

export function toBackgroundImageValue(raw) {
  const text = String(raw || '').trim();
  if (!text) return '';
  if (/^(none|url\(|linear-gradient|radial-gradient|conic-gradient|image-set)/i.test(text)) return text;
  return `url("${text.replace(/"/g, '%22')}")`;
}

function renderBackgroundImage(body, c) {
  const current = parseBackgroundImage(c.display.backgroundImage);

  const input = el('input', { type: 'text', placeholder: 'https://… or /uploads/photo.jpg', spellcheck: 'false' });
  input.value = current;

  const commitImage = (raw) => {
    const value = toBackgroundImageValue(raw);
    if (!value) {
      const patch = {};
      BACKGROUND_IMAGE_PROPS.forEach((prop) => { patch[prop] = null; });
      emit('setStyles', { patch, commit: true, resync: true });
      return;
    }
    // Al poner una imagen se completan los valores que hagan falta
    const patch = { backgroundImage: value };
    if (!c.display.backgroundSize) patch.backgroundSize = 'cover';
    if (!c.display.backgroundPosition) patch.backgroundPosition = 'center';
    if (!c.display.backgroundRepeat) patch.backgroundRepeat = 'no-repeat';
    emit('setStyles', { patch, commit: true, resync: true });
  };

  input.addEventListener('change', () => commitImage(input.value));
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') commitImage(input.value); });

  const choose = el('button', {
    type: 'button',
    className: 'btn-mini',
    text: 'Choose…',
    title: 'Pick one of the uploaded files',
    onclick: async () => {
      const url = await pickImageUrl({ currentUrl: current, title: 'Background image' });
      if (url === null) return;
      commitImage(url);
    }
  });

  body.appendChild(row(c, {
    label: 'Background image',
    props: ['backgroundImage'],
    control: el('div', { className: 'inline-action-row' }, [input, choose]),
    hint: current
      ? 'The background color shows through where the image does not reach and while it loads.'
      : 'Pick an uploaded file or paste a URL. Leave it empty to remove the image.'
  }));

  if (!current) return;

  body.appendChild(row(c, {
    label: 'Image fit',
    props: ['backgroundSize'],
    control: segmentedControl({
      value: c.display.backgroundSize || 'cover',
      allowClear: false,
      options: [
        { value: 'cover', label: 'Cover', title: 'Fills the box and crops what does not fit' },
        { value: 'contain', label: 'Contain', title: 'Shows the whole image inside the box' },
        { value: 'auto', label: 'Original', title: 'Original size' }
      ],
      onCommit: (v) => emit('setStyles', { patch: { backgroundSize: v }, commit: true, resync: true })
    })
  }));

  body.appendChild(selectRow(c, 'backgroundPosition', 'Image position', [
    { value: 'center', label: 'Centre' },
    { value: 'top', label: 'Top' },
    { value: 'bottom', label: 'Bottom' },
    { value: 'left', label: 'Left' },
    { value: 'right', label: 'Right' },
    { value: 'top left', label: 'Top left' },
    { value: 'top right', label: 'Top right' },
    { value: 'bottom left', label: 'Bottom left' },
    { value: 'bottom right', label: 'Bottom right' }
  ]));

  body.appendChild(row(c, {
    label: 'Repeat',
    props: ['backgroundRepeat'],
    control: segmentedControl({
      value: c.display.backgroundRepeat || 'no-repeat',
      allowClear: false,
      options: [
        { value: 'no-repeat', label: 'Once' },
        { value: 'repeat', label: 'Tile' },
        { value: 'repeat-x', label: 'Tile →' },
        { value: 'repeat-y', label: 'Tile ↓' }
      ],
      onCommit: (v) => emit('setStyles', { patch: { backgroundRepeat: v }, commit: true, resync: true })
    })
  }));

  body.appendChild(imageEditBlock({
    key: `${c.node.id}:bg`,
    url: current,
    initialEdit: { opacity: 1, blur: 0 },
    onApplied: (newUrl) => emit('setStyles', {
      patch: { backgroundImage: toBackgroundImageValue(newUrl) },
      commit: true,
      resync: true
    }),
    onRestored: (originalUrl) => emit('setStyles', {
      patch: { backgroundImage: toBackgroundImageValue(originalUrl) },
      commit: true,
      resync: true
    })
  }));
}

/** Pila de fuentes escrita a mano (una fuente web propia, por ejemplo). */
function customFontRow(c) {
  const known = new Set(flattenOptions(FONT_FAMILIES));
  const current = c.display.fontFamily || '';
  const input = el('input', {
    type: 'text',
    id: 'prop-font-custom',
    placeholder: '"Inter", system-ui, sans-serif',
    spellcheck: 'false'
  });
  input.value = known.has(current) ? '' : current;

  const send = () => emit('setStyles', { patch: { fontFamily: input.value.trim() }, commit: true, resync: true });
  input.addEventListener('change', send);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });

  return el('div', { className: 'control-row' }, [
    el('label', { for: 'prop-font-custom', text: 'Custom font stack' }),
    input,
    el('p', {
      className: 'special-hint',
      text: 'Any family you load yourself. Put fallbacks after it, separated by commas.'
    })
  ]);
}

function renderDecorationGroup(body, c) {
  body.appendChild(colorRow(c, 'backgroundColor', 'Background color'));
  if (BACKGROUND_IMAGE_TAGS.has(c.node.tag)) renderBackgroundImage(body, c);
  body.appendChild(lengthRow(c, 'borderWidth', 'Border width', { units: ['px'], sliderMax: 12 }));
  body.appendChild(selectRow(c, 'borderStyle', 'Border style', [
    { value: 'none', label: 'No border' },
    { value: 'solid', label: 'Solid' },
    { value: 'dashed', label: 'Dashed' },
    { value: 'dotted', label: 'Dotted' }
  ]));
  body.appendChild(colorRow(c, 'borderColor', 'Border color'));
  body.appendChild(lengthRow(c, 'borderRadius', 'Corner rounding', { units: ['px', '%', 'rem'], sliderMax: 60 }));
  body.appendChild(selectRow(c, 'boxShadow', 'Shadow', SHADOWS));
}

function renderMediaGroup(body, c) {
  body.appendChild(lengthRow(c, 'height', 'Height', { units: ['px', '%', 'vh', 'rem'], keywords: ['auto'], sliderMax: 800 }));
  body.appendChild(selectRow(c, 'aspectRatio', 'Aspect ratio', [
    { value: 'auto', label: 'Original' },
    { value: '16 / 9', label: '16:9' },
    { value: '4 / 3', label: '4:3' },
    { value: '1 / 1', label: 'Square' },
    { value: '3 / 4', label: 'Portrait 3:4' }
  ]));
  body.appendChild(selectRow(c, 'objectFit', 'Fit', [
    { value: 'cover', label: 'Cover (crops)' },
    { value: 'contain', label: 'Contain (no cropping)' },
    { value: 'fill', label: 'Stretch' }
  ], 'It shows when the image has a fixed height or aspect ratio.'));
}

const STYLE_GROUPS = [
  { id: 'layout', title: 'Layout and width', render: renderLayoutGroup },
  { id: 'distribution', title: 'Distribution and columns', visible: (n) => supportsLayout(n.tag), render: renderDistributionGroup },
  { id: 'spacing', title: 'Spacing', render: renderSpacingGroup },
  { id: 'typography', title: 'Typography', visible: (n) => !['img', 'hr'].includes(n.tag), render: renderTypographyGroup },
  { id: 'decoration', title: 'Background and border', render: renderDecorationGroup },
  { id: 'media', title: 'Image', visible: (n) => n.tag === 'img', render: renderMediaGroup }
];

function renderStyleGroups(c) {
  STYLE_GROUPS.forEach((def) => {
    const g = ui.styleGroups[def.id];
    const visible = !def.visible || def.visible(c.node);
    g.details.hidden = !visible;
    g.body.innerHTML = '';
    if (visible) def.render(g.body, c);
  });
}

/* ---------- CSS propio en texto ---------- */

function setOtherControlsDisabled(disabled) {
  ui.container.querySelectorAll('input, select, button, textarea').forEach((control) => {
    if (control === ui.rawTextarea || control === ui.btnSaveCss || control === ui.btnCancelCss) return;
    if (control.closest('[data-inspector-independent]')) return;
    control.disabled = disabled;
  });
}

function renderRawCss(c) {
  const body = ui.rawCss.body;
  body.innerHTML = '';
  const where = [c.cls ? `.${c.cls}` : 'no class', describeStateKey(c.stateKey), c.bp === BASE_BREAKPOINT_ID ? 'base' : `@${c.bp}`].join(' · ');
  ui.rawCss.summary.textContent = `Own CSS (${where})`;

  const textarea = el('textarea', { className: 'raw-css-textarea', rows: '7', spellcheck: 'false', readonly: true });
  textarea.value = formatStylesToCssText(c.own);
  textarea.placeholder = '/* No declarations in this variant */';

  const btnEdit = el('button', { type: 'button', className: 'btn-mini', text: 'Edit' });
  const btnSave = el('button', { type: 'button', className: 'btn-mini btn-save-css', text: 'Save', hidden: true });
  const btnCancel = el('button', { type: 'button', className: 'btn-mini', text: 'Cancel', hidden: true });
  ui.rawTextarea = textarea;
  ui.btnSaveCss = btnSave;
  ui.btnCancelCss = btnCancel;

  const setEditing = (editing) => {
    isEditingRawCss = editing;
    textarea.readOnly = !editing;
    textarea.classList.toggle('is-editable', editing);
    btnEdit.hidden = editing;
    btnSave.hidden = !editing;
    btnCancel.hidden = !editing;
    setOtherControlsDisabled(editing);
    if (editing) textarea.focus();
  };

  btnEdit.addEventListener('click', () => setEditing(true));
  btnCancel.addEventListener('click', () => syncInspectorWithSelection(currentState));
  btnSave.addEventListener('click', () => {
    isEditingRawCss = false;
    emit('replaceStyles', parseCssTextToStyles(textarea.value));
  });

  body.append(el('div', { className: 'raw-css-actions' }, [btnEdit, btnCancel, btnSave]), textarea);
}
