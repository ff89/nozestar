import { RUNTIME_ACTIONS } from './behaviorRuntime.js';

/**
 * Registro de comportamientos del EDITOR (definición, validación y textos).
 * La ejecución vive en behaviorRuntime.js; aquí solo se describe qué existe.
 *
 * Forma de un comportamiento guardado en page.behaviors[]:
 * {
 *   id: 'bhv-k3f9a2',
 *   event: 'click',
 *   source: { kind: 'node', uid: 'n-...' } | { kind: 'selector', value: '.btn-menu' },
 *   target: { kind: 'self' } | { kind: 'node', uid } | { kind: 'selector', value },
 *   action: 'toggle-class',
 *   params: { className: 'is-open' },
 *   preventDefault: false,
 *   enabled: true
 * }
 * Las referencias a nodos usan el `uid` interno (inmutable), así que
 * renombrar el id HTML de un elemento no rompe sus comportamientos.
 */

export const BEHAVIOR_EVENTS = [
  { id: 'click', label: 'Click' },
  { id: 'dblclick', label: 'Double click' },
  { id: 'mouseenter', label: 'Pointer enters' },
  { id: 'mouseleave', label: 'Pointer leaves' },
  { id: 'focus', label: 'Gets focus' },
  { id: 'blur', label: 'Loses focus' }
];

const CLASS_PARAM = { key: 'className', label: 'Class', type: 'class', required: true, default: 'is-active' };
const INITIAL_HIDDEN_PARAM = { key: 'initialHidden', label: 'The target starts hidden', type: 'checkbox', default: false };

export const BEHAVIOR_ACTIONS = {
  'toggle-class': { label: 'Toggle class', params: [CLASS_PARAM] },
  'add-class': { label: 'Add class', params: [CLASS_PARAM] },
  'remove-class': { label: 'Remove class', params: [CLASS_PARAM] },
  'toggle-visibility': { label: 'Show / hide', params: [INITIAL_HIDDEN_PARAM] },
  show: { label: 'Show', params: [INITIAL_HIDDEN_PARAM] },
  hide: { label: 'Hide', params: [] },
  'exclusive-class': {
    label: 'Exclusive class (tabs)',
    params: [
      CLASS_PARAM,
      { key: 'groupSelector', label: 'Group it is removed from (selector)', type: 'selector', required: true, default: '' }
    ]
  },
  'scroll-into-view': { label: 'Scroll into view', params: [], selfAllowed: false }
};

// Cada acción del editor debe existir en el runtime
Object.keys(BEHAVIOR_ACTIONS).forEach((key) => {
  if (!RUNTIME_ACTIONS[key]) console.warn(`[behaviors] The "${key}" action does not exist in behaviorRuntime.js`);
});

export function getEventLabel(eventId) {
  return BEHAVIOR_EVENTS.find((ev) => ev.id === eventId)?.label || eventId;
}

export function getActionDef(actionId) {
  return BEHAVIOR_ACTIONS[actionId] || null;
}

export function isValidSelector(selector) {
  const value = String(selector || '').trim();
  if (!value) return false;
  if (typeof document === 'undefined') return true;
  try {
    document.createDocumentFragment().querySelector(value);
    return true;
  } catch {
    return false;
  }
}

function generateBehaviorId() {
  return `bhv-${Date.now().toString(36).slice(-4)}${Math.random().toString(36).slice(2, 6)}`;
}

function normalizeRef(ref, { allowSelf }) {
  if (!ref || typeof ref !== 'object') return allowSelf ? { kind: 'self' } : null;

  if (ref.kind === 'self') return allowSelf ? { kind: 'self' } : null;
  if (ref.kind === 'node') {
    const uid = String(ref.uid || '').trim();
    return uid ? { kind: 'node', uid } : null;
  }
  if (ref.kind === 'selector') {
    const value = String(ref.value || '').trim();
    return isValidSelector(value) ? { kind: 'selector', value } : null;
  }
  return null;
}

/**
 * Valida y limpia un borrador. Devuelve { behavior } o { error }.
 * `sanitizeClassName` lo aporta state.js para no duplicar reglas de nombres.
 */
