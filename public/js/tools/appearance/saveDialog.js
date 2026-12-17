import { buildProjectDocument } from './bodyDocument.js';
import { saveWorkspaceDocument } from '../../core/workspace.js';
import { markDirty } from '../../core/documents.js';
import { notify } from '../../core/dom.js';

/**
 * Panel de revisión y guardado de body.json.
 *
 * Muestra el resumen, las clases en desuso, los avisos de buenas prácticas y el
 * CSS compilado. Dónde se guarda es cosa del servidor: aquí no se enseña ninguna
 * ruta. El nombre del proyecto tampoco se edita aquí (es dato de la herramienta
 * Pages).
 */
let dialog = null;
let currentState = null;
let hooks = {};
let lastBuild = null;
let isSaving = false;

function h(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  Object.entries(attrs).forEach(([key, value]) => {
    if (value === undefined || value === null || value === false) return;
    if (key === 'className') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? '' : value);
  });
  (Array.isArray(children) ? children : [children]).forEach((child) => {
    if (child === null || child === undefined || child === false) return;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  });
  return node;
}

function ensureDialog() {
  if (dialog) return dialog;
  dialog = h('dialog', { id: 'save-dialog', className: 'save-dialog', 'aria-labelledby': 'save-dialog-title' });
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  document.body.appendChild(dialog);
  return dialog;
}

async function copyText(content) {
  try {
    await navigator.clipboard.writeText(content);
    return true;
  } catch {
    const area = h('textarea', { 'aria-hidden': 'true', style: 'position:fixed;opacity:0' });
    area.value = content;
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  }
}

function stat(label, value, detail) {
  return h('div', { className: 'save-stat' }, [
    h('span', { className: 'save-stat-value', text: String(value) }),
    h('span', { className: 'save-stat-label', text: label }),
    detail ? h('span', { className: 'save-stat-detail', text: detail }) : null
  ]);
}

function render(initialStatus = '') {
  lastBuild = buildProjectDocument(currentState);
  const { document: doc, report } = lastBuild;
  const css = doc.css || '';

  dialog.innerHTML = '';

  const status = h('p', { className: 'save-status', role: 'status', 'aria-live': 'polite' });
  const flash = (text) => {
    status.textContent = text;
    setTimeout(() => { if (status.textContent === text) status.textContent = ''; }, 4000);
  };
  if (initialStatus) setTimeout(() => flash(initialStatus), 0);

  // Cabecera
  dialog.appendChild(h('header', { className: 'save-header' }, [
    h('h2', { id: 'save-dialog-title', text: 'Save appearance' }),
    h('button', { type: 'button', className: 'btn-mini', text: 'Close', onclick: () => dialog.close() })
  ]));

  const body = h('div', { className: 'save-body' });

  body.appendChild(h('p', {
    className: 'special-hint',
    text: `Project "${doc.project.name}" · review what is about to be saved.`
  }));

  // Resumen
  body.appendChild(h('div', { className: 'save-stats' }, [
    stat('pages', report.stats.pages),
    stat('elements', report.stats.nodes),
    stat('classes', report.stats.classes, report.removedClasses.length ? `${report.removedClasses.length} unused left out` : ''),
    stat('behaviors', report.stats.behaviors),
    stat('optimized declarations', report.optimizedDeclarations)
  ]));

  // Depuración
  if (report.removedClasses.length) {
    const list = h('div', { className: 'save-chips' });
    report.removedClasses.forEach((cls) => list.appendChild(h('code', { text: `.${cls}` })));
    body.appendChild(h('section', { className: 'save-section' }, [
      h('h3', { text: 'Unused classes (left out of the file)' }),
      list,
      h('button', {
        type: 'button',
        className: 'btn-mini',
        text: 'Remove them from the editor too',
        onclick: () => {
          const names = lastBuild.purgedClassNames;
          names.forEach((name) => { delete currentState.classes[name]; });
          markDirty('body');
          hooks.onChange?.();
          render(`${names.length} unused class(es) removed from the editor.`);
        }
      })
    ]));
  }

  // Avisos
  const issues = [
    ...report.droppedBehaviors.map((d) => `${d.page}: behavior ${d.id} dropped (${d.reason})`),
    ...report.warnings.map((w) => `${w.page}${w.node ? ` · ${w.node}` : ''}: ${w.message}`)
  ];
  if (issues.length) {
    const list = h('ul', { className: 'save-warnings' });
    issues.slice(0, 15).forEach((text) => list.appendChild(h('li', { text })));
    if (issues.length > 15) list.appendChild(h('li', { text: `and ${issues.length - 15} more…` }));
    body.appendChild(h('section', { className: 'save-section' }, [
      h('h3', { text: `Good-practice review (${issues.length})` }),
      h('p', { className: 'special-hint', text: 'They do not block saving; worth a look before publishing.' }),
      list
    ]));
  } else {
    body.appendChild(h('p', { className: 'save-ok', text: 'No warnings: the structure passes the checks.' }));
  }

  // Vista previa del CSS compilado
  const preview = h('textarea', { className: 'save-preview is-single', readonly: true, spellcheck: 'false', 'aria-label': 'Compiled CSS' });
  preview.value = css;
  preview.placeholder = '/* No class rules yet */';
  body.appendChild(h('section', { className: 'save-section' }, [
    h('h3', { text: 'Compiled CSS' }),
    preview
  ]));

  dialog.appendChild(body);

  // Acciones
  const btnSave = h('button', { type: 'button', className: 'btn btn-primary', text: 'Save' });
  btnSave.addEventListener('click', async () => {
    if (isSaving) return;
    isSaving = true;
    btnSave.disabled = true;
    btnSave.textContent = 'Saving…';
    status.textContent = 'Saving…';

    const result = await saveWorkspaceDocument('body');

    isSaving = false;
    btnSave.disabled = false;
    btnSave.textContent = 'Save';

    if (result.error) {
      flash(`Could not save: ${result.error}`);
      notify(`Could not save the appearance: ${result.error}`, 'error');
      return;
    }
    flash('Saved.');
    notify('Appearance saved.', 'success');
  });

  dialog.appendChild(h('footer', { className: 'save-footer' }, [
    status,
    h('button', {
      type: 'button',
      className: 'btn btn-secondary',
      text: 'Copy CSS',
      onclick: async () => {
        const ok = await copyText(preview.value);
        flash(ok ? 'Compiled CSS copied to the clipboard.' : 'Could not copy.');
      }
    }),
    btnSave
  ]));
}

export function openSaveDialog(state, callbacks = {}) {
  currentState = state;
  hooks = callbacks;
  ensureDialog();
  render();
  if (!dialog.open) dialog.showModal();
}
