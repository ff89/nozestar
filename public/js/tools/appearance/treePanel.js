import {
  addNode,
  deleteNode,
  moveNode,
  duplicateNode,
  toggleNodeExpand,
  selectPage,
  getActivePage,
  getEditableRegions,
  getActiveRegion,
  getInsertionPreview,
  findParentNode
} from '../../core/store.js';
import { ELEMENT_GROUPS, getElementDef, canContain, isCustomTag } from '../../core/nodeFactory.js';
import { setDraggedNodeId, getDraggedNodeId, clearDraggedNodeId, dropPositionFor } from './dragState.js';

let callbacks = {
  onTreeChange: () => {},
  onSelect: () => {},
  onMoveNode: () => {}
};

let hintEl = null;
let hintTimer = null;

const DROP_CLASSES = ['is-drop-inside', 'is-drop-before', 'is-drop-after'];

export function initTreePanel(state, { onSelect, onTreeChange, onMoveNode }) {
  callbacks.onSelect = onSelect;
  callbacks.onTreeChange = onTreeChange;
  callbacks.onMoveNode = onMoveNode || (() => {});

  buildToolbar();
  renderTree(state);
}

/* ---------- barra "Add elements" ---------- */

function buildToolbar() {
  const container = document.getElementById('add-node-groups');
  hintEl = document.getElementById('add-node-hint');
  if (!container || container.childElementCount > 0) return;

  ELEMENT_GROUPS.forEach((grp) => {
    const groupEl = document.createElement('div');
    groupEl.className = 'tag-group';

    const label = document.createElement('span');
    label.className = 'tag-group-label';
    label.textContent = grp.label;
    groupEl.appendChild(label);

    const buttons = document.createElement('div');
    buttons.className = 'tag-buttons';
    grp.tags.forEach((tag) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-tag';
      btn.dataset.tag = tag;
      btn.textContent = tag;
      btn.addEventListener('click', () => handleAdd(tag));
      buttons.appendChild(btn);
    });
    groupEl.appendChild(buttons);
    container.appendChild(groupEl);
  });
}

function showHint(message, tone = 'info') {
  if (!hintEl) return;
  hintEl.textContent = message;
  hintEl.dataset.tone = tone;
  clearTimeout(hintTimer);
  if (tone !== 'idle') {
    hintTimer = setTimeout(() => updateIdleHint(), 4500);
  }
}

let idleHintText = '';
function updateIdleHint() {
  if (!hintEl) return;
  hintEl.textContent = idleHintText;
  hintEl.dataset.tone = 'idle';
}

const ROOT_LABELS = { body: 'the page body', footer: 'the shared footer' };

function describePlacement(placement) {
  const parentLabel = ROOT_LABELS[placement.parent.tag] || `<${placement.parent.tag}> #${placement.parent.id}`;
  return placement.position === 'inside'
    ? `It will be added inside ${parentLabel}.`
    : `It will be added in ${parentLabel}, after #${placement.reference.id}.`;
}

function handleAdd(tag) {
  const result = addNode(tag);
  if (result.error) {
    showHint(result.error, 'warning');
    return;
  }
  callbacks.onTreeChange();
  // Desplaza el lienzo hasta el elemento recién añadido (queda seleccionado)
  document.querySelector('#canvas-root .is-selected')?.scrollIntoView({ block: 'nearest' });
  showHint(`<${tag}> added.`, 'success');
}

/** Explica dónde iría cada elemento con la selección actual. */
function refreshToolbarState(state) {
  const selectedTag = (() => {
    if (!state.selectedNodeId) return null;
    const find = (n) => (n.id === state.selectedNodeId ? n : (n.children || []).map(find).find(Boolean));
    return getEditableRegions(state).map((region) => find(region.root)).find(Boolean)?.tag || null;
  })();

  document.querySelectorAll('#add-node-groups .btn-tag').forEach((btn) => {
    const tag = btn.dataset.tag;
    const placement = getInsertionPreview(tag);
    const ok = !placement.error;
    btn.classList.toggle('is-unavailable', !ok);
    btn.setAttribute('aria-disabled', String(!ok));
    btn.title = `${getElementDef(tag).label} <${tag}>\n${ok ? describePlacement(placement) : placement.error}`;
  });

  const regionLabel = getActiveRegion(state) === 'footer' ? 'the footer' : 'the page body';
  idleHintText = selectedTag
    ? `Adding relative to <${selectedTag}>. Drag items in the tree to move them.`
    : `With nothing selected, elements go at the end of ${regionLabel}.`;
  if (!hintEl?.dataset.tone || hintEl.dataset.tone === 'idle') updateIdleHint();
}

/* ---------- páginas ---------- */

