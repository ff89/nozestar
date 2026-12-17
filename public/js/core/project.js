/**
 * Proyecto activo.
 *
 * Con Firestore cada usuario puede tener varios proyectos, y los documentos de
 * las herramientas se guardan dentro del activo:
 *   users/{uid}/projects/{projectId}/docs/{kind}
 *
 * Aquí solo se recuerda cuál es (en localStorage, por navegador y usuario). requests.js lo
 * manda en la cabecera X-Project-Id de las peticiones de documentos, y la Cloud
 * Function lo valida con la misma regla de abajo: si no cuadra, usa "default".
 *
 * Cambiar de proyecto recarga la página: el estado del editor es global y así
 * se carga limpio, sin mezclar nada del proyecto anterior.
 */
import { userStorageKey } from './auth.js';

export const ACTIVE_PROJECT_KEY = 'dom-css-studio.project';
export const DEFAULT_PROJECT_ID = 'default';

/** La misma regla que aplica la función (projectIdOf). */
const PROJECT_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

export function isValidProjectId(id) {
  return PROJECT_ID.test(String(id || ''));
}

export function getActiveProjectId() {
  try {
    const stored = localStorage.getItem(userStorageKey(ACTIVE_PROJECT_KEY));
    return isValidProjectId(stored) ? stored : DEFAULT_PROJECT_ID;
  } catch {
    return DEFAULT_PROJECT_ID;
  }
}

export function setActiveProjectId(id) {
  const next = isValidProjectId(id) ? id : DEFAULT_PROJECT_ID;
  try {
    if (next === DEFAULT_PROJECT_ID) localStorage.removeItem(userStorageKey(ACTIVE_PROJECT_KEY));
    else localStorage.setItem(userStorageKey(ACTIVE_PROJECT_KEY), next);
  } catch {
    /* almacenamiento no disponible */
  }
  return next;
}
