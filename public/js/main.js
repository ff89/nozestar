import { registerDocument } from './core/documents.js';
import { loadWorkspace, flushAutosave } from './core/workspace.js';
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
 * SESIÓN: la pantalla de acceso (que es ajena a este código) debe llamar una
 * vez a setTokenProvider() de core/auth.js para que las peticiones lleven el
 * token de Firebase:
 *
 *   import { setTokenProvider } from './core/auth.js';
 *   setTokenProvider(({ forceRefresh }) =>
 *     firebase.auth().currentUser?.getIdToken(forceRefresh));
 *
 * Sin eso la aplicación sigue funcionando contra el servidor de desarrollo;
 * en producción el servidor responderá 401 y se avisa al usuario.
 */
registerDocument(siteDocument);
registerDocument(bodyDocument);
registerDocument(headerDocument);
registerDocument(customDocument);

async function bootstrap() {
  // Si el servidor dice que la sesión no vale, el usuario tiene que saberlo
  onUnauthorized((detail) => notify(detail.error, 'error'));

  // 1. Utilidades del proveedor. Sus documentos tienen que estar registrados
  //    antes de cargar el proyecto, para que sus respuestas se carguen también.
  const provider = await loadProviderPlugins();
  provider.plugins.forEach((plugin) => {
    if (plugin.saves) registerDocument(createPluginDocument(plugin));
  });

  // 2. El proyecto, del servidor o de la copia local
  const result = await loadWorkspace();

  // 3. Herramientas propias y, al final, las del proveedor
  registerTool(homeTool);
  registerTool(pagesTool);
  registerTool(appearanceTool);
  registerTool(headerTool);
  registerTool(customTool);
  registerTool(uploadsTool);
  provider.plugins.forEach((plugin) => registerTool(createPluginTool(plugin)));

  startShell({ initialTool: 'home' });
  syncProjectName();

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

document.addEventListener('DOMContentLoaded', bootstrap);
