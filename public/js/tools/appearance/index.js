import {
  state,
  getActivePage,
  getActiveTree,
  getActiveRegion,
  selectNodeAnywhere,
  findNodeById,
  findNodeByUid,
  assignClassToNode,
  removeClassFromNode,
  setNodeActiveClass,
  createClassRule,
  updateNodeIdentity,
  updateNodeSpecialProps,
  setNodeText,
  setNodeEditState,
  setNodePreviewState,
  ensureNodeEditableClass,
  ensureStructuralIds,
  moveNodeToTarget,
  syncCustomPlacements,
  addBehavior,
  updateBehavior,
  removeBehavior
} from '../../core/store.js';
import {
  applyClassStylePatch,
  replaceClassStateStyles,
  normalizeClassEntry,
  applyColumnsLayout,
  applyLayoutMode,
  getResolvedClassStyles,
  describeStateKey
} from '../../core/cssModifier.js';
import {
  BASE_BREAKPOINT_ID,
  resolveBreakpointIdForWidth,
  describeBreakpoint
} from '../../core/breakpoints.js';
import { markDirty } from '../../core/documents.js';
import { scheduleAutosave } from '../../core/workspace.js';
import { notify } from '../../core/dom.js';
import { initTreePanel, renderTree } from './treePanel.js';
import { initCanvas, renderCanvas, setCanvasPreviewMode, isCanvasPreviewMode } from './canvas.js';
import { initStyleInspector, syncInspectorWithSelection, refreshInspectorMarkers } from './styleInspector.js';
import { initBehaviorPanel, renderBehaviorPanel } from './behaviorPanel.js';
import { openSaveDialog } from './saveDialog.js';
import { parseBox, formatBox } from './styleControls.js';
import { initHistory, recordHistory, undoHistory, canUndo } from './history.js';
import { APPEARANCE_TEMPLATE } from './template.js';

/**
 * Herramienta Appearance: el editor del <body> de cada página.
 *
 * Es la dueña de body.json (estructura, clases y comportamientos). No crea ni
 * elimina páginas: solo cambia de página con el selector del panel izquierdo.
 */
const NARROW_LAYOUT = 1300; // debe coincidir con la media query de styles.css
const panelVisibility = { left: true, right: true };
let initialized = false;

/* =================== cambios =================== */

/**
 * Un cambio real del cuerpo: entra en el historial (Ctrl+Z), marca body.json
 * como pendiente de guardar y programa la copia local.
 */
function commitChange(coalesceKey = null) {
  recordHistory(state, { coalesceKey });
  markDirty('body');
  scheduleAutosave();
}

function undoLastChange() {
  if (!canUndo()) {
    notify('There is nothing left to undo.', 'warning');
    return;
  }
  undoHistory(state);
  ensureStructuralIds(state);
  // La región activa se recalcula desde la selección recuperada
  if (state.selectedNodeId) selectNodeAnywhere(state.selectedNodeId);
  markDirty('body');
  refreshAll();
  notify('Change undone.');
}

/* =================== paneles y ancho de vista =================== */

function initPanelToggles() {
  const layout = document.querySelector('.app-layout');
  const btnLeft = document.getElementById('btn-toggle-left');
  const btnRight = document.getElementById('btn-toggle-right');
  const quickLeft = document.getElementById('quick-toggle-left');
  const quickRight = document.getElementById('quick-toggle-right');

  // En ventanas estrechas los paneles se superponen al lienzo: empiezan ocultos
  if (window.innerWidth <= NARROW_LAYOUT) {
    panelVisibility.left = false;
    panelVisibility.right = false;
  }

  const syncPanels = () => {
    layout.classList.toggle('left-hidden', !panelVisibility.left);
    layout.classList.toggle('right-hidden', !panelVisibility.right);

    const leftLabel = panelVisibility.left ? 'Hide' : 'Show';
    const rightLabel = panelVisibility.right ? 'Hide' : 'Show';

    if (btnLeft) {
      btnLeft.textContent = leftLabel;
      btnLeft.setAttribute('aria-expanded', String(panelVisibility.left));
    }
    if (btnRight) {
      btnRight.textContent = rightLabel;
      btnRight.setAttribute('aria-expanded', String(panelVisibility.right));
    }
    if (quickLeft) quickLeft.textContent = `Tree: ${leftLabel}`;
    if (quickRight) quickRight.textContent = `Inspector: ${rightLabel}`;
  };

  const toggleSide = (side) => {
    panelVisibility[side] = !panelVisibility[side];
    syncPanels();
  };

  btnLeft?.addEventListener('click', () => toggleSide('left'));
  quickLeft?.addEventListener('click', () => toggleSide('left'));
  btnRight?.addEventListener('click', () => toggleSide('right'));
  quickRight?.addEventListener('click', () => toggleSide('right'));

  syncPanels();
}

