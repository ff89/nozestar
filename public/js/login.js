import { initFirebase, describeAuthError, closeMediaSession, APP_PATH } from './core/firebase.js';
import { showLoading, hideLoading, showLoadingError } from './core/loading.js';

/**
 * Pantalla de acceso (/).
 *
 *  · Con sesión ya abierta  -> directo a /app.
 *  · Sin sesión             -> email y contraseña, o Google.
 *  · Sin Firebase (solo en desarrollo con archivos locales) -> directo a /app.
 *
 * La pantalla de carga cubre la comprobación inicial de la sesión y, tras
 * acceder, el paso a /app (que la vuelve a mostrar igual mientras carga).
 *
 * Las cuentas se crean en la consola de Firebase (Authentication > Users): aquí
 * no hay registro. Los métodos usados (correo/contraseña y Google) tienen que
 * estar activados en Authentication > Sign-in method.
 */
const ui = {
  form: document.getElementById('login-form'),
  email: document.getElementById('login-email'),
  password: document.getElementById('login-password'),
  error: document.getElementById('login-error'),
  submit: document.getElementById('login-submit'),
  reset: document.getElementById('login-reset'),
  google: document.getElementById('login-google')
};

function goToApp() {
  showLoading('Opening the studio…');
  window.location.replace(APP_PATH);
}

function showMessage(text, tone = 'error') {
  ui.error.hidden = !text;
  ui.error.textContent = text || '';
  ui.error.classList.toggle('is-info', tone === 'info');
}

function setBusy(busy) {
  [ui.submit, ui.google, ui.reset, ui.email, ui.password].forEach((node) => { node.disabled = busy; });
  ui.submit.textContent = busy ? 'Signing in…' : 'Sign in';
}

async function attempt(action, loadingText = 'Signing in…') {
  showMessage('');
  setBusy(true);
  showLoading(loadingText);
  try {
    await action();
    goToApp();
  } catch (error) {
    console.warn('[login]', error);
    hideLoading();
    showMessage(describeAuthError(error));
    setBusy(false);
  }
}

async function start() {
  let firebase;
  try {
    firebase = await initFirebase();
  } catch (error) {
    showLoadingError(error.message);
    return;
  }

  // Desarrollo sin Firebase: no hay nada que pedir
  if (!firebase.enabled) {
    goToApp();
    return;
  }

  const { auth, sdk } = firebase;
  if (auth.currentUser) {
    goToApp();
    return;
  }

  // Sin sesión no debe quedar la cookie de las imágenes de una sesión anterior
  closeMediaSession();

  ui.form.hidden = false;
  hideLoading();
  ui.email.focus();

  ui.form.addEventListener('submit', (event) => {
    event.preventDefault();
    const email = ui.email.value.trim();
    const password = ui.password.value;
    if (!email || !password) {
      showMessage('Enter your email and password.');
      return;
    }
    attempt(() => sdk.signInWithEmailAndPassword(auth, email, password));
  });

  ui.google.addEventListener('click', () => {
    const provider = new sdk.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    attempt(() => sdk.signInWithPopup(auth, provider), 'Waiting for Google…');
  });

  ui.reset.addEventListener('click', async () => {
    const email = ui.email.value.trim();
    if (!email) {
      showMessage('Write your email above and press this link again.');
      ui.email.focus();
      return;
    }
    try {
      await sdk.sendPasswordResetEmail(auth, email);
      showMessage(`If ${email} has an account, a reset link is on its way.`, 'info');
    } catch (error) {
      showMessage(describeAuthError(error));
    }
  });
}

start();
