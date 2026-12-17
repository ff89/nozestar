/**
 * Pantalla de carga (#app-loading), compartida por el acceso y la aplicación.
 *
 * El marcado está en login.html e index.html, visible desde el principio, así
 * que no hay parpadeo mientras llegan los scripts. Aquí solo se cambia el
 * texto del paso en curso, se oculta con un fundido o se muestra un error con
 * un botón para reintentar.
 */
const node = () => document.getElementById('app-loading');
const text = () => document.getElementById('app-loading-text');

let hideTimer = null;

/** Muestra la pantalla (si estaba oculta) con el texto del paso actual. */
export function showLoading(message) {
  const overlay = node();
  if (!overlay) return;
  clearTimeout(hideTimer);
  overlay.classList.remove('is-error', 'is-leaving');
  overlay.querySelector('.app-loading-retry')?.remove();
  overlay.hidden = false;
  overlay.setAttribute('aria-busy', 'true');
  if (message && text()) text().textContent = message;
}

/** Cambia el texto sin tocar nada más. */
export function setLoadingStep(message) {
  if (text()) text().textContent = message;
}

/** Fundido y fuera. */
export function hideLoading() {
  const overlay = node();
  if (!overlay || overlay.hidden) return;
  overlay.setAttribute('aria-busy', 'false');
  overlay.classList.add('is-leaving');
  hideTimer = setTimeout(() => {
    overlay.hidden = true;
    overlay.classList.remove('is-leaving');
  }, 260);
}

/** Error que impide seguir: se queda en pantalla con un botón de reintento. */
export function showLoadingError(message, { retryLabel = 'Try again', onRetry = () => window.location.reload() } = {}) {
  const overlay = node();
  if (!overlay) return;
  showLoading(message);
  overlay.classList.add('is-error');
  overlay.setAttribute('aria-busy', 'false');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'app-loading-retry';
  button.textContent = retryLabel;
  button.addEventListener('click', onRetry);
  overlay.querySelector('.app-loading-box').appendChild(button);
}
