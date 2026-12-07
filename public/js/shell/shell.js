import { el, notify } from '../core/dom.js';
import { isDirty, onDirtyChange } from '../core/documents.js';
import { state } from '../core/store.js';

/**
 * Armazón de la aplicación: menú lateral, título de la herramienta activa y
 * botón de guardado.
 *
 * Cada herramienta se registra con un contrato mínimo:
 *   { id, label, title, description, documentKind, saveLabel,
 *     mount(container, { navigate }), activate(), deactivate?(), save?(), undo?() }
 *
 * El armazón no conoce el contenido de ninguna: solo las monta, les pide
 * guardar y marca si su documento tiene cambios pendientes. Las herramientas
 * de header y footer entrarán aquí sin tocar nada más.
 */
const MENU_HIDDEN_KEY = 'dom-css-studio.menu-hidden';

const tools = [];
const mounted = new Set();
const navButtons = new Map();

let activeId = null;
let ui = {};

export function registerTool(tool) {
  tools.push(tool);
}

export function getActiveTool() {
  return tools.find((tool) => tool.id === activeId) || null;
}

function toolContainer(tool) {
  let container = document.getElementById(`tool-${tool.id}`);
  if (!container) {
    container = el('div', { id: `tool-${tool.id}`, className: 'tool-pane', hidden: true });
    ui.toolRoot.appendChild(container);
  }
  return container;
}

export function navigate(id) {
  const tool = tools.find((t) => t.id === id);
  if (!tool || tool.id === activeId) {
    if (tool) syncTopbar();
    return;
  }

  const previous = getActiveTool();
  if (previous) {
    previous.deactivate?.();
    toolContainer(previous).hidden = true;
    navButtons.get(previous.id)?.classList.remove('is-active');
  }

  activeId = tool.id;
  const container = toolContainer(tool);
  container.hidden = false;
  navButtons.get(tool.id)?.classList.add('is-active');

  if (!mounted.has(tool.id)) {
    tool.mount(container, { navigate });
    mounted.add(tool.id);
  } else {
    tool.activate?.();
  }

  if (window.location.hash !== `#/${tool.id}`) {
    window.history.replaceState(null, '', `#/${tool.id}`);
  }
  syncTopbar();
}

/* ---------- barra superior ---------- */

function syncTopbar() {
  const tool = getActiveTool();
  if (!tool) return;

  ui.toolLabel.textContent = tool.title || tool.label;
  ui.toolDesc.textContent = tool.description || '';

  const canSave = typeof tool.save === 'function';
  ui.save.hidden = !canSave;
  ui.save.textContent = tool.saveLabel || 'Save';
  ui.save.title = canSave && tool.documentKind
    ? `Write ${tool.documentKind}.json on the server (Ctrl+S)`
    : '';

  const dirty = Boolean(tool.documentKind && isDirty(tool.documentKind));
  ui.dirty.hidden = !dirty;
  ui.save.classList.toggle('is-dirty', dirty);
}

function syncNavDots() {
  tools.forEach((tool) => {
    const button = navButtons.get(tool.id);
    if (!button) return;
    const dirty = Boolean(tool.documentKind && isDirty(tool.documentKind));
    button.classList.toggle('has-changes', dirty);
    button.title = dirty ? `${tool.label} · unsaved changes` : tool.label;
  });
  syncTopbar();
}

export function syncProjectName() {
  if (ui.projectName) ui.projectName.textContent = state.projectName || 'Untitled project';
}

async function saveActiveTool() {
  const tool = getActiveTool();
  if (typeof tool?.save !== 'function') return;

  ui.save.disabled = true;
  const label = ui.save.textContent;
  ui.save.textContent = 'Saving…';
  try {
    await tool.save();
  } finally {
    ui.save.disabled = false;
    ui.save.textContent = label;
    syncNavDots();
  }
}

/* ---------- menú lateral ---------- */

