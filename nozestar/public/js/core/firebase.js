import { fetchFirebaseConfig, openMediaSessionRequest, closeMediaSessionRequest } from './requests.js';
import { setTokenProvider, setSessionUser } from './auth.js';

/**
 * Firebase Authentication en el navegador.
 *
 * El SDK web se carga como módulo ES desde el CDN oficial de Firebase: el
 * servidor sigue sin dependencias nuevas (solo express) y aquí no hay
 * empaquetador. La configuración web (apiKey, authDomain, projectId, appId)
 * la da el servidor en /api/firebase-config a partir de sus variables FIREBASE_*.
 *
 * Flujo:
 *   /     login.js   -> si ya hay sesión, a /app; si no, formulario de acceso
 *   /app  main.js    -> requireSession(): sin sesión, vuelta a /
 *
 * Una vez dentro, cada petición a /api/documents y /api/projects lleva
 * Authorization: Bearer <idToken>. El servidor la reenvía tal cual y es la
 * Cloud Function quien valida el token. Firebase renueva el token solo.
 *
 * Las imágenes (<img src="/api/uploads/…/content">) no pueden mandar esa
 * cabecera: el token se deja además en una cookie HttpOnly (/api/session), que
 * se renueva cada vez que Firebase renueva el token y se borra al salir.
 */
export const FIREBASE_SDK_VERSION = '13.4.0';
const sdkUrl = (name) => `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/firebase-${name}.js`;

export const LOGIN_PATH = '/';
export const APP_PATH = '/app';

let ready = null;

/**
 * Inicia Firebase una sola vez.
 * Devuelve { enabled: false } en desarrollo sin Firebase (archivos locales), o
 * { enabled: true, auth, sdk } con el módulo de Auth ya cargado.
 * Lanza un Error con un texto para la interfaz si algo falla.
 */
export function initFirebase() {
  if (!ready) {
    ready = (async () => {
      const response = await fetchFirebaseConfig();
      if (response.error) throw new Error(response.error);
      if (!response.enabled) return { enabled: false };

      let appSdk;
      let sdk;
      try {
        [appSdk, sdk] = await Promise.all([import(sdkUrl('app')), import(sdkUrl('auth'))]);
      } catch (error) {
        console.error('[firebase] The SDK could not be loaded:', error);
        throw new Error('Sign-in could not be loaded. Check your connection and try again.');
      }

      const app = appSdk.initializeApp(response.config);
      const auth = sdk.getAuth(app);
      if (response.authEmulatorUrl) {
        sdk.connectAuthEmulator(auth, response.authEmulatorUrl, { disableWarnings: true });
      }
      // Recordar la sesión entre visitas (es el valor por defecto, se deja explícito)
      await sdk.setPersistence(auth, sdk.browserLocalPersistence);
      await auth.authStateReady();
      return { enabled: true, auth, sdk };
    })();
    // Si falla, que el siguiente intento empiece de cero
    ready.catch(() => { ready = null; });
  }
  return ready;
}

/** Enlaza la sesión con core/auth.js: token en cada petición y claves por usuario. */
function bindSession(firebase, user) {
  setSessionUser(user.uid);
  setTokenProvider(({ forceRefresh }) => firebase.auth.currentUser?.getIdToken(forceRefresh));
}

/**
 * Mantiene la cookie de las imágenes al día con el token de Firebase.
 * Espera a la primera, para que las imágenes del arranque ya la lleven.
 */
async function openMediaSession(firebase, user) {
  let current = '';
  const send = async (token) => {
    if (!token || token === current) return;
    current = token;
    const result = await openMediaSessionRequest(token);
    if (result.error) console.warn('[firebase] The image session could not be opened:', result.error);
  };

  await send(await user.getIdToken());
  // Firebase avisa al renovar el token (antes de que caduque)
  firebase.sdk.onIdTokenChanged(firebase.auth, (next) => {
    if (next) next.getIdToken().then(send).catch(() => {});
  });
  // Tras suspender el equipo el token puede haber caducado: se pide otro
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      firebase.auth.currentUser?.getIdToken().then(send).catch(() => {});
    }
  });
}

/** Borra la cookie de las imágenes (al cerrar sesión o en la pantalla de acceso). */
export function closeMediaSession() {
  return closeMediaSessionRequest();
}

/**
 * Para /app: espera a saber si hay sesión. Sin sesión redirige al acceso y
 * devuelve null. Con sesión devuelve { user, signOut }.
 * En desarrollo sin Firebase devuelve { user: null } y se entra sin acceso.
 */
export async function requireSession() {
  let firebase;
  try {
    firebase = await initFirebase();
  } catch (error) {
    // El acceso sabe enseñar el error; aquí no hay dónde
    console.error('[firebase]', error);
    window.location.replace(LOGIN_PATH);
    return null;
  }
  if (!firebase.enabled) return { user: null, signOut: null };

  const user = firebase.auth.currentUser;
  if (!user) {
    window.location.replace(LOGIN_PATH);
    return null;
  }

  bindSession(firebase, user);
  await openMediaSession(firebase, user);

  // Si la sesión se cierra (en otra pestaña o al caducar), fuera de la app
  firebase.sdk.onAuthStateChanged(firebase.auth, (next) => {
    if (!next || next.uid !== user.uid) window.location.replace(LOGIN_PATH);
  });

  return {
    user,
    signOut: async () => {
      await closeMediaSession();
      return firebase.sdk.signOut(firebase.auth);
    }
  };
}

/** Texto para la interfaz a partir de un error de Firebase Auth. */
export function describeAuthError(error) {
  const code = error?.code || '';
  const messages = {
    'auth/invalid-credential': 'Wrong email or password.',
    'auth/invalid-login-credentials': 'Wrong email or password.',
    'auth/wrong-password': 'Wrong email or password.',
    'auth/user-not-found': 'Wrong email or password.',
    'auth/invalid-email': 'That email address is not valid.',
    'auth/missing-password': 'Enter your password.',
    'auth/user-disabled': 'This account has been disabled.',
    'auth/too-many-requests': 'Too many attempts. Wait a moment and try again.',
    'auth/network-request-failed': 'No connection with Firebase. Check your network.',
    'auth/popup-closed-by-user': 'The Google window was closed before finishing.',
    'auth/cancelled-popup-request': 'The Google window was closed before finishing.',
    'auth/popup-blocked': 'The browser blocked the Google window. Allow pop-ups for this site.',
    'auth/operation-not-allowed': 'This sign-in method is not available.',
    'auth/unauthorized-domain': 'Sign-in is not available on this address.'
  };
  if (messages[code]) return messages[code];
  // Configuración del proyecto mal puesta: el detalle no es para el usuario
  if (/api-key|configuration|internal-error|invalid-tenant|app-not-authorized/.test(code)) {
    return 'Sign-in is not available right now. Try again later or contact the administrator.';
  }
  return 'Sign-in failed. Try again in a moment.';
}