function initViewportSettings() {
  const btnSettings = document.getElementById('btn-settings');
  const menu = document.getElementById('settings-menu');
  const viewport = document.getElementById('canvas-root');
  const maxWidthInput = document.getElementById('max-width-input');
  const btnResetWidth = document.getElementById('btn-reset-width');
  const presetButtons = document.querySelectorAll('.btn-preset');

  // Cada preset indica en su tooltip qué media query edita
  presetButtons.forEach((btn) => {
    const presetWidth = btn.dataset.width === 'full' ? 0 : Number(btn.dataset.width);
    btn.title = describeBreakpoint(resolveBreakpointIdForWidth(presetWidth));
  });

  const applyMaxWidth = (pxValue, activePreset = null, { rewriteInput = true, silent = false } = {}) => {
    const numeric = Number(pxValue);
    let appliedWidth = 0;

    if (!numeric || numeric <= 0) {
      viewport.style.maxWidth = 'none';
      if (maxWidthInput && rewriteInput) maxWidthInput.value = '0';
    } else {
      appliedWidth = Math.max(320, numeric);
      viewport.style.maxWidth = `${appliedWidth}px`;
      if (maxWidthInput && rewriteInput) maxWidthInput.value = String(appliedWidth);
    }

    presetButtons.forEach((btn) => {
      const isMatch = activePreset && btn.dataset.width === activePreset;
      btn.classList.toggle('is-active', Boolean(isMatch));
    });

    // Ancho del viewport -> breakpoint (media query) sobre el que se edita
    const previousBreakpointId = state.activeBreakpointId;
    state.viewportWidth = appliedWidth;
    state.activeBreakpointId = resolveBreakpointIdForWidth(appliedWidth);
    updateBreakpointIndicator();

    if (!silent && state.activeBreakpointId !== previousBreakpointId) {
      refreshAll();
    }
  };

  btnSettings?.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = !menu.hasAttribute('hidden');
    if (isOpen) {
      menu.setAttribute('hidden', '');
      btnSettings.setAttribute('aria-expanded', 'false');
    } else {
      menu.removeAttribute('hidden');
      btnSettings.setAttribute('aria-expanded', 'true');
    }
  });

  document.addEventListener('click', (e) => {
    if (menu && !menu.hasAttribute('hidden') && !menu.contains(e.target) && e.target !== btnSettings) {
      menu.setAttribute('hidden', '');
      btnSettings.setAttribute('aria-expanded', 'false');
    }
  });

  presetButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const preset = btn.dataset.width;
      if (preset === 'full') applyMaxWidth(0, 'full');
      else applyMaxWidth(Number(preset), preset);
    });
  });

  maxWidthInput?.addEventListener('input', (e) => applyMaxWidth(e.target.value, null, { rewriteInput: false }));
  maxWidthInput?.addEventListener('change', (e) => applyMaxWidth(e.target.value, null));
  btnResetWidth?.addEventListener('click', () => applyMaxWidth(0, 'full'));

  applyMaxWidth(0, 'full', { silent: true });
}