export function normalizeBehavior(raw = {}, { sanitizeClassName = (v) => String(v || '').trim() } = {}) {
  const actionDef = getActionDef(raw.action);
  if (!actionDef) return { error: 'Choose an action.' };

  const event = BEHAVIOR_EVENTS.some((ev) => ev.id === raw.event) ? raw.event : null;
  if (!event) return { error: 'Choose an event.' };

  const source = normalizeRef(raw.source, { allowSelf: false });
  if (!source) return { error: 'The triggering element is not valid (check the selector).' };

  const target = normalizeRef(raw.target, { allowSelf: true });
  if (!target) return { error: 'The target is not valid (check the selector or pick an element).' };
  if (target.kind === 'self' && actionDef.selfAllowed === false) {
    return { error: `"${actionDef.label}" needs a target other than the element itself.` };
  }

  const params = {};
  for (const def of actionDef.params) {
    const rawValue = raw.params?.[def.key] ?? def.default;

    if (def.type === 'checkbox') {
      params[def.key] = Boolean(rawValue);
      continue;
    }

    let value = String(rawValue ?? '').trim();
    if (def.type === 'class') value = sanitizeClassName(value.replace(/^\./, ''));
    if (def.required && !value) return { error: `Fill in: ${def.label.toLowerCase()}.` };
    if (def.type === 'selector' && value && !isValidSelector(value)) {
      return { error: `The selector "${value}" is not valid.` };
    }
    params[def.key] = value;
  }

  return {
    behavior: {
      id: raw.id || generateBehaviorId(),
      event,
      source,
      target,
      action: raw.action,
      params,
      preventDefault: Boolean(raw.preventDefault),
      enabled: raw.enabled !== false
    }
  };
}

/** Clases que un comportamiento usa (para crearlas y, en la etapa 3, no purgarlas). */
export function getBehaviorClassNames(bhv) {
  const def = getActionDef(bhv?.action);
  if (!def) return [];
  return def.params
    .filter((p) => p.type === 'class' && bhv.params?.[p.key])
    .map((p) => bhv.params[p.key]);
}

export function behaviorReferencesUid(bhv, uidSet) {
  const refs = [bhv.source, bhv.target];
  return refs.some((ref) => ref?.kind === 'node' && uidSet.has(ref.uid));
}

/**
 * Convierte la lista guardada al formato del runtime.
 * `refToSelector(ref)` decide cómo se traduce un nodo:
 *   editor  -> [data-uid="..."]   ·   export (etapa 3) -> #id-publico
 * Se omiten los desactivados y los que no se pueden resolver.
 */
export function resolveBehaviorsForRuntime(behaviors = [], refToSelector) {
  const resolved = [];
  behaviors.forEach((bhv) => {
    if (bhv.enabled === false || !getActionDef(bhv.action)) return;

    const source = refToSelector(bhv.source);
    if (!source) return;

    let target = null;
    if (bhv.target && bhv.target.kind !== 'self') {
      target = refToSelector(bhv.target);
      if (!target) return;
    }

    resolved.push({
      id: bhv.id,
      event: bhv.event,
      source,
      action: bhv.action,
      target,
      params: { ...(bhv.params || {}) },
      preventDefault: Boolean(bhv.preventDefault)
    });
  });
  return resolved;
}

/** "Click on #btn → Toggle class .is-open on #menu" */
export function describeBehavior(bhv, describeRef) {
  const def = getActionDef(bhv.action);
  const actionLabel = def?.label || bhv.action;
  const extras = [];
  if (bhv.params?.className) extras.push(`.${bhv.params.className}`);
  if (bhv.params?.groupSelector) extras.push(`(group ${bhv.params.groupSelector})`);

  const tail = [];
  if (bhv.params?.initialHidden) tail.push('starts hidden');
  if (bhv.preventDefault) tail.push('no default action');

  const main = `${getEventLabel(bhv.event)} on ${describeRef(bhv.source)} → ${actionLabel}${extras.length ? ` ${extras.join(' ')}` : ''} on ${describeRef(bhv.target)}`;
  return tail.length ? `${main} · ${tail.join(', ')}` : main;
}
