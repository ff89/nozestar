import { getEditableRegions, getActivePage, findNodeByUid, findPageById, findCustomSection } from '../../core/store.js';
import { buildClassesStyleSheet } from '../../core/cssModifier.js';
import { buildNodeAttributes, getSelectOptions, PAGE_LINK_PATTERN } from '../../core/specialElements.js';
import { isContainerLike, supportsText, isVoidTag, canContain, isCustomTag } from '../../core/nodeFactory.js';
import { resolveBehaviorsForRuntime } from '../../core/behaviors.js';
import { bindBehaviors } from '../../core/behaviorRuntime.js';
import { setDraggedNodeId, getDraggedNodeId, clearDraggedNodeId, dropPositionFor } from './dragState.js';

let onSelectCallback = () => {};
let onMoveCallback = () => {};

// Modo "Test interactions": los clics ya no seleccionan, se ejecutan los
// comportamientos. Enlaces y formularios siguen sin navegar ni enviarse.
let previewMode = false;
let unbindRuntime = null;
let dndBound = false;

const FIELD_TAGS = new Set(['input', 'textarea', 'select']);
const DROP_CLASSES = ['is-drop-inside', 'is-drop-before', 'is-drop-after'];

// Marcador para imágenes sin src (solo en el lienzo; no se exporta)
const IMG_PLACEHOLDER = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">'
  + '<rect width="640" height="360" fill="#e2e8f0"/>'
  + '<path d="M250 230l50-60 40 45 30-30 60 45z" fill="#94a3b8"/>'
  + '<circle cx="290" cy="140" r="18" fill="#94a3b8"/>'
  + '<text x="320" y="290" font-family="system-ui,sans-serif" font-size="20" fill="#64748b" text-anchor="middle">Image without a source</text>'
  + '</svg>'
)}`;

function syncDynamicStyleTag(state) {
  let styleTag = document.getElementById('editor-dynamic-classes-style');
  if (!styleTag) {
    styleTag = document.createElement('style');
    styleTag.id = 'editor-dynamic-classes-style';
    document.head.appendChild(styleTag);
  }
  // El lienzo es un <div>: los @media reales no reaccionan a su ancho, así que
  // en modo editor se aplica la cascada del breakpoint activo sin @media.
  styleTag.textContent = buildClassesStyleSheet(state.classes || {}, {
    mode: 'editor',
    activeBreakpointId: state.activeBreakpointId || 'base'
  });
}

function cssEscape(value) {
  return typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(value) : String(value).replace(/"/g, '\\"');
}

/** En el editor, un nodo se localiza por su uid interno (inmune a renombrados de id). */
export function editorRefToSelector(ref) {
  if (!ref) return null;
  if (ref.kind === 'node') return ref.uid ? `[data-uid="${cssEscape(ref.uid)}"]` : null;
  if (ref.kind === 'selector') return ref.value || null;
  return null;
}

export function initCanvas(state, onSelect, onMove) {
  onSelectCallback = onSelect;
  if (typeof onMove === 'function') onMoveCallback = onMove;
  bindCanvasDragAndDrop();
  renderCanvas(state);
}

export function isCanvasPreviewMode() {
  return previewMode;
}

export function setCanvasPreviewMode(state, enabled) {
  previewMode = Boolean(enabled);
  renderCanvas(state);
}

export function renderCanvas(state) {
  const canvasRoot = document.getElementById('canvas-root');
  if (!canvasRoot) return;

  if (unbindRuntime) {
    unbindRuntime();
    unbindRuntime = null;
  }

  syncDynamicStyleTag(state);
  canvasRoot.innerHTML = '';
  canvasRoot.classList.toggle('is-preview-mode', previewMode);

  // Las dos regiones se pintan juntas: el cuerpo de la página y, debajo, el
  // footer compartido (idéntico en todas las páginas).
  const page = getActivePage(state);
  const regions = getEditableRegions(state);
  const behaviors = [];

  regions.forEach((region) => {
    const ctx = {
      page,
      region: region.id,
      findNodeByUid: (uid) => findNodeByUid(region.root, uid),
      findPageById,
      pageLinkPattern: PAGE_LINK_PATTERN
    };
    const el = buildDomNode(region.root, state.selectedNodeId, ctx);
    el.dataset.region = region.id;
    canvasRoot.appendChild(el);
    behaviors.push(...resolveBehaviorsForRuntime(region.behaviors, editorRefToSelector));
  });

  if (previewMode) {
    unbindRuntime = bindBehaviors(canvasRoot, behaviors, {
      onError: (err, bhv) => console.warn(`[behavior ${bhv.id}]`, err)
    });
  }
}

export const renderCanvasPlaceholder = renderCanvas;

function applyAttributes(el, attrs) {
  Object.entries(attrs).forEach(([key, value]) => {
    if (value === true) el.setAttribute(key, '');
    else if (value !== false && value !== undefined && value !== null) el.setAttribute(key, String(value));
  });
}

/* ---------- arrastrar y soltar ---------- */

function clearDropMarks() {
  document
    .querySelectorAll('#canvas-root .is-drop-inside, #canvas-root .is-drop-before, #canvas-root .is-drop-after')
    .forEach((el) => el.classList.remove(...DROP_CLASSES));
}

function markDropTarget(el, position) {
  clearDropMarks();
  el.classList.add(`is-drop-${position}`);
}

/** El elemento del lienzo sobre el que se suelta, saltándose el que se arrastra. */
function dropTargetFrom(event) {
  const start = event.target instanceof Element ? event.target : null;
  const el = start?.closest('.canvas-node');
  if (!el) return null;
  // Ni el elemento arrastrado ni nada que esté dentro de él valen como destino
  if (el.closest('.is-dragging')) return null;
  return el;
}

function positionForCanvasTarget(el, event) {
  const tag = el.tagName.toLowerCase();
  // Las raíces (<body> y <footer>) no tienen hermanos: solo admiten "dentro"
  if (tag === 'body' || tag === 'footer') return 'inside';
  return dropPositionFor(el.getBoundingClientRect(), event.clientY, { allowInside: canContain(tag) });
}

/**
 * Listeners delegados en #canvas-root: el lienzo se reconstruye en cada
 * render, pero el contenedor no, así que basta con enlazarlos una vez.
 */
function bindCanvasDragAndDrop() {
  const canvasRoot = document.getElementById('canvas-root');
  if (!canvasRoot || dndBound) return;
  dndBound = true;

  canvasRoot.addEventListener('dragover', (event) => {
    if (previewMode || !getDraggedNodeId()) return;
    const el = dropTargetFrom(event);
    if (!el) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    markDropTarget(el, positionForCanvasTarget(el, event));
  });

  canvasRoot.addEventListener('dragleave', (event) => {
    const el = event.target instanceof Element ? event.target.closest('.canvas-node') : null;
    if (el) el.classList.remove(...DROP_CLASSES);
  });

  canvasRoot.addEventListener('drop', (event) => {
    if (previewMode) return;
    const el = dropTargetFrom(event);
    const dragId = getDraggedNodeId() || event.dataTransfer?.getData('text/plain');
    clearDropMarks();
    if (!el || !dragId) return;

    event.preventDefault();
    const position = positionForCanvasTarget(el, event);
    clearDraggedNodeId();
    onMoveCallback(dragId, el.dataset.nodeId, position);
  });

  canvasRoot.addEventListener('dragend', () => {
    clearDropMarks();
    clearDraggedNodeId();
  });
}

function makeDraggable(el, node, isRoot) {
  if (previewMode || isRoot) return;
  el.draggable = true;

  el.addEventListener('dragstart', (event) => {
    event.stopPropagation();
    setDraggedNodeId(node.id);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', node.id);
    }
    el.classList.add('is-dragging');
  });

  el.addEventListener('dragend', () => {
    el.classList.remove('is-dragging');
    clearDropMarks();
    clearDraggedNodeId();
  });
}

/* ---------- construcción del DOM ---------- */

/**
 * Sección de HTML externo. Se pinta dentro de un shadow root para que su CSS
 * no pueda tocar el editor, y no se puede editar aquí: solo seleccionarla y
 * moverla. Sus media queries responden al ancho real de la ventana, no al
 * ancho simulado del lienzo.
 */
function buildCustomSectionNode(node, selectedNodeId) {
  const section = findCustomSection(node.customId);
  const el = document.createElement('custom-section');

  el.id = node.id;
  el.dataset.nodeId = node.id;
  if (node.uid) el.dataset.uid = node.uid;
  if (node.customId) el.dataset.customId = node.customId;
  el.classList.add('canvas-node', 'canvas-custom-section');
  el.title = section
    ? `${section.name} · custom HTML section (edited in the Custom HTML tool)`
    : `Custom section "${node.customId}" is not available`;

  if (!previewMode && node.id === selectedNodeId) el.classList.add('is-selected');

  if (!section) {
    el.classList.add('is-unavailable');
    el.textContent = `Custom section “${node.customId}” is not in the Custom HTML document.`;
  } else {
    try {
      const shadow = el.attachShadow({ mode: 'open' });
      shadow.innerHTML = `<style>:host{display:block}${section.css}</style>${section.html}`;
    } catch {
      // Sin shadow DOM se pinta igual, aunque su CSS no quede aislado
      el.innerHTML = section.html;
    }
  }

  el.addEventListener('click', (event) => {
    if (previewMode) return;
    // Dentro de la sección nada navega mientras se edita
    event.preventDefault();
    event.stopPropagation();
    onSelectCallback(node.id);
  });

  return el;
}

function buildDomNode(node, selectedNodeId, ctx, isRoot = true) {
  if (isCustomTag(node.tag)) return buildCustomSectionNode(node, selectedNodeId);

  const el = document.createElement(node.tag);
  el.id = node.id;
  el.dataset.nodeId = node.id;
  if (node.uid) el.dataset.uid = node.uid;
  // El nombre es una etiqueta del editor: se muestra como tooltip, no como atributo name
  el.title = node.name ? `${node.name} <${node.tag}>` : `<${node.tag}>`;

  el.classList.add('canvas-node');
  (node.classes || []).forEach((cls) => { if (cls) el.classList.add(cls); });

  // En modo prueba se usan los :hover/:active reales, no la simulación
  const previewState = node.previewState || node.specialProps?.previewState;
  if (!previewMode && previewState && previewState !== 'base') {
    el.dataset.previewState = previewState;
  }

  if (!previewMode && node.id === selectedNodeId) {
    el.classList.add('is-selected');
  }

  applyAttributes(el, buildNodeAttributes(node, ctx, 'editor'));

  if (node.tag === 'img') {
    const src = node.specialProps?.src;
    el.src = src || IMG_PLACEHOLDER;
    if (!src) el.classList.add('is-placeholder-media');
  }

  if (node.tag === 'select') {
    getSelectOptions(node).forEach(({ value, label }) => {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      el.appendChild(option);
    });
  }

  if (node.tag === 'a') el.classList.add('is-editor-link-inactive');

  if (FIELD_TAGS.has(node.tag) && !previewMode) {
    // Que los campos no capturen foco ni escritura mientras se edita
    el.tabIndex = -1;
    el.addEventListener('mousedown', (event) => event.preventDefault());
  }

  if (node.tag === 'form') {
    el.addEventListener('submit', (event) => event.preventDefault());
  }

  if (supportsText(node.tag) && node.text) {
    // Nodo de texto directo: el DOM del lienzo coincide con el exportado
    el.appendChild(document.createTextNode(node.text));
  }

  if (!isVoidTag(node.tag)) {
    const children = node.children || [];
    children.forEach((child) => el.appendChild(buildDomNode(child, selectedNodeId, ctx, false)));
    if (children.length === 0 && isContainerLike(node.tag)) {
      el.classList.add('is-empty-container');
      if (node.tag === 'body') el.dataset.emptyHint = 'Add a section to get started';
      else if (node.tag === 'footer') el.dataset.emptyHint = 'Footer · shared by every page';
      else el.dataset.emptyHint = `empty <${node.tag}>`;
    }
  }

  makeDraggable(el, node, isRoot);

  el.addEventListener('click', (event) => {
    // Nunca se navega ni se marca un checkbox mientras se edita
    if (node.tag === 'a' || (!previewMode && FIELD_TAGS.has(node.tag))) {
      event.preventDefault();
    }
    // En modo prueba no se selecciona ni se corta la propagación: así los
    // comportamientos de los elementos padre también reciben el clic.
    if (previewMode) return;

    event.stopPropagation();
    onSelectCallback(node.id);
  });

  return el;
}
