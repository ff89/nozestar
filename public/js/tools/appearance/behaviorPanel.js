import {
  getActivePage,
  getActiveTree,
  getActiveRegion,
  getActiveBehaviors,
  findNodeById,
  findNodeByUid,
  collectTreeNodes
} from '../../core/store.js';
import {
  BEHAVIOR_EVENTS,
  BEHAVIOR_ACTIONS,
  getActionDef,
  describeBehavior,
  isValidSelector
} from '../../core/behaviors.js';
import { editorRefToSelector } from './canvas.js';

let currentState = null;
let onActionCallback = () => ({});
let groupEl = null;
let bodyEl = null;

// Borrador del formulario: sobrevive a los re-render mientras no cambie el nodo
let draft = null;
let draftNodeUid = null;
let lastError = '';

function freshDraft() {
  return {
    sourceMode: 'self', // 'self' | 'class:<nombre>' | 'custom'
    sourceCustom: '',
    event: 'click',
    action: 'toggle-class',
    targetMode: 'self', // 'self' | 'node' | 'selector'
    targetUid: '',
    targetSelector: '',
    params: {},
    preventDefault: false
  };
}

/* ---------- utilidades DOM ---------- */

function h(tag, attrs = {}, children = []) {
  const el = document.createElement(tag);
  Object.entries(attrs).forEach(([key, value]) => {
    if (value === undefined || value === null || value === false) return;
    if (key === 'className') el.className = value;
    else if (key === 'text') el.textContent = value;
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value);
    else if (key in el && typeof value !== 'string') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  });
  (Array.isArray(children) ? children : [children]).forEach((child) => {
    if (child === null || child === undefined || child === false) return;
    el.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  });
  return el;
}

function selectEl(options, value, onChange, attrs = {}) {
  const sel = h('select', { className: 'inspector-select', ...attrs });
  options.forEach(({ value: v, label }) => {
    sel.appendChild(h('option', { value: v, text: label }));
  });
  sel.value = value;
  sel.addEventListener('change', (e) => onChange(e.target.value));
  return sel;
}

function row(labelText, control) {
  return h('div', { className: 'control-row' }, [h('label', { text: labelText }), control]);
}

/* ---------- referencias ---------- */

function nodeLabel(node) {
  if (!node) return '(deleted element)';
  return node.name && node.name !== node.id ? `#${node.id} "${node.name}"` : `#${node.id}`;
}

function describeRef(ref) {
  if (!ref || ref.kind === 'self') return 'the element itself';
  if (ref.kind === 'node') return nodeLabel(findNodeByUid(getActiveTree(currentState), ref.uid));
  return ref.value;
}

function canvasElementForNode(node) {
  if (!node?.uid) return null;
  return document.querySelector(`#canvas-root ${editorRefToSelector({ kind: 'node', uid: node.uid })}`);
}

/** ¿La referencia apunta a este nodo? 'direct' (por uid), 'selector' o false. */
function refMatchesNode(ref, node, nodeEl) {
  if (!ref || !node) return false;
  if (ref.kind === 'node') return ref.uid === node.uid ? 'direct' : false;
  if (ref.kind === 'selector' && nodeEl) {
    try {
      return nodeEl.matches(ref.value) ? 'selector' : false;
    } catch {
      return false;
    }
  }
  return false;
}

function countMatches(ref) {
  const selector = editorRefToSelector(ref);
  if (!selector) return 0;
  try {
    const root = document.getElementById('canvas-root');
    return root ? root.querySelectorAll(selector).length : 0;
  } catch {
    return 0;
  }
}

/* ---------- API ---------- */

export function initBehaviorPanel(state, onAction) {
  currentState = state;
  onActionCallback = onAction;

  const container = document.getElementById('inspector-container');
  if (!container || document.getElementById('inspector-behaviors-group')) return;

  groupEl = h('details', {
    id: 'inspector-behaviors-group',
    className: 'inspector-group behavior-group',
    // El inspector de estilos no debe habilitar/deshabilitar estos controles
    'data-inspector-independent': true
  });
  groupEl.open = true;
  groupEl.appendChild(h('summary', { text: 'Behaviors (JS)' }));
  bodyEl = h('div', { className: 'behavior-panel-body' });
  groupEl.appendChild(bodyEl);

  // Al final del inspector: los estilos, que se usan más, quedan arriba
  container.appendChild(groupEl);

  renderBehaviorPanel(state);
}

