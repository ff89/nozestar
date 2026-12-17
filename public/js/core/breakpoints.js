/**
 * Breakpoints del editor (enfoque desktop-first, max-width).
 *
 * - `base` no genera media query: son los estilos por defecto (escritorio).
 * - El resto genera `@media (max-width: Npx)` al exportar.
 * - `previewWidth` es el ancho que aplica el preset de la barra de Ajustes.
 * - `stacksByDefault` marca los anchos en los que, salvo que se indique otra
 *   cosa a mano, los hijos se apilan (una sola columna) para aprovechar el
 *   ancho del móvil.
 *
 * Para cambiar los puntos de corte basta con editar este array.
 * Debe estar ordenado de mayor a menor `maxWidth` (base primero).
 */
export const BASE_BREAKPOINT_ID = 'base';

export const BREAKPOINTS = [
  { id: 'base', label: 'Desktop', maxWidth: null, previewWidth: null },
  { id: 'lg', label: 'Laptop', maxWidth: 1280, previewWidth: 1280 },
  { id: 'md', label: 'Tablet', maxWidth: 768, previewWidth: 768 },
  { id: 'sm', label: 'Mobile', maxWidth: 480, previewWidth: 375, stacksByDefault: true }
];

export function getBreakpointById(id) {
  return BREAKPOINTS.find((bp) => bp.id === id) || BREAKPOINTS[0];
}

/** Breakpoints que generan media query, de mayor a menor ancho. */
export function getMediaBreakpoints() {
  return BREAKPOINTS
    .filter((bp) => bp.maxWidth)
    .sort((a, b) => b.maxWidth - a.maxWidth);
}

/** Anchos en los que el contenido se apila por defecto (móvil). */
export function getStackingBreakpoints() {
  return getMediaBreakpoints().filter((bp) => bp.stacksByDefault);
}

export function isStackingBreakpoint(id) {
  return Boolean(getBreakpointById(id).stacksByDefault);
}

/**
 * Breakpoints cuyas reglas se aplican (en cascada) cuando el breakpoint
 * activo es `activeId`. Orden: del más ancho al más estrecho, que es el
 * orden en que deben aparecer en la hoja de estilos.
 * base -> [] · md -> [lg, md] · sm -> [lg, md, sm]
 */
export function getCascadeBreakpoints(activeId) {
  const active = getBreakpointById(activeId);
  if (!active.maxWidth) return [];
  return getMediaBreakpoints().filter((bp) => bp.maxWidth >= active.maxWidth);
}

/**
 * Dado un ancho de vista previa (px), devuelve el breakpoint que se edita:
 * el más estrecho que lo cubre. 0 / sin límite / mayor que todos -> base.
 */
export function resolveBreakpointIdForWidth(width) {
  const numeric = Number(width);
  if (!numeric || numeric <= 0) return BASE_BREAKPOINT_ID;

  const covering = getMediaBreakpoints().filter((bp) => bp.maxWidth >= numeric);
  if (covering.length === 0) return BASE_BREAKPOINT_ID;
  return covering[covering.length - 1].id;
}

export function buildMediaQueryText(bpOrId) {
  const bp = typeof bpOrId === 'string' ? getBreakpointById(bpOrId) : bpOrId;
  return bp?.maxWidth ? `(max-width: ${bp.maxWidth}px)` : '';
}

/** Texto legible para la UI: "Tablet · @media (max-width: 768px)". */
export function describeBreakpoint(id) {
  const bp = getBreakpointById(id);
  if (!bp.maxWidth) return `${bp.label} · base styles`;
  return `${bp.label} · @media ${buildMediaQueryText(bp)}`;
}
