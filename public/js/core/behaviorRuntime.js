/**
 * Runtime de comportamientos — SIN dependencias.
 *
 * Lo usa el lienzo en modo "Probar interacciones" y está pensado para poder
 * copiarse tal cual en la herramienta externa que consuma el JSON exportado.
 *
 * Recibe comportamientos YA RESUELTOS a selectores CSS:
 * {
 *   id: 'bhv-x1y2',
 *   event: 'click',                  // cualquier evento DOM
 *   source: '#btn-menu',             // quién dispara
 *   action: 'toggle-class',          // clave de RUNTIME_ACTIONS
 *   target: '#menu' | null,          // null = el propio elemento que dispara
 *   params: { className: 'is-open' },
 *   preventDefault: false,
 *   enabled: true
 * }
 * `source` y `target` también pueden venir como objetos del JSON exportado:
 * { type: 'node' | 'selector', selector: '#id' } o { type: 'self', selector: null }.
 * Así la herramienta externa puede pasar `page.behaviors` directamente.
 */
export const BEHAVIOR_RUNTIME_VERSION = 1;
export const HIDDEN_ATTR = 'data-bhv-hidden';
const STYLE_ID = 'bhv-runtime-style';

/** querySelectorAll que incluye al propio root si coincide (p. ej. el <body>). */
function queryAll(root, selector) {
  if (!root || !selector) return [];
  try {
    const found = Array.from(root.querySelectorAll(selector));
    if (typeof root.matches === 'function' && root.matches(selector)) found.unshift(root);
    return found;
  } catch {
    return []; // selector inválido: se ignora sin romper el resto
  }
}

/** Admite selector en texto o referencia exportada { type, selector }. */
function toSelector(ref) {
  if (!ref) return null;
  if (typeof ref === 'string') return ref;
  if (ref.type === 'self') return null;
  return ref.selector || null;
}

function setHidden(el, hidden) {
  if (hidden) el.setAttribute(HIDDEN_ATTR, '');
  else el.removeAttribute(HIDDEN_ATTR);
}

function isHidden(el) {
  return el.hasAttribute(HIDDEN_ATTR);
}

function ensureRuntimeStyle(doc) {
  if (!doc || doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  // !important para ganar a cualquier `display` definido en las clases del usuario
  style.textContent = `[${HIDDEN_ATTR}] { display: none !important; }`;
  (doc.head || doc.documentElement).appendChild(style);
}

const withClass = (params, fn) => {
  const cls = String(params.className || '').trim();
  if (cls) fn(cls);
};

export const RUNTIME_ACTIONS = {
  'toggle-class': ({ targets, params }) =>
    withClass(params, (cls) => targets.forEach((el) => el.classList.toggle(cls))),

  'add-class': ({ targets, params }) =>
    withClass(params, (cls) => targets.forEach((el) => el.classList.add(cls))),

  'remove-class': ({ targets, params }) =>
    withClass(params, (cls) => targets.forEach((el) => el.classList.remove(cls))),

  'toggle-visibility': ({ source, targets }) => {
    targets.forEach((el) => setHidden(el, !isHidden(el)));
    source.setAttribute('aria-expanded', String(targets.some((el) => !isHidden(el))));
  },

  show: ({ source, targets }) => {
    targets.forEach((el) => setHidden(el, false));
    source.setAttribute('aria-expanded', 'true');
  },

  hide: ({ source, targets }) => {
    targets.forEach((el) => setHidden(el, true));
    source.setAttribute('aria-expanded', 'false');
  },

  // Patrón pestañas / acordeón exclusivo: quita la clase a todo el grupo y se la pone al objetivo
  'exclusive-class': ({ root, targets, params }) =>
    withClass(params, (cls) => {
      queryAll(root, params.groupSelector).forEach((el) => el.classList.remove(cls));
      targets.forEach((el) => el.classList.add(cls));
    }),

  'scroll-into-view': ({ targets }) => {
    targets[0]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
};

/**
 * Vincula los comportamientos dentro de `root`.
 * Devuelve una función que los desvincula y deshace las ocultaciones.
 */
export function bindBehaviors(root, behaviors = [], { onError } = {}) {
  if (!root) return () => {};
  ensureRuntimeStyle(root.ownerDocument);

  const cleanups = [];

  behaviors.forEach((bhv) => {
    const run = RUNTIME_ACTIONS[bhv.action];
    if (!run || bhv.enabled === false) return;

    const eventName = bhv.event || 'click';
    const params = bhv.params || {};
    const sourceSelector = toSelector(bhv.source);
    const targetSelector = toSelector(bhv.target);
    if (!sourceSelector) return;

    // Estado inicial (solo en ejecución: en edición todo permanece visible)
    if (params.initialHidden && targetSelector) {
      queryAll(root, targetSelector).forEach((el) => setHidden(el, true));
    }

    queryAll(root, sourceSelector).forEach((sourceEl) => {
      const handler = (event) => {
        if (bhv.preventDefault) event.preventDefault();
        const targets = targetSelector ? queryAll(root, targetSelector) : [sourceEl];
        try {
          run({ root, source: sourceEl, targets, params, event });
        } catch (err) {
          if (onError) onError(err, bhv);
        }
      };
      sourceEl.addEventListener(eventName, handler);
      cleanups.push(() => sourceEl.removeEventListener(eventName, handler));
    });
  });

  return () => {
    cleanups.forEach((fn) => fn());
    queryAll(root, `[${HIDDEN_ATTR}]`).forEach((el) => el.removeAttribute(HIDDEN_ATTR));
  };
}