function renderPagesBar(state) {
  const pagesBar = document.getElementById('pages-bar');
  if (!pagesBar) return;

  pagesBar.innerHTML = '';
  const activePage = getActivePage(state);

  const label = document.createElement('span');
  label.className = 'pages-bar-label';
  label.textContent = 'Page';
  label.title = 'Pages are created, renamed and removed in the Pages tool';
  pagesBar.appendChild(label);

  state.pages.forEach((page) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `page-tab-btn ${page.id === activePage.id ? 'is-active' : ''}`;
    btn.textContent = page.name;
    btn.title = page.id === activePage.id
      ? `Current page · ${page.slug}.html`
      : `Switch to ${page.name}`;
    btn.addEventListener('click', () => {
      if (page.id !== activePage.id) {
        selectPage(page.id);
        callbacks.onTreeChange();
      }
    });
    pagesBar.appendChild(btn);
  });
}

/* ---------- árbol ---------- */

export function renderTree(state) {
  renderPagesBar(state);
  refreshToolbarState(state);

  const container = document.getElementById('dom-tree-container');
  if (!container) return;
  container.innerHTML = '';

  const hint = document.createElement('p');
  hint.className = 'tree-drag-hint';
  hint.textContent = 'Drag an element onto another one to move it: the middle drops it inside, the edges before or after. It also works between body and footer.';
  container.appendChild(hint);

  // Dos regiones, una debajo de la otra: el cuerpo de la página y el footer
  const activeRegion = getActiveRegion(state);
  getEditableRegions(state).forEach((region) => {
    const section = document.createElement('section');
    section.className = `tree-region${region.id === activeRegion ? ' is-active' : ''}`;

    const head = document.createElement('button');
    head.type = 'button';
    head.className = 'tree-region-head';
    head.title = `Select the <${region.root.tag}> of this region`;
    head.innerHTML = `<span class="tree-region-name">${escapeHtml(region.label)}</span><span class="tree-region-note">${escapeHtml(region.note)}</span>`;
    head.addEventListener('click', () => callbacks.onSelect(region.root.id));
    section.appendChild(head);

    // Nº de comportamientos que dispara cada nodo (solo vínculos directos por uid)
    const behaviorCounts = new Map();
    region.behaviors.forEach((bhv) => {
      if (bhv.source?.kind === 'node') {
        behaviorCounts.set(bhv.source.uid, (behaviorCounts.get(bhv.source.uid) || 0) + 1);
      }
    });

    section.appendChild(createTreeNodeElement(region.root, state.selectedNodeId, 0, region.root, behaviorCounts));
    container.appendChild(section);
  });
}

function actionButton(text, title, onClick, { disabled = false, danger = false } = {}) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `tree-action-btn${danger ? ' is-danger' : ''}`;
  btn.textContent = text;
  btn.title = title;
  btn.setAttribute('aria-label', title);
  btn.disabled = disabled;
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return btn;
}

/* ---------- arrastrar y soltar ---------- */

function clearTreeDropMarks() {
  document
    .querySelectorAll('#dom-tree-container .is-drop-inside, #dom-tree-container .is-drop-before, #dom-tree-container .is-drop-after')
    .forEach((el) => el.classList.remove(...DROP_CLASSES));
}

/** Un elemento no puede soltarse dentro de su propio subárbol. */
function isInsideDraggedSubtree(row) {
  const draggingRow = document.querySelector('#dom-tree-container .tree-node-row.is-dragging');
  const wrapper = draggingRow?.parentElement;
  return Boolean(wrapper && wrapper.contains(row));
}

function treeDropPosition(row, node, isRoot, event) {
  if (isRoot) return 'inside';
  return dropPositionFor(row.getBoundingClientRect(), event.clientY, {
    allowInside: canContain(node.tag),
    edge: 0.28
  });
}

function wireRowDragAndDrop(row, node, isRoot, { draggable = true } = {}) {
  if (!isRoot && draggable) {
    row.draggable = true;
    row.addEventListener('dragstart', (event) => {
      event.stopPropagation();
      setDraggedNodeId(node.id);
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', node.id);
      }
      row.classList.add('is-dragging');
    });
    row.addEventListener('dragend', () => {
      row.classList.remove('is-dragging');
      clearTreeDropMarks();
      clearDraggedNodeId();
    });
  }

  row.addEventListener('dragover', (event) => {
    const dragId = getDraggedNodeId();
    if (!dragId || dragId === node.id || isInsideDraggedSubtree(row)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    clearTreeDropMarks();
    row.classList.add(`is-drop-${treeDropPosition(row, node, isRoot, event)}`);
  });

  row.addEventListener('dragleave', () => row.classList.remove(...DROP_CLASSES));

  row.addEventListener('drop', (event) => {
    const dragId = getDraggedNodeId() || event.dataTransfer?.getData('text/plain');
    const position = treeDropPosition(row, node, isRoot, event);
    const blocked = isInsideDraggedSubtree(row);
    clearTreeDropMarks();
    if (!dragId || dragId === node.id || blocked) return;
    event.preventDefault();
    event.stopPropagation();
    clearDraggedNodeId();
    callbacks.onMoveNode(dragId, node.id, position);
  });
}

