import { registerDocument } from './core/documents.js';
import { loadWorkspace, flushAutosave } from './core/workspace.js';
import { dirtyKinds } from './core/documents.js';
import { requireSession } from './core/firebase.js';
import { setLoadingStep, hideLoading, showLoadingError } from './core/loading.js';
import { loadProviderPlugins } from './core/plugins.js';
import { onUnauthorized } from './core/requests.js';
import { notify } from './core/dom.js';
import { registerTool, startShell, syncProjectName } from './shell/shell.js';

import { siteDocument } from './tools/pages/siteDocument.js';
import { bodyDocument } from './tools/appearance/bodyDocument.js';
import { headerDocument } from './tools/header/headerDocument.js';
import { customDocument } from './tools/custom/customDocument.js';
import { createPluginDocument, createPluginTool } from './tools/plugin/index.js';

import { homeTool } from './tools/home/index.js';
import { pagesTool } from './tools/pages/index.js';
import { appearanceTool } from './tools/appearance/index.js';
import { headerTool } from './tools/header/index.js';
import { customTool } from './tools/custom/index.js';
import { uploadsTool } from './tools/uploads/index.js';

/**
 * Punto de entrada: declara qué documentos existen, pregunta al proveedor
 * externo qué utilidades añade, carga el proyecto y arranca el armazón.
 *
 * Añadir una herramienta propia son tres líneas aquí (registrar su documento,
 * importarla y registrarla). Las que llegan de fuera no necesitan ninguna: el
 * proveedor las describe y se montan solas.
 *
 * SESIÓN: esta página (/app) solo arranca con una sesión de Firebase abierta.
 * requireSession() (core/firebase.js) la comprueba antes que nada: sin sesión
 * vuelve al acceso (/), y con sesión hace que cada petición lleve
 * Authorization: Bearer <idToken>, que el servidor reenvía a la Cloud Function.
 * En desarrollo sin Firebase (archivos locales) se entra sin acceso.
 */
registerDocument(siteDocument);
registerDocument(bodyDocument);
registerDocument(headerDocument);
registerDocument(customDocument);

/** Usuario y botón de salir en el menú lateral. */
function showSession(session) {
  const box = document.getElementById('shell-session');
  if (!box || !session.user) return;

  document.getElementById('shell-user').textContent = session.user.email || session.user.displayName || 'Signed in';
  document.getElementById('shell-signout').addEventListener('click', async () => {
    flushAutosave();
    const pending = dirtyKinds();
    if (pending.length && !window.confirm(`Unsaved changes in ${pending.join(', ')} stay only in this browser. Sign out anyway?`)) return;
    // onAuthStateChanged (core/firebase.js) se encarga de volver al acceso
    await session.signOut();
  });
  box.hidden = false;
}

/**
 * Arranque. La pantalla de carga (index.html) está visible desde el principio
 * y va contando el paso en curso; se retira cuando el armazón ya está pintado.
 */
async function bootstrap() {
  // 0. Sin sesión no se carga nada: requireSession() ya ha redirigido al acceso
  setLoadingStep('Checking your session…');
  const session = await requireSession();
  if (!session) return;
  showSession(session);

  // Si la sesión ya no vale (ni con un token nuevo), se avisa y se vuelve al
  // acceso: onAuthStateChanged (core/firebase.js) hace la redirección
  let leaving = false;
  onUnauthorized((detail) => {
    if (leaving) return;
    leaving = true;
    notify(detail.error, 'error');
    flushAutosave();
    if (session.signOut) setTimeout(() => session.signOut(), 1200);
    else leaving = false;
  });

  // 1. Utilidades del proveedor. Sus documentos tienen que estar registrados
  //    antes de cargar el proyecto, para que sus respuestas se carguen también.
  setLoadingStep('Loading extra utilities…');
  const provider = await loadProviderPlugins();
  provider.plugins.forEach((plugin) => {
    if (plugin.saves) registerDocument(createPluginDocument(plugin));
  });

  // 2. El proyecto, del servidor o de la copia local
  setLoadingStep('Loading your project…');
  const result = await loadWorkspace();

  // 3. Herramientas propias y, al final, las del proveedor
  setLoadingStep('Getting the studio ready…');
  registerTool(homeTool);
  registerTool(pagesTool);
  registerTool(appearanceTool);
  registerTool(headerTool);
  registerTool(customTool);
  registerTool(uploadsTool);
  provider.plugins.forEach((plugin) => registerTool(createPluginTool(plugin)));

  startShell({ initialTool: 'home' });
  syncProjectName();
  hideLoading();

  if (!result.serverReachable) {
    notify('The server is not responding: working from the local copy. Saving will fail until it is back.', 'warning');
  } else if (result.source === 'server') {
    notify(`Project loaded from the server (${result.loaded.join(', ')}).`, 'success');
  } else if (result.source === 'autosave') {
    notify('Nothing saved on the server yet: your local copy was restored. Save each tool to write it.', 'warning');
  }

  if (provider.error) {
    notify(`Extra utilities could not be loaded: ${provider.error}`, 'warning');
  } else if (provider.plugins.length) {
    notify(`${provider.plugins.length} utility(ies) added by the provider.`, 'info');
  }

  [...result.warnings, ...(provider.warnings || [])].slice(0, 3).forEach((warning) => notify(warning, 'warning'));
  if (result.warnings.length) console.info('[workspace] Load notes:', result.warnings);

  window.addEventListener('pagehide', flushAutosave);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushAutosave();
  });
}

document.addEventListener('DOMContentLoaded', () => {
  bootstrap().catch((error) => {
    // El detalle, solo en la consola
    console.error('[bootstrap]', error);
    showLoadingError('The studio could not start. Try again in a moment.');
  });
});