function updateBreakpointIndicator() {
  const toolbar = document.querySelector('.canvas-toolbar');
  if (!toolbar) return;

  let badge = document.getElementById('breakpoint-indicator');
  if (!badge) {
    badge = document.createElement('span');
    badge.id = 'breakpoint-indicator';
    badge.className = 'bp-indicator';
    toolbar.insertBefore(badge, toolbar.querySelector('.canvas-panel-toggles'));
  }

  const bpId = state.activeBreakpointId || BASE_BREAKPOINT_ID;
  const widthPart = state.viewportWidth ? ` · view ${state.viewportWidth}px` : '';
  badge.textContent = `${describeBreakpoint(bpId)}${widthPart}`;
  badge.classList.toggle('is-responsive', bpId !== BASE_BREAKPOINT_ID);
}

/* =================== árbol y lienzo =================== */

/** La selección decide la región: al pulsar en el footer se edita el footer. */
function handleNodeSelect(nodeId) {
  selectNodeAnywhere(nodeId);
  refreshAll();
}

/** Cambios hechos desde el árbol (añadir, mover, duplicar, borrar, cambiar de página). */
function handleTreeChange() {
  commitChange();
  refreshAll();
}

/** Arrastrar y soltar: reubica el elemento y avisa si no es posible. */
function handleMoveNode(dragNodeId, targetNodeId, position) {
  const result = moveNodeToTarget(dragNodeId, targetNodeId, position);
  if (result.error) {
    notify(result.error, 'warning');
    return result;
  }
  commitChange();
  refreshAll();
  return result;
}

/* =================== acciones del inspector =================== */

function selectedNode() {
  return findNodeById(getActiveTree(state), state.selectedNodeId);
}

/** Clase editable del nodo; si hubo que crearla, refresca árbol e inspector. */
function editableClassFor(node) {
  const before = (node.classes || []).length;
  const cls = ensureNodeEditableClass(node.id);
  return { cls, created: before === 0 };
}

function currentBreakpoint() {
  return state.activeBreakpointId || BASE_BREAKPOINT_ID;
}

function applyBlockPosition(node, cls, position) {
  const bp = currentBreakpoint();
  const stateKey = node.activeState || 'base';
  const display = {
    ...getResolvedClassStyles(state.classes, cls, 'base', bp),
    ...(stateKey !== 'base' ? getResolvedClassStyles(state.classes, cls, stateKey, bp) : {})
  };

  const sides = parseBox(display.margin || '').map((side) => side || '0');
  if (position === 'center') { sides[1] = 'auto'; sides[3] = 'auto'; }
  else if (position === 'left') { sides[1] = 'auto'; sides[3] = '0'; }
  else if (position === 'right') { sides[1] = '0'; sides[3] = 'auto'; }
  else { sides[1] = '0'; sides[3] = '0'; }

  const patch = { margin: formatBox(sides) };
  // Imágenes y botones son en línea: necesitan display:block para centrarse con margin:auto
  if (position && ['img', 'button'].includes(node.tag) && display.display !== 'block') patch.display = 'block';
  applyClassStylePatch(state.classes, cls, stateKey, patch, bp);
}

