/**
 * Sesión del usuario (Firebase Authentication).
 *
 * El acceso vive en / (public/login.html) y core/firebase.js conecta aquí la
 * sesión al entrar en /app con:
 *   setTokenProvider(({ forceRefresh }) => auth.currentUser?.getIdToken(forceRefresh))
 * Al ser una función, el token se pide en cada llamada y Firebase lo renueva
 * solo: nunca se envía uno caducado.
 *
 * Quedan dos vías de respaldo, en este orden, para pruebas:
 *  · window.__DCS_AUTH__ = { getIdToken(forceRefresh) { … } }
 *  · localStorage/sessionStorage con la clave TOKEN_STORAGE_KEY (no se
 *    renueva: no vale para producción).
 *
 * Lo que se envía al servidor es la cabecera estándar:
 *     Authorization: Bearer <idToken>
 * El servidor NO la interpreta: la reenvía a la Cloud Function, que es quien
 * valida el token con Firebase y decide qué puede leer o escribir el usuario.
 */
export const TOKEN_STORAGE_KEY = 'dom-css-studio.idToken';

let tokenProvider = null;
let sessionUid = '';
const listeners = new Set();

/**
 * Usuario de la sesión (lo fija core/firebase.js al entrar). Sirve para que lo
 * que se guarda en este navegador (copia local, proyecto activo) sea de cada
 * usuario: si no, otro usuario en el mismo navegador recuperaría lo del
 * anterior.
 */
export function setSessionUser(uid) {
  sessionUid = uid ? String(uid) : '';
}

/** Clave de localStorage propia del usuario de la sesión. */
export function userStorageKey(base) {
  return sessionUid ? `${base}@${sessionUid}` : base;
}

/** La pantalla de acceso llama a esto una vez, al arrancar. */
export function setTokenProvider(provider) {
  tokenProvider = typeof provider === 'function' ? provider : null;
  notifyAuthChange();
  return tokenProvider;
}

/** Para pruebas o para la opción 3: guarda el token a mano. */
export function setStoredToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
    else localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    /* almacenamiento no disponible */
  }
  notifyAuthChange();
}

function storedToken() {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY) || sessionStorage.getItem(TOKEN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

/**
 * Token fresco para la siguiente petición, o '' si no hay sesión.
 * Nunca lanza: una llamada sin token sigue su curso y el servidor responderá
 * 401, que es donde se decide qué hacer.
 */
export async function getIdToken({ forceRefresh = false } = {}) {
  try {
    if (tokenProvider) {
      const token = await tokenProvider({ forceRefresh });
      if (token) return String(token);
    }

    const globalProvider = typeof window !== 'undefined' ? window.__DCS_AUTH__ : null;
    if (globalProvider && typeof globalProvider.getIdToken === 'function') {
      const token = await globalProvider.getIdToken(forceRefresh);
      if (token) return String(token);
    }
  } catch (error) {
    console.warn('[auth] The token could not be read:', error);
  }

  return storedToken();
}

/** Cabeceras de autenticación para una petición. Vacío si no hay sesión. */
export async function authHeaders(options = {}) {
  const token = await getIdToken(options);
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function isSignedIn() {
  return Boolean(await getIdToken());
}

/** Avisos de que la sesión ha cambiado (la usa el armazón para repintar). */
export function onAuthChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function notifyAuthChange() {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch (error) {
      console.warn('[auth] A listener failed:', error);
    }
  });
}
