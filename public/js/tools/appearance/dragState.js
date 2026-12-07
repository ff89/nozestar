/**
 * Nodo que se está arrastrando ahora mismo.
 *
 * Durante `dragover` el navegador no deja leer `dataTransfer`, así que el id
 * se comparte por aquí. Al vivir en un módulo aparte, el árbol y el lienzo
 * pueden intercambiar elementos entre sí (arrastrar del árbol al lienzo).
 */
let draggedNodeId = null;

export function setDraggedNodeId(nodeId) {
  draggedNodeId = nodeId || null;
}

export function getDraggedNodeId() {
  return draggedNodeId;
}

export function clearDraggedNodeId() {
  draggedNodeId = null;
}

/**
 * Posición de soltado según dónde está el puntero dentro del rectángulo:
 * los extremos insertan antes/después y el centro mete dentro.
 * `allowInside: false` (elementos sin contenido) deja solo antes/después.
 */
export function dropPositionFor(rect, clientY, { allowInside = true, edge = 0.3 } = {}) {
  const height = rect.height || 1;
  const offset = Math.min(Math.max(clientY - rect.top, 0), height);
  const ratio = offset / height;

  if (!allowInside) return ratio < 0.5 ? 'before' : 'after';
  if (ratio < edge) return 'before';
  if (ratio > 1 - edge) return 'after';
  return 'inside';
}