export function renderBehaviorPanel(state) {
  currentState = state;
  if (!bodyEl) return;
  bodyEl.innerHTML = '';

  const root = getActiveTree(state);
  const node = findNodeById(root, state.selectedNodeId);

  if (node?.uid !== draftNodeUid) {
    draft = freshDraft();
    draftNodeUid = node?.uid || null;
    lastError = '';
  }

  if (!node) {
    bodyEl.appendChild(h('p', { className: 'special-hint', text: 'Select an element to attach behaviors to it.' }));
  } else {
    renderNodeSections(node);
    renderForm(node);
  }
  renderPageList(node);
}

/* ---------- secciones ---------- */

function behaviorItem(bhv, { via, showGoTo, allowEdit }) {
  const item = h('li', { className: `behavior-item${bhv.enabled === false ? ' is-disabled' : ''}` });
  const text = h('span', { className: 'behavior-text', text: describeBehavior(bhv, describeRef) });
  item.appendChild(text);

  const meta = h('div', { className: 'behavior-meta' });
  if (via) meta.appendChild(h('span', { className: 'behavior-tag', text: via }));

  const sourceCount = countMatches(bhv.source);
  const targetCount = bhv.target?.kind === 'self' ? sourceCount : countMatches(bhv.target);
  if (sourceCount === 0 || targetCount === 0) {
    meta.appendChild(h('span', {
      className: 'behavior-tag is-warning',
      text: sourceCount === 0 ? 'source matches nothing' : 'target matches nothing'
    }));
  }

  if (showGoTo && bhv.source?.kind === 'node') {
    meta.appendChild(h('button', {
      type: 'button',
      className: 'btn-mini',
      text: 'Go to source',
      onclick: () => onActionCallback('selectNodeByUid', bhv.source.uid)
    }));
  }

  if (allowEdit) {
    const toggle = h('input', { type: 'checkbox', title: 'Enable / disable' });
    toggle.checked = bhv.enabled !== false;
    toggle.addEventListener('change', (e) => {
      onActionCallback('updateBehavior', { id: bhv.id, patch: { enabled: e.target.checked } });
    });
    meta.appendChild(h('label', { className: 'behavior-toggle' }, [toggle, 'Enabled']));
    meta.appendChild(h('button', {
      type: 'button',
      className: 'class-chip-remove behavior-remove',
      title: 'Delete behavior',
      text: '×',
      onclick: () => onActionCallback('removeBehavior', bhv.id)
    }));
  }

  item.appendChild(meta);
  return item;
}

function renderNodeSections(node) {
  const behaviors = getActiveBehaviors(currentState);
  const nodeEl = canvasElementForNode(node);

  const asSource = [];
  const asTarget = [];
  behaviors.forEach((bhv) => {
    const srcMatch = refMatchesNode(bhv.source, node, nodeEl);
    if (srcMatch) asSource.push({ bhv, via: srcMatch === 'selector' ? `via ${bhv.source.value}` : '' });

    const tgtMatch = bhv.target?.kind === 'self' ? false : refMatchesNode(bhv.target, node, nodeEl);
    if (tgtMatch) asTarget.push({ bhv, via: tgtMatch === 'selector' ? `via ${bhv.target.value}` : '' });
  });

  bodyEl.appendChild(h('div', { className: 'behavior-section-title', text: `Triggers (${asSource.length})` }));
  if (asSource.length === 0) {
    bodyEl.appendChild(h('p', { className: 'special-hint', text: 'This element triggers no behavior.' }));
  } else {
    const list = h('ul', { className: 'behavior-list' });
    asSource.forEach(({ bhv, via }) => list.appendChild(behaviorItem(bhv, { via, allowEdit: true })));
    bodyEl.appendChild(list);
  }

  if (asTarget.length > 0) {
    bodyEl.appendChild(h('div', { className: 'behavior-section-title', text: `Affected by (${asTarget.length})` }));
    const list = h('ul', { className: 'behavior-list' });
    asTarget.forEach(({ bhv, via }) => list.appendChild(behaviorItem(bhv, { via, showGoTo: true })));
    bodyEl.appendChild(list);
  }
}