function readMenuHidden() {
  try {
    return localStorage.getItem(MENU_HIDDEN_KEY) === '1';
  } catch {
    return false;
  }
}

function initMenuToggle() {
  const shell = document.querySelector('.app-shell');
  const button = ui.menuToggle;
  if (!shell || !button) return;

  let hidden = readMenuHidden();

  const sync = () => {
    shell.classList.toggle('menu-hidden', hidden);
    button.textContent = hidden ? 'Menu: Show' : 'Menu: Hide';
    button.setAttribute('aria-expanded', String(!hidden));
    button.title = hidden ? 'Show the tools menu' : 'Hide the tools menu';
  };

  button.addEventListener('click', () => {
    hidden = !hidden;
    try {
      localStorage.setItem(MENU_HIDDEN_KEY, hidden ? '1' : '0');
    } catch {
      /* almacenamiento no disponible */
    }
    sync();
  });

  sync();
}

/* ---------- atajos ---------- */

const TEXT_INPUT_TYPES = new Set(['text', 'search', 'email', 'url', 'tel', 'password', 'number', '']);

function isTextEntry(target) {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target.tagName === 'TEXTAREA') return true;
  if (target.tagName === 'INPUT') return TEXT_INPUT_TYPES.has((target.getAttribute('type') || 'text').toLowerCase());
  return false;
}

function handleShortcuts(event) {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
  const key = event.key.toLowerCase();
  const tool = getActiveTool();

  if (key === 's') {
    event.preventDefault();
    if (typeof tool?.save === 'function') saveActiveTool();
    else notify('This tool has nothing to save.', 'info');
    return;
  }

  if (key === 'z' && !event.shiftKey) {
    if (isTextEntry(event.target) || document.querySelector('dialog[open]')) return;
    if (typeof tool?.undo !== 'function') return;
    event.preventDefault();
    tool.undo();
  }
}

/* ---------- arranque ---------- */

export function startShell({ initialTool = 'home' } = {}) {
  ui = {
    nav: document.getElementById('shell-nav'),
    toolRoot: document.getElementById('tool-root'),
    toolLabel: document.getElementById('shell-tool-label'),
    toolDesc: document.getElementById('shell-tool-desc'),
    save: document.getElementById('shell-save'),
    dirty: document.getElementById('shell-dirty'),
    menuToggle: document.getElementById('shell-menu-toggle'),
    projectName: document.getElementById('shell-project-name')
  };

  let providerGroupAdded = false;
  tools.forEach((tool) => {
    // Las utilidades que llegan de fuera van agrupadas al final
    if (tool.group === 'provider' && !providerGroupAdded) {
      providerGroupAdded = true;
      ui.nav.appendChild(el('span', { className: 'shell-nav-group', text: 'From the provider' }));
    }

    const button = el('button', {
      type: 'button',
      className: `shell-nav-item${tool.group === 'provider' ? ' is-provided' : ''}`,
      onclick: () => navigate(tool.id)
    }, [
      el('span', { className: 'shell-nav-label', text: tool.label }),
      el('span', { className: 'shell-nav-dot', 'aria-hidden': 'true' })
    ]);
    navButtons.set(tool.id, button);
    ui.nav.appendChild(button);
  });

  initMenuToggle();
  ui.save.addEventListener('click', saveActiveTool);
  document.addEventListener('keydown', handleShortcuts);
  document.addEventListener('dcs:project-name', syncProjectName);
  document.addEventListener('dcs:navigate', (event) => {
    const id = event.detail?.tool;
    if (id) navigate(id);
  });
  window.addEventListener('hashchange', () => {
    const id = window.location.hash.replace('#/', '');
    if (id && id !== activeId) navigate(id);
  });

  onDirtyChange(syncNavDots);
  syncProjectName();

  const fromHash = window.location.hash.replace('#/', '');
  navigate(tools.some((t) => t.id === fromHash) ? fromHash : initialTool);
}