function handleAction(action, payload) {
  const node = selectedNode();
  if (!node) return;
  const bp = currentBreakpoint();
  let coalesceKey = null;

  switch (action) {
    case 'text':
      setNodeText(node.id, payload);
      renderTree(state);
      renderCanvas(state);
      coalesceKey = `text:${node.id}`;
      break;

    case 'identity':
      updateNodeIdentity(node.id, payload || {});
      renderTree(state);
      renderCanvas(state);
      renderBehaviorPanel(state); // las descripciones muestran el #id
      if (payload?.id !== undefined) syncInspectorWithSelection(state); // muestra el id saneado
      updateBreadcrumb();
      coalesceKey = `identity:${node.id}`;
      break;

    case 'specialProp':
      updateNodeSpecialProps(node.id, payload || {});
      renderCanvas(state);
      coalesceKey = `special:${node.id}:${Object.keys(payload || {}).join(',')}`;
      break;

    case 'setActiveState':
      // Solo cambia qué variante se edita: no es un cambio del proyecto
      setNodeEditState(node.id, payload);
      syncInspectorWithSelection(state);
      updateBreadcrumb();
      break;

    case 'setPreviewState':
      setNodePreviewState(node.id, payload);
      renderCanvas(state);
      break;

    case 'assignClass':
      assignClassToNode(node.id, payload);
      commitChange();
      refreshAll();
      return;

    case 'createAndAssignClass': {
      // Duplica la definición completa de la clase activa (base, estados y responsive)
      const source = node.activeClass && state.classes[node.activeClass]
        ? normalizeClassEntry(state.classes[node.activeClass])
        : {};
      const created = createClassRule(payload, JSON.parse(JSON.stringify(source)));
      if (created) assignClassToNode(node.id, created);
      commitChange();
      refreshAll();
      return;
    }

    case 'removeClass':
      removeClassFromNode(node.id, payload);
      commitChange();
      refreshAll();
      return;

    case 'setActiveClass':
      setNodeActiveClass(node.id, payload);
      renderCanvas(state);
      syncInspectorWithSelection(state);
      renderBehaviorPanel(state);
      updateBreadcrumb();
      break;

    case 'setStyles': {
      const { cls, created } = editableClassFor(node);
      applyClassStylePatch(state.classes, cls, node.activeState || 'base', payload?.patch || {}, bp);
      renderCanvas(state);
      if (created) {
        renderTree(state);
        syncInspectorWithSelection(state);
      } else if (payload?.resync) {
        syncInspectorWithSelection(state);
      } else if (payload?.commit) {
        refreshInspectorMarkers();
      }
      // Mientras se arrastra un deslizador no se crean pasos de historial
      if (payload?.commit === false) {
        markDirty('body');
        scheduleAutosave();
        return;
      }
      coalesceKey = `styles:${node.id}:${Object.keys(payload?.patch || {}).join(',')}`;
      break;
    }

    case 'replaceStyles': {
      const { cls } = editableClassFor(node);
      replaceClassStateStyles(state.classes, cls, node.activeState || 'base', payload || {}, bp);
      renderTree(state);
      renderCanvas(state);
      syncInspectorWithSelection(state);
      break;
    }

    case 'resetVariant': {
      const { cls } = editableClassFor(node);
      replaceClassStateStyles(state.classes, cls, node.activeState || 'base', {}, bp);
      renderCanvas(state);
      syncInspectorWithSelection(state);
      break;
    }

    case 'setColumns': {
      const { cls } = editableClassFor(node);
      applyColumnsLayout(state.classes, cls, payload?.count, bp);
      renderTree(state);
      renderCanvas(state);
      syncInspectorWithSelection(state);
      break;
    }

    case 'setLayoutMode': {
      const { cls } = editableClassFor(node);
      applyLayoutMode(state.classes, cls, payload?.mode, bp);
      renderTree(state);
      renderCanvas(state);
      syncInspectorWithSelection(state);
      break;
    }

    case 'setBlockPosition': {
      const { cls } = editableClassFor(node);
      applyBlockPosition(node, cls, payload?.position || '');
      renderTree(state);
      renderCanvas(state);
      syncInspectorWithSelection(state);
      break;
    }

    default:
      console.warn(`[inspector] Unknown action: ${action}`);
      return;
  }

  commitChange(coalesceKey);
}

/* =================== comportamientos =================== */

function handleBehaviorAction(action, payload) {
  let result = {};
  if (action === 'addBehavior') {
    result = addBehavior(payload);
    if (!result.error) {
      commitChange();
      refreshAll();
    }
  } else if (action === 'updateBehavior' && payload?.id) {
    result = updateBehavior(payload.id, payload.patch || {});
    commitChange();
    refreshAll();
  } else if (action === 'removeBehavior') {
    removeBehavior(payload);
    commitChange();
    refreshAll();
  } else if (action === 'selectNodeByUid') {
    const node = findNodeByUid(getActiveTree(state), payload);
    if (node) handleNodeSelect(node.id);
  } else {
    return { error: `Unknown action: ${action}` };
  }
  return result;
}

