import {
  BASE_BREAKPOINT_ID,
  getCascadeBreakpoints,
  getMediaBreakpoints,
  getStackingBreakpoints,
  buildMediaQueryText
} from './breakpoints.js';

/**
 * Estructura de una regla en state.classes[className] (formato del editor):
 * {
 *   base:   { padding: '10px', ... },
 *   states: {                          // clave de estado:
 *     hover:    { ... },               //  · pseudoclase (sin ':')  -> .clase:hover
 *     '.is-open': { ... }              //  · clase de estado ('.x') -> .clase.is-open
 *   },
 *   responsive: { md: { base: {...}, states: {...} }, ... }
 * }
 * Las clases de estado permiten estilar lo que activan los comportamientos JS
 * (p. ej. un menú con .is-open) sin tener que asignar esa clase al elemento.
 */

export const PSEUDO_STATES = ['hover', 'focus', 'active'];

export function camelToKebab(str) {
  const s = String(str);
  if (s.startsWith('--')) return s; // propiedad personalizada: tal cual
  return s.replace(/[A-Z]/g, (match) => `-${match.toLowerCase()}`);
}

export function kebabToCamel(str) {
  const s = String(str).trim();
  if (s.startsWith('--')) return s;
  return s.toLowerCase().replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
}

/* ---------- claves de estado ---------- */

export function isClassStateKey(key) {
  return typeof key === 'string' && key.startsWith('.');
}