function renderPageList(selectedNode) {
  const region = getActiveRegion(currentState);
  const where = region === 'footer' ? 'the footer' : getActivePage(currentState).name;
  const behaviors = getActiveBehaviors(currentState);

  const details = h('details', { className: 'behavior-page-list' });
  details.open = !selectedNode && behaviors.length > 0;
  details.appendChild(h('summary', { text: `All in ${where} (${behaviors.length})` }));

  if (behaviors.length === 0) {
    details.appendChild(h('p', { className: 'special-hint', text: 'This region has no behaviors yet.' }));
  } else {
    const list = h('ul', { className: 'behavior-list' });
    behaviors.forEach((bhv) => list.appendChild(behaviorItem(bhv, { showGoTo: true, allowEdit: true })));
    details.appendChild(list);
  }
  bodyEl.appendChild(details);
}

/* ---------- formulario ---------- */

function renderForm(node) {
  const form = h('div', { className: 'special-panel-box behavior-form' });
  form.appendChild(h('div', { className: 'special-badge', text: 'New behavior' }));

  // Origen (quién dispara)
  const sourceOptions = [{ value: 'self', label: `This element (#${node.id})` }];
  (node.classes || []).forEach((cls) => {
    sourceOptions.push({ value: `class:${cls}`, label: `Every .${cls}` });
  });
  sourceOptions.push({ value: 'custom', label: 'Custom selector…' });
  if (!sourceOptions.some((o) => o.value === draft.sourceMode)) draft.sourceMode = 'self';

  form.appendChild(row('Triggered by', selectEl(sourceOptions, draft.sourceMode, (v) => {
    draft.sourceMode = v;
    rerenderForm();
  })));
  if (draft.sourceMode === 'custom') {
    form.appendChild(selectorInput(draft.sourceCustom, (v) => { draft.sourceCustom = v; }, 'e.g. .card button, #menu-toggle'));
  }

  // Evento
  form.appendChild(row('Event', selectEl(
    BEHAVIOR_EVENTS.map((ev) => ({ value: ev.id, label: ev.label })),
    draft.event,
    (v) => { draft.event = v; }
  )));

  // Acción
  form.appendChild(row('Action', selectEl(
    Object.entries(BEHAVIOR_ACTIONS).map(([id, def]) => ({ value: id, label: def.label })),
    draft.action,
    (v) => { draft.action = v; rerenderForm(); }
  )));

  // Objetivo
  form.appendChild(row('Applied to', selectEl([
    { value: 'self', label: 'The triggering element itself' },
    { value: 'node', label: 'Another element on the page' },
    { value: 'selector', label: 'CSS selector…' }
  ], draft.targetMode, (v) => { draft.targetMode = v; rerenderForm(); })));

  if (draft.targetMode === 'node') {
    const nodes = collectTreeNodes(getActiveTree(currentState)).filter(({ node: n }) => n.uid !== node.uid);
    const options = [{ value: '', label: 'Pick an element…' }].concat(nodes.map(({ node: n, depth }) => ({
      value: n.uid,
      label: `${'  '.repeat(depth)}<${n.tag}> ${nodeLabel(n)}`
    })));
    if (!options.some((o) => o.value === draft.targetUid)) draft.targetUid = '';
    form.appendChild(selectEl(options, draft.targetUid, (v) => { draft.targetUid = v; }));
  } else if (draft.targetMode === 'selector') {
    form.appendChild(selectorInput(draft.targetSelector, (v) => { draft.targetSelector = v; }, 'e.g. #menu, .panel'));
  }

  // Parámetros de la acción
  const def = getActionDef(draft.action);
  (def?.params || []).forEach((param) => form.appendChild(paramControl(param)));

  // Opciones
  const pdCheck = h('input', { type: 'checkbox' });
  pdCheck.checked = draft.preventDefault;
  pdCheck.addEventListener('change', (e) => { draft.preventDefault = e.target.checked; });
  form.appendChild(h('label', { className: 'behavior-check' }, [pdCheck, 'Prevent the default action (for example following a link)']));

  if (lastError) form.appendChild(h('p', { className: 'behavior-error', role: 'alert', text: lastError }));

  form.appendChild(h('div', { className: 'raw-css-actions' }, [
    h('button', {
      type: 'button',
      className: 'btn-mini btn-save-css',
      text: 'Add behavior',
      onclick: () => submitDraft(node)
    })
  ]));

  bodyEl.appendChild(form);
}

