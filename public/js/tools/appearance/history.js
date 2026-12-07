/**
 * Historial para deshacer (Ctrl+Z).
 *
 * Guarda instantáneas del proyecto que edita Appearance: páginas, footer,
 * clases, nombre y contadores. Los datos de otras herramientas (el header) no
 * entran: deshacer aquí no debe revertir lo que se hizo en otra pestaña.
 * Para decidir si un cambio merece una entrada se compara una "firma" que
 * ignora lo puramente visual del editor (selección, nodos desplegados, clase
 * o estado que se está editando): así moverse por el árbol no gasta pasos.
 *
 * `coalesceKey` agrupa cambios seguidos del mismo tipo (escribir un texto,
 * arrastrar un deslizador) en una sola entrada.
 */
const MAX_ENTRIES = 80;
const COALESCE_MS = 600;

const VOLATILE_KEYS = new Set([
  'isExpanded',
  'selectedNodeId',
  'selectedPageId',
  'activeRegion',
  'activeClass',
  'activeState',
  'previewState'
]);

let entries = [];
let lastAt = 0;
let lastKey = null;
let applying = false;

function snapshot(currentState) {
  return JSON.parse(JSON.stringify({
    projectName: currentState.projectName,
    pages: currentState.pages,
    footer: currentState.footer,
    classes: currentState.classes,
    classCounter: currentState.classCounter,
    pageCounter: currentState.pageCounter,
    selectedPageId: currentState.selectedPageId,
    selectedNodeId: currentState.selectedNodeId,
    activeRegion: currentState.activeRegion
  }));
}

function signature(snap) {
  return JSON.stringify(snap, (key, value) => (VOLATILE_KEYS.has(key) ? undefined : value));
}

function entryFor(currentState) {
  const snap = snapshot(currentState);
  return { snap, sig: signature(snap) };
}

export function initHistory(currentState) {
  entries = [entryFor(currentState)];
  lastAt = 0;
  lastKey = null;
  applying = false;
}

/** Registra el estado actual (se llama DESPUÉS de modificarlo). */
export function recordHistory(currentState, { coalesceKey = null } = {}) {
  if (applying) return false;
  if (entries.length === 0) {
    entries.push(entryFor(currentState));
    return true;
  }

  const next = entryFor(currentState);
  const last = entries[entries.length - 1];

  // Solo cambió algo visual: se actualiza la última entrada, sin crear paso
  if (last.sig === next.sig) {
    last.snap = next.snap;
    return false;
  }

  const now = Date.now();
  const canCoalesce = coalesceKey && coalesceKey === lastKey && now - lastAt < COALESCE_MS && entries.length > 1;
  if (canCoalesce) {
    entries[entries.length - 1] = next;
  } else {
    entries.push(next);
    if (entries.length > MAX_ENTRIES) entries.shift();
  }

  lastAt = now;
  lastKey = coalesceKey;
  return true;
}

export function canUndo() {
  return entries.length > 1;
}

export function historyLength() {
  return entries.length;
}

function applySnapshot(currentState, snap) {
  const copy = JSON.parse(JSON.stringify(snap));
  currentState.projectName = copy.projectName;
  currentState.pages = copy.pages;
  currentState.footer = copy.footer || null;
  currentState.classes = copy.classes;
  currentState.classCounter = copy.classCounter;
  currentState.pageCounter = copy.pageCounter;

  const pageExists = copy.pages.some((page) => page.id === copy.selectedPageId);
  currentState.selectedPageId = pageExists ? copy.selectedPageId : copy.pages[0]?.id || null;
  currentState.selectedNodeId = copy.selectedNodeId || null;
  currentState.activeRegion = copy.activeRegion === 'footer' ? 'footer' : 'body';
}

/** Vuelve al estado anterior. Devuelve false si no hay nada que deshacer. */
export function undoHistory(currentState) {
  if (entries.length <= 1) return false;

  entries.pop();
  const target = entries[entries.length - 1];

  applying = true;
  try {
    applySnapshot(currentState, target.snap);
  } finally {
    applying = false;
  }

  lastAt = 0;
  lastKey = null;
  return true;
}

/** Reinicia el historial a partir del estado actual (proyecto nuevo o abierto). */
export function resetHistory(currentState) {
  initHistory(currentState);
}