/** 'base' | 'hover' | '.is-open' | null. Acepta ':hover', 'hover', '.is-open', 'is-open'. */
export function normalizeStateKey(raw) {
  if (raw === undefined || raw === null || raw === '' || raw === 'base') return 'base';
  let key = String(raw).trim();
  if (key.startsWith(':')) key = key.slice(1);
  if (PSEUDO_STATES.includes(key)) return key;

  let cls = key.replace(/^\./, '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  if (!cls) return null;
  if (!/^[a-z_-]/.test(cls)) cls = `cls-${cls}`;
  return `.${cls}`;
}

export function stateSelectorSuffix(key) {
  return isClassStateKey(key) ? key : `:${key}`;
}

export function sortStateKeys(keys = []) {
  const pseudo = PSEUDO_STATES.filter((k) => keys.includes(k));
  const classStates = keys.filter(isClassStateKey).sort();
  return [...pseudo, ...classStates];
}

export function stateKeyToExport(key) {
  return isClassStateKey(key) ? key : `:${key}`;
}

export function describeStateKey(key) {
  if (!key || key === 'base') return 'Normal';
  return stateSelectorSuffix(key);
}

/* ---------- normalización ---------- */

function cloneStates(rawStates) {
  const merged = {};
  Object.entries(rawStates || {}).forEach(([stateName, styles]) => {
    const key = normalizeStateKey(stateName);
    if (!key || key === 'base') return;
    merged[key] = { ...(merged[key] || {}), ...(styles || {}) };
  });
  // Orden estable: pseudoclases primero y luego clases de estado alfabéticas
  const ordered = {};
  sortStateKeys(Object.keys(merged)).forEach((key) => { ordered[key] = merged[key]; });
  return ordered;
}

/**
 * `allowFlat` admite una variante escrita como mapa plano de estilos
 * ({ padding: '16px' }), que es como los presets declaran sus ajustes por ancho.
 */
function normalizeVariant(rawVariant, { allowFlat = false } = {}) {
  if (!rawVariant || typeof rawVariant !== 'object') return { base: {}, states: {} };

  const has = (key) => Object.prototype.hasOwnProperty.call(rawVariant, key);
  if (allowFlat && !has('base') && !has('states')) {
    return { base: { ...rawVariant }, states: {} };
  }

  return {
    base: { ...(rawVariant.base || {}) },
    states: cloneStates(rawVariant.states)
  };
}

export function normalizeClassEntry(rawEntry) {
  if (!rawEntry || typeof rawEntry !== 'object') {
    return { base: {}, states: {}, responsive: {} };
  }

  const has = (key) => Object.prototype.hasOwnProperty.call(rawEntry, key);

  // Compatibilidad si entra un objeto plano de estilos
  if (!has('base') && !has('states') && !has('responsive')) {
    return { base: { ...rawEntry }, states: {}, responsive: {} };
  }

  const responsive = {};
  Object.entries(rawEntry.responsive || {}).forEach(([bpId, variant]) => {
    if (bpId === BASE_BREAKPOINT_ID) return;
    responsive[bpId] = normalizeVariant(variant, { allowFlat: true });
  });

  return { ...normalizeVariant(rawEntry), responsive };
}

function getOrCreateVariant(entry, breakpointId) {
  if (!breakpointId || breakpointId === BASE_BREAKPOINT_ID) return entry;
  if (!entry.responsive[breakpointId]) {
    entry.responsive[breakpointId] = { base: {}, states: {} };
  }
  return entry.responsive[breakpointId];
}

function pickStateStyles(variant, stateName) {
  if (!variant) return {};
  const key = normalizeStateKey(stateName);
  if (!key || key === 'base') return variant.base || {};
  return variant.states?.[key] || {};
}

/** Quita estados y variantes vacíos para mantener la estructura limpia. */
function pruneEntry(entry) {
  const pruneStates = (states) => {
    Object.keys(states).forEach((key) => {
      if (!states[key] || Object.keys(states[key]).length === 0) delete states[key];
    });
  };
  pruneStates(entry.states);
  Object.keys(entry.responsive).forEach((bpId) => {
    const variant = entry.responsive[bpId];
    pruneStates(variant.states);
    if (Object.keys(variant.base).length === 0 && Object.keys(variant.states).length === 0) {
      delete entry.responsive[bpId];
    }
  });
  return entry;
}

/* ---------- lectura ---------- */

/** Estilos efectivos de una entrada ya normalizada en (estado, breakpoint). */
function resolveEntryStyles(entry, stateName = 'base', breakpointId = BASE_BREAKPOINT_ID) {
  let resolved = { ...pickStateStyles(entry, stateName) };
  getCascadeBreakpoints(breakpointId).forEach((bp) => {
    resolved = { ...resolved, ...pickStateStyles(entry.responsive[bp.id], stateName) };
  });
  return resolved;
}

/** Estilos PROPIOS de una clase en (estado, breakpoint), sin herencia. */
export function getClassStylesForState(classesMap, className, stateName = 'base', breakpointId = BASE_BREAKPOINT_ID) {
  if (!classesMap || !className || !Object.prototype.hasOwnProperty.call(classesMap, className)) {
    return {};
  }
  const entry = normalizeClassEntry(classesMap[className]);
  const variant = !breakpointId || breakpointId === BASE_BREAKPOINT_ID
    ? entry
    : entry.responsive[breakpointId];
  return { ...pickStateStyles(variant, stateName) };
}

/** Estilos EFECTIVOS en (estado, breakpoint): base + breakpoints más anchos + el propio. */
export function getResolvedClassStyles(classesMap, className, stateName = 'base', breakpointId = BASE_BREAKPOINT_ID) {
  if (!classesMap || !className || !Object.prototype.hasOwnProperty.call(classesMap, className)) {
    return {};
  }
  return resolveEntryStyles(normalizeClassEntry(classesMap[className]), stateName, breakpointId);
}

/**
 * Como getResolvedClassStyles, pero contando el apilado automático del móvil.
 * Es lo que de verdad se ve en el lienzo y lo que se exporta.
 */
export function getEffectiveClassStyles(classesMap, className, stateName = 'base', breakpointId = BASE_BREAKPOINT_ID) {
  if (!classesMap || !className || !Object.prototype.hasOwnProperty.call(classesMap, className)) {
    return {};
  }
  return resolveEntryStyles(applyMobileStackingDefaults(classesMap[className]), stateName, breakpointId);
}

/* ---------- escritura ---------- */

function isEmptyValue(value) {
  return value === undefined || value === null || String(value).trim() === '';
}

/**
 * Aplica un parche { prop: valor } a la variante (estado, breakpoint).
 * Un valor vacío o null ELIMINA la propiedad de esa variante.
 */
export function applyClassStylePatch(classesMap, className, stateName = 'base', patch = {}, breakpointId = BASE_BREAKPOINT_ID) {
  if (!classesMap || !className) return;
  const entry = normalizeClassEntry(classesMap[className]);
  const variant = getOrCreateVariant(entry, breakpointId);
  const key = normalizeStateKey(stateName) || 'base';

  let target;
  if (key === 'base') {
    target = variant.base;
  } else {
    variant.states[key] = variant.states[key] || {};
    target = variant.states[key];
  }

  Object.entries(patch).forEach(([prop, value]) => {
    if (isEmptyValue(value)) delete target[prop];
    else target[prop] = String(value).trim();
  });

  classesMap[className] = pruneEntry(entry);
}

export function setClassStyleProperty(classesMap, className, stateName = 'base', prop, value, breakpointId = BASE_BREAKPOINT_ID) {
  applyClassStylePatch(classesMap, className, stateName, { [prop]: value }, breakpointId);
}

export function replaceClassStateStyles(classesMap, className, stateName = 'base', newStyles = {}, breakpointId = BASE_BREAKPOINT_ID) {
  if (!classesMap || !className) return;
  const entry = normalizeClassEntry(classesMap[className]);
  const variant = getOrCreateVariant(entry, breakpointId);
  const key = normalizeStateKey(stateName) || 'base';

  const cleaned = {};
  Object.entries(newStyles).forEach(([prop, value]) => {
    if (!isEmptyValue(value)) cleaned[prop] = String(value).trim();
  });

  if (key === 'base') variant.base = cleaned;
  else variant.states[key] = cleaned;

  classesMap[className] = pruneEntry(entry);
}

/* ---------- distribución: columnas y fila ---------- */

export const MAX_COLUMNS = 6;

export function gridTemplateForColumns(count) {
  return `repeat(${count}, minmax(0, 1fr))`;
}

export function parseColumnCount(value) {
  const text = String(value || '').trim();
  if (!text) return 0;
  const repeat = text.match(/repeat\(\s*(\d+)/);
  if (repeat) return Number(repeat[1]);
  return text.split(/\s+(?![^(]*\))/).filter(Boolean).length;
}

/** Máximo de columnas razonable para un ancho de breakpoint. */
export function columnCapForWidth(maxWidth) {
  if (maxWidth >= 1024) return 4;
  if (maxWidth >= 600) return 2;
  return 1;
}

/**
 * Fija N columnas. En el ancho base reparte automáticamente para anchos
 * menores (p. ej. 3 → tablet 2). Los anchos de móvil no se tocan: ahí todo
 * se apila por defecto (ver applyMobileStackingDefaults), salvo que se edite
 * ese ancho a mano. En otro ancho solo cambia ese ancho.
 */
export function applyColumnsLayout(classesMap, className, count, breakpointId = BASE_BREAKPOINT_ID) {
  const n = Math.min(MAX_COLUMNS, Math.max(1, Math.round(Number(count)) || 1));

  if (!breakpointId || breakpointId === BASE_BREAKPOINT_ID) {
    const current = getResolvedClassStyles(classesMap, className, 'base', BASE_BREAKPOINT_ID);
    applyClassStylePatch(classesMap, className, 'base', {
      display: 'grid',
      gridTemplateColumns: gridTemplateForColumns(n),
      gap: current.gap || '24px',
      flexWrap: null,
      flexDirection: null,
      justifyContent: null
    }, BASE_BREAKPOINT_ID);

    getMediaBreakpoints().forEach((bp) => {
      if (bp.stacksByDefault) return;
      const cap = columnCapForWidth(bp.maxWidth);
      applyClassStylePatch(classesMap, className, 'base', {
        gridTemplateColumns: n > cap ? gridTemplateForColumns(cap) : null
      }, bp.id);
    });
    return;
  }

  const resolved = getResolvedClassStyles(classesMap, className, 'base', breakpointId);
  const patch = { gridTemplateColumns: gridTemplateForColumns(n) };
  if (resolved.display !== 'grid') patch.display = 'grid';
  applyClassStylePatch(classesMap, className, 'base', patch, breakpointId);
}

const LAYOUT_PROPS = ['gridTemplateColumns', 'flexWrap', 'flexDirection', 'justifyContent'];

function clearResponsiveLayout(classesMap, className) {
  getMediaBreakpoints().forEach((bp) => {
    const own = getClassStylesForState(classesMap, className, 'base', bp.id);
    const patch = {};
    LAYOUT_PROPS.forEach((prop) => { if (prop in own) patch[prop] = null; });
    // display:none (oculto en ese ancho) se respeta
    if (own.display && own.display !== 'none') patch.display = null;
    if (Object.keys(patch).length) applyClassStylePatch(classesMap, className, 'base', patch, bp.id);
  });
}

/** mode: 'stack' (apilado) | 'columns' (rejilla) | 'row' (fila flexible). */
export function applyLayoutMode(classesMap, className, mode, breakpointId = BASE_BREAKPOINT_ID) {
  const isBase = !breakpointId || breakpointId === BASE_BREAKPOINT_ID;
  const current = getResolvedClassStyles(classesMap, className, 'base', breakpointId);

  if (!isBase) {
    if (mode === 'stack') {
      applyClassStylePatch(classesMap, className, 'base', { display: 'block', gridTemplateColumns: null, flexDirection: null }, breakpointId);
    } else if (mode === 'columns') {
      applyColumnsLayout(classesMap, className, parseColumnCount(current.gridTemplateColumns) || 1, breakpointId);
    } else if (mode === 'row') {
      applyClassStylePatch(classesMap, className, 'base', {
        display: 'flex',
        flexWrap: 'wrap',
        flexDirection: 'row',
        gridTemplateColumns: null
      }, breakpointId);
    }
    return;
  }

  clearResponsiveLayout(classesMap, className);

  if (mode === 'columns') {
    applyColumnsLayout(classesMap, className, parseColumnCount(current.gridTemplateColumns) || 2, BASE_BREAKPOINT_ID);
  } else if (mode === 'row') {
    applyClassStylePatch(classesMap, className, 'base', {
      display: 'flex',
      flexWrap: 'wrap',
      gap: current.gap || '16px',
      alignItems: current.alignItems || 'center',
      gridTemplateColumns: null,
      flexDirection: null
    }, BASE_BREAKPOINT_ID);
  } else {
    applyClassStylePatch(classesMap, className, 'base', {
      display: ['grid', 'flex'].includes(current.display) ? null : current.display,
      gridTemplateColumns: null,
      flexWrap: null,
      flexDirection: null,
      justifyContent: null,
      alignItems: null,
      gap: null
    }, BASE_BREAKPOINT_ID);
  }
}

/* ---------- apilado por defecto en móvil ---------- */

/**
 * En los anchos marcados como `stacksByDefault` (móvil), lo que en escritorio
 * va en columnas o en fila se apila: una sola columna en las rejillas y
 * dirección vertical en los flex. Solo se añade si esa propiedad NO se ha
 * definido a mano en ese ancho, así que editar el móvil siempre manda.
 */
export function applyMobileStackingDefaults(rawEntry) {
  const entry = normalizeClassEntry(rawEntry);

  getStackingBreakpoints().forEach((bp) => {
    const resolved = resolveEntryStyles(entry, 'base', bp.id);
    if (!resolved.display || resolved.display === 'none') return;

    const own = entry.responsive[bp.id]?.base || {};
    const patch = {};

    if (resolved.display === 'grid') {
      const columns = parseColumnCount(resolved.gridTemplateColumns);
      if (columns > 1 && !('gridTemplateColumns' in own)) {
        patch.gridTemplateColumns = gridTemplateForColumns(1);
      }
    } else if (resolved.display === 'flex') {
      const direction = String(resolved.flexDirection || 'row');
      if (direction.startsWith('row') && !('flexDirection' in own)) {
        patch.flexDirection = 'column';
        // En vertical, "centrado" estrecharía los hijos: se estiran al ancho
        if (!('alignItems' in own) && resolved.alignItems && resolved.alignItems !== 'stretch') {
          patch.alignItems = 'stretch';
        }
      }
    }

    if (Object.keys(patch).length === 0) return;
    const variant = getOrCreateVariant(entry, bp.id);
    variant.base = { ...variant.base, ...patch };
  });

  return entry;
}

/** El mapa completo de clases con el apilado de móvil ya aplicado. */
export function withMobileStackingDefaults(classesMap = {}) {
  const out = {};
  Object.entries(classesMap).forEach(([name, entry]) => {
    out[name] = applyMobileStackingDefaults(entry);
  });
  return out;
}

/* ---------- texto CSS ---------- */

export function formatStylesToCssText(styles = {}) {
  return Object.entries(styles)
    .filter(([, value]) => !isEmptyValue(value))
    .map(([prop, value]) => `${camelToKebab(prop)}: ${String(value).trim()};`)
    .join('\n');
}

/** Divide por ';' respetando paréntesis y comillas (url(...), "a;b"). */
function splitDeclarations(cssText) {
  const parts = [];
  let current = '';
  let depth = 0;
  let quote = null;
  for (const ch of String(cssText)) {
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '(') {
      depth += 1;
    } else if (ch === ')') {
      depth = Math.max(0, depth - 1);
    } else if (ch === ';' && depth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) parts.push(current);
  return parts;
}

export function parseCssTextToStyles(cssText = '') {
  const parsedStyles = {};
  splitDeclarations(cssText.replace(/\/\*[\s\S]*?\*\//g, '')).forEach((decl) => {
    const colonIndex = decl.indexOf(':');
    if (colonIndex === -1) return;

    const rawProp = decl.slice(0, colonIndex).trim();
    const rawVal = decl.slice(colonIndex + 1).trim();
    if (!rawProp || !rawVal) return;

    parsedStyles[kebabToCamel(rawProp)] = rawVal;
  });
  return parsedStyles;
}

function formatDeclarationsBlock(styles = {}, indent = '  ') {
  return Object.entries(styles)
    .filter(([, value]) => !isEmptyValue(value))
    .map(([prop, value]) => `${indent}${camelToKebab(prop)}: ${String(value).trim()};`)
    .join('\n');
}

function buildVariantRules(entries, pickVariant, { scope, simulateStates, indent = '' }) {
  const rules = [];
  const prefix = scope ? `${scope} ` : '';

  entries.forEach(([className, entry]) => {
    const variant = pickVariant(entry);
    if (!variant) return;

    const baseBlock = formatDeclarationsBlock(variant.base, `${indent}  `);
    if (baseBlock) {
      rules.push(`${indent}${prefix}.${className} {\n${baseBlock}\n${indent}}`);
    }

    sortStateKeys(Object.keys(variant.states || {})).forEach((key) => {
      const stateBlock = formatDeclarationsBlock(variant.states[key], `${indent}  `);
      if (!stateBlock) return;

      const real = `${indent}${prefix}.${className}${stateSelectorSuffix(key)}`;
      const selector = simulateStates
        ? `${real},\n${indent}${prefix}.${className}[data-preview-state="${key}"]`
        : real;
      rules.push(`${selector} {\n${stateBlock}\n${indent}}`);
    });
  });

  return rules;
}

/**
 * Hoja de estilos de todas las clases.
 * mode 'editor': cascada del breakpoint activo SIN @media (el lienzo es un div)
 *                y simulación de estados con [data-preview-state].
 * mode 'export': @media (max-width) reales, de mayor a menor ancho.
 * En ambos modos se incluye el apilado por defecto del móvil.
 */
export function buildClassesStyleSheet(classesMap = {}, options = {}) {
  const {
    mode = 'editor',
    activeBreakpointId = BASE_BREAKPOINT_ID
  } = options;
  const isEditor = mode === 'editor';
  const scope = options.scopeSelector ?? (isEditor ? '#canvas-root' : '');

  const entries = Object.entries(classesMap).map(([name, raw]) => [name, applyMobileStackingDefaults(raw)]);
  const sections = [];

  sections.push(
    ...buildVariantRules(entries, (entry) => entry, { scope, simulateStates: isEditor })
  );

  if (isEditor) {
    getCascadeBreakpoints(activeBreakpointId).forEach((bp) => {
      const rules = buildVariantRules(entries, (entry) => entry.responsive[bp.id], { scope, simulateStates: true });
      if (rules.length > 0) {
        sections.push(`/* ${bp.label} ${buildMediaQueryText(bp)} */`, ...rules);
      }
    });
  } else {
    getMediaBreakpoints().forEach((bp) => {
      const rules = buildVariantRules(entries, (entry) => entry.responsive[bp.id], {
        scope,
        simulateStates: false,
        indent: '  '
      });
      if (rules.length > 0) {
        sections.push(`@media ${buildMediaQueryText(bp)} {\n${rules.join('\n\n')}\n}`);
      }
    });
  }

  return sections.join('\n\n');
}

/* ---------- optimización y formato de exportación ---------- */

function cleanValue(value) {
  let v = String(value).trim().replace(/\s+/g, ' ');
  if (!v) return '';
  // Las rutas se dejan intactas: un "0px" o un "#AABBCC" dentro de una URL no
  // son una medida ni un color
  if (/url\(/i.test(v)) return v;
  // 0px / 0.0rem / -0% -> 0
  v = v.replace(/(^|[\s(,])-?0*\.?0+(px|rem|em|%|vw|vh)(?=$|[\s),])/g, '$10');
  // hex en minúsculas
  v = v.replace(/#[0-9a-f]{3,8}\b/gi, (m) => m.toLowerCase());
  return v;
}

export function hasDeclarations(rawEntry) {
  const entry = normalizeClassEntry(rawEntry);
  const variantHas = (v) => Object.keys(v.base).length > 0 || Object.values(v.states).some((s) => Object.keys(s).length > 0);
  return variantHas(entry) || Object.values(entry.responsive).some(variantHas);
}

/**
 * Optimiza una clase sin cambiar su resultado visual:
 *  1. limpia valores (espacios, 0px → 0, hex en minúsculas) y quita vacíos;
 *  2. quita overrides responsive iguales al valor heredado de anchos mayores;
 *  3. quita declaraciones de estado iguales a la base (si ningún ancho las redefine);
 *  4. elimina estados y variantes vacíos.
 * Devuelve { entry, removed } (nº de declaraciones eliminadas).
 */
export function optimizeClassEntry(rawEntry) {
  const entry = normalizeClassEntry(rawEntry);
  let removed = 0;

  const cleanStyles = (styles) => {
    const out = {};
    Object.entries(styles || {}).forEach(([prop, value]) => {
      const cleaned = isEmptyValue(value) ? '' : cleanValue(value);
      if (cleaned) out[prop] = cleaned;
      else removed += 1;
    });
    return out;
  };
  const cleanVariant = (variant) => {
    variant.base = cleanStyles(variant.base);
    Object.keys(variant.states).forEach((key) => { variant.states[key] = cleanStyles(variant.states[key]); });
  };

  cleanVariant(entry);
  Object.values(entry.responsive).forEach(cleanVariant);

  let inheritedBase = { ...entry.base };
  const inheritedStates = {};
  Object.entries(entry.states).forEach(([key, styles]) => { inheritedStates[key] = { ...styles }; });

  getMediaBreakpoints().forEach((bp) => {
    const variant = entry.responsive[bp.id];
    if (!variant) return;

    Object.entries(variant.base).forEach(([prop, value]) => {
      if (inheritedBase[prop] === value) {
        delete variant.base[prop];
        removed += 1;
      }
    });
    inheritedBase = { ...inheritedBase, ...variant.base };

    Object.entries(variant.states).forEach(([key, styles]) => {
      const inherited = inheritedStates[key] || {};
      Object.entries(styles).forEach(([prop, value]) => {
        if (inherited[prop] === value) {
          delete styles[prop];
          removed += 1;
        }
      });
      inheritedStates[key] = { ...inherited, ...styles };
    });
  });

  const overriddenProps = new Set();
  Object.values(entry.responsive).forEach((variant) => {
    Object.keys(variant.base).forEach((prop) => overriddenProps.add(prop));
  });
  Object.values(entry.states).forEach((styles) => {
    Object.entries(styles).forEach(([prop, value]) => {
      if (!overriddenProps.has(prop) && entry.base[prop] === value) {
        delete styles[prop];
        removed += 1;
      }
    });
  });

  return { entry: pruneEntry(entry), removed };
}

const stylesToKebab = (styles) => {
  const out = {};
  Object.entries(styles || {}).forEach(([prop, value]) => { out[camelToKebab(prop)] = value; });
  return out;
};

const stylesToCamel = (styles) => {
  const out = {};
  Object.entries(styles || {}).forEach(([prop, value]) => {
    if (typeof value === 'string' || typeof value === 'number') out[kebabToCamel(prop)] = String(value);
  });
  return out;
};

/**
 * Formato de exportación: propiedades en kebab-case (CSS estándar) y claves de
 * estado autodescriptivas (':hover', '.is-open'). Forma fija:
 * { base: {}, states: {}, responsive: { <bp>: { base: {}, states: {} } } }
 */
export function classEntryToExport(rawEntry) {
  const entry = normalizeClassEntry(rawEntry);
  const statesOut = (states) => {
    const out = {};
    sortStateKeys(Object.keys(states)).forEach((key) => {
      out[stateKeyToExport(key)] = stylesToKebab(states[key]);
    });
    return out;
  };

  const responsive = {};
  getMediaBreakpoints().forEach((bp) => {
    const variant = entry.responsive[bp.id];
    if (variant) responsive[bp.id] = { base: stylesToKebab(variant.base), states: statesOut(variant.states) };
  });

  return { base: stylesToKebab(entry.base), states: statesOut(entry.states), responsive };
}

export function classEntryFromExport(raw) {
  if (!raw || typeof raw !== 'object') return normalizeClassEntry({});
  const knownBreakpoints = new Set(getMediaBreakpoints().map((bp) => bp.id));
  const statesIn = (states) => {
    const out = {};
    Object.entries(states || {}).forEach(([key, styles]) => {
      const normalized = normalizeStateKey(key);
      if (normalized && normalized !== 'base') out[normalized] = stylesToCamel(styles);
    });
    return out;
  };

  const responsive = {};
  Object.entries(raw.responsive || {}).forEach(([bpId, variant]) => {
    if (!knownBreakpoints.has(bpId)) return;
    responsive[bpId] = { base: stylesToCamel(variant?.base), states: statesIn(variant?.states) };
  });

  return pruneEntry(normalizeClassEntry({
    base: stylesToCamel(raw.base),
    states: statesIn(raw.states),
    responsive
  }));
}