function selectorInput(value, onInput, placeholder) {
  const input = h('input', { type: 'text', placeholder, spellcheck: 'false' });
  input.value = value;
  const sync = () => input.classList.toggle('is-invalid', Boolean(input.value.trim()) && !isValidSelector(input.value));
  input.addEventListener('input', (e) => { onInput(e.target.value); sync(); });
  sync();
  return input;
}

function paramControl(param) {
  if (!(param.key in draft.params)) draft.params[param.key] = param.default;
  const value = draft.params[param.key];

  if (param.type === 'checkbox') {
    const check = h('input', { type: 'checkbox' });
    check.checked = Boolean(value);
    check.addEventListener('change', (e) => { draft.params[param.key] = e.target.checked; });
    return h('label', { className: 'behavior-check' }, [check, param.label]);
  }

  if (param.type === 'selector') {
    return row(param.label, selectorInput(value || '', (v) => { draft.params[param.key] = v; }, 'e.g. .tab'));
  }

  // type 'class': texto con sugerencias de las clases existentes
  const listId = 'behavior-class-suggestions';
  const datalist = h('datalist', { id: listId });
  Object.keys(currentState.classes || {}).forEach((cls) => datalist.appendChild(h('option', { value: cls })));
  const input = h('input', { type: 'text', list: listId, placeholder: 'is-open', spellcheck: 'false' });
  input.value = value || '';
  input.addEventListener('input', (e) => { draft.params[param.key] = e.target.value; });
  const hint = h('p', {
    className: 'special-hint',
    text: 'To style it: select the target element and, under "Classes and state → State", pick this class.'
  });
  return h('div', { className: 'control-row' }, [h('label', { text: param.label }), input, datalist, hint]);
}

function rerenderForm() {
  lastError = '';
  renderBehaviorPanel(currentState);
  // Mantiene el formulario a la vista tras el re-render
  bodyEl.querySelector('.behavior-form')?.scrollIntoView({ block: 'nearest' });
}

function draftToBehavior(node) {
  let source;
  if (draft.sourceMode === 'self') source = { kind: 'node', uid: node.uid };
  else if (draft.sourceMode.startsWith('class:')) source = { kind: 'selector', value: `.${draft.sourceMode.slice(6)}` };
  else source = { kind: 'selector', value: draft.sourceCustom };

  let target;
  if (draft.targetMode === 'node') target = draft.targetUid ? { kind: 'node', uid: draft.targetUid } : null;
  else if (draft.targetMode === 'selector') target = { kind: 'selector', value: draft.targetSelector };
  else target = { kind: 'self' };

  if (!target) return { error: 'Pick the target element.' };

  const def = getActionDef(draft.action);
  const params = {};
  (def?.params || []).forEach((p) => { params[p.key] = draft.params[p.key] ?? p.default; });

  return {
    behavior: {
      event: draft.event,
      action: draft.action,
      source,
      target,
      params,
      preventDefault: draft.preventDefault
    }
  };
}

function submitDraft(node) {
  const built = draftToBehavior(node);
  if (built.error) {
    lastError = built.error;
    renderBehaviorPanel(currentState);
    return;
  }

  // Se reinicia ANTES de notificar a app.js, porque su refreshAll() repinta
  // el panel durante la llamada. Se conservan origen/evento/acción para poder
  // encadenar comportamientos parecidos.
  const previousDraft = draft;
  draft = {
    ...freshDraft(),
    sourceMode: draft.sourceMode,
    sourceCustom: draft.sourceCustom,
    event: draft.event,
    action: draft.action
  };
  lastError = '';

  const result = onActionCallback('addBehavior', built.behavior) || {};
  if (result.error) {
    draft = previousDraft;
    lastError = result.error;
    renderBehaviorPanel(currentState);
  }
}