function createTreeNodeElement(node, selectedNodeId, depth, rootNode, behaviorCounts) {
  const wrapper = document.createElement('div');
  wrapper.className = 'tree-node-wrapper';

  const row = document.createElement('div');
  row.className = `tree-node-row ${node.id === selectedNodeId ? 'is-selected' : ''}`;
  row.style.paddingLeft = `${depth * 14 + 8}px`;

  const hasChildren = node.children && node.children.length > 0;
  const toggleBtn = document.createElement('span');
  toggleBtn.className = `tree-toggle ${hasChildren ? 'has-children' : 'is-empty'}`;
  toggleBtn.textContent = hasChildren ? (node.isExpanded ? '▼' : '▶') : '•';

  if (hasChildren) {
    toggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleNodeExpand(node.id);
      callbacks.onTreeChange();
    });
  }

  const label = document.createElement('span');
  label.className = 'tree-label';

  const displayName = node.name ? ` [${node.name}]` : '';
  const classSummary = Array.isArray(node.classes) && node.classes.length > 0
    ? ` .${node.classes.join('.')}`
    : '';
  const previewText = node.text
    ? ` "${node.text.slice(0, 12)}${node.text.length > 12 ? '…' : ''}"`
    : '';

  if (isCustomTag(node.tag)) {
    label.innerHTML = `<span class="tag-badge">custom</span><span class="node-name-label">${escapeHtml(` ${node.name || node.customId}`)}</span><span class="node-preview"> · external HTML</span>`;
  } else {
    label.innerHTML = `<span class="tag-badge">&lt;${escapeHtml(node.tag)}&gt;</span><span class="node-name-label">${escapeHtml(displayName)}</span><span class="node-class-hint">${escapeHtml(classSummary)}</span><span class="node-preview">${escapeHtml(previewText)}</span>`;
  }

  row.appendChild(toggleBtn);
  row.appendChild(label);

  const bhvCount = behaviorCounts.get(node.uid) || 0;
  if (bhvCount > 0) {
    const bhvBadge = document.createElement('span');
    bhvBadge.className = 'node-bhv-badge';
    bhvBadge.textContent = `JS ${bhvCount}`;
    bhvBadge.title = `Triggers ${bhvCount} behavior${bhvCount === 1 ? '' : 's'}`;
    row.appendChild(bhvBadge);
  }

  const isRoot = node === rootNode;
  const isCustom = isCustomTag(node.tag);
  if (isCustom) row.classList.add('is-custom');

  if (!isRoot) {
    const parent = findParentNode(rootNode, node.id);
    const index = parent ? parent.children.indexOf(node) : -1;
    const actions = document.createElement('span');
    actions.className = 'tree-actions';

    actions.append(
      actionButton('↑', 'Move up', () => { moveNode(node.id, -1); callbacks.onTreeChange(); }, { disabled: index <= 0 }),
      actionButton('↓', 'Move down', () => { moveNode(node.id, 1); callbacks.onTreeChange(); }, { disabled: !parent || index >= parent.children.length - 1 })
    );

    // Las secciones externas solo se mueven: ni se duplican ni se borran aquí
    if (!isCustom) {
      actions.append(
        actionButton('⧉', 'Duplicate', () => { duplicateNode(node.id); callbacks.onTreeChange(); }),
        actionButton('×', 'Delete', () => {
          const count = countDescendants(node);
          if (count > 0 && !window.confirm(`Delete <${node.tag}> #${node.id} and its ${count} inner element(s)?`)) return;
          deleteNode(node.id);
          callbacks.onTreeChange();
        }, { danger: true })
      );
    }
    row.appendChild(actions);
  }

  row.addEventListener('click', () => {
    callbacks.onSelect(node.id);
  });

  wireRowDragAndDrop(row, node, isRoot, { draggable: !isCustom });

  wrapper.appendChild(row);

  if (hasChildren && node.isExpanded) {
    const childrenContainer = document.createElement('div');
    childrenContainer.className = 'tree-children';
    node.children.forEach((child) => {
      childrenContainer.appendChild(createTreeNodeElement(child, selectedNodeId, depth + 1, rootNode, behaviorCounts));
    });
    wrapper.appendChild(childrenContainer);
  }

  return wrapper;
}

function countDescendants(node) {
  return (node.children || []).reduce((sum, child) => sum + 1 + countDescendants(child), 0);
}

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