function initPreviewToggle() {
  const group = document.querySelector('.canvas-panel-toggles');
  if (!group || document.getElementById('btn-preview-toggle')) return;

  const btn = document.createElement('button');
  btn.id = 'btn-preview-toggle';
  btn.type = 'button';
  btn.className = 'btn-mini btn-preview-toggle';
  group.prepend(btn);

  const sync = () => {
    const on = isCanvasPreviewMode();
    btn.textContent = on ? 'Back to editing' : 'Test interactions';
    btn.classList.toggle('is-on', on);
    btn.setAttribute('aria-pressed', String(on));
    btn.title = on
      ? 'Leave test mode (Esc)'
      : 'Runs the behaviors on the canvas; clicks stop selecting';
    document.querySelector('.canvas-area')?.classList.toggle('is-previewing', on);
  };

  const setMode = (on) => {
    setCanvasPreviewMode(state, on);
    sync();
  };

  btn.addEventListener('click', () => setMode(!isCanvasPreviewMode()));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isCanvasPreviewMode() && !document.querySelector('dialog[open]')) setMode(false);
  });

  sync();
}

/* =================== refresco =================== */

function refreshAll() {
  renderTree(state);
  renderCanvas(state); // antes que el panel de comportamientos: este consulta el DOM del lienzo
  syncInspectorWithSelection(state);
  renderBehaviorPanel(state);
  updateBreadcrumb();
}

function updateBreadcrumb() {
  const activePage = getActivePage(state);
  const region = getActiveRegion(state);
  const regionLabel = region === 'footer' ? 'Footer' : activePage.name;
  const selected = findNodeById(getActiveTree(state), state.selectedNodeId);
  const breadcrumb = document.getElementById('selected-breadcrumb');
  if (!breadcrumb) return;

  if (!selected) {
    breadcrumb.textContent = `${regionLabel} · nothing selected`;
    return;
  }

  const parts = [regionLabel, `<${selected.tag}> #${selected.id}`];
  if (selected.activeClass) parts.push(`.${selected.activeClass}`);
  if (selected.activeState && selected.activeState !== 'base') parts.push(describeStateKey(selected.activeState));
  if (state.activeBreakpointId && state.activeBreakpointId !== BASE_BREAKPOINT_ID) parts.push(`@${state.activeBreakpointId}`);
  breadcrumb.textContent = parts.join(' · ');
}

/* =================== herramienta =================== */

export const appearanceTool = {
  id: 'appearance',
  label: 'Appearance',
  title: 'Appearance',
  description: 'Build the body of the selected page and the footer shared by every page. Sections from the provider can be reordered here, but not edited.',
  documentKind: 'body',
  saveLabel: 'Save',

  mount(container) {
    container.innerHTML = APPEARANCE_TEMPLATE;

    ensureStructuralIds(state);
    initHistory(state);

    initPanelToggles();
    initViewportSettings();

    initTreePanel(state, {
      onSelect: handleNodeSelect,
      onTreeChange: handleTreeChange,
      onMoveNode: handleMoveNode
    });

    initCanvas(state, handleNodeSelect, handleMoveNode);
    initStyleInspector(state, handleAction);
    initBehaviorPanel(state, handleBehaviorAction);
    initPreviewToggle();

    initialized = true;
    refreshAll();
  },

  /**
   * Al volver desde Pages puede haber páginas nuevas, renombradas o borradas.
   * El historial se reinicia aquí: deshacer no debe revertir lo que hizo otra
   * herramienta, solo lo editado en esta sesión del editor.
   */
  activate() {
    if (!initialized) return;
    ensureStructuralIds(state);
    // Las secciones externas que van en "todas las páginas" tienen que estar
    // también en las que se hayan creado mientras no mirábamos
    const placement = syncCustomPlacements();
    if (placement.added || placement.removed) markDirty('body');
    initHistory(state);
    refreshAll();
  },

  /** El guardado pasa por el panel de revisión (resumen, avisos y vista previa). */
  save() {
    openSaveDialog(state, { onChange: () => refreshAll() });
  },

  undo() {
    undoLastChange();
  }
};
