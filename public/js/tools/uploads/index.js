import { el, clear, notify, formatBytes, formatSince } from '../../core/dom.js';
import {
  refreshUploads,
  uploadedFiles,
  uploadsState,
  uploadFile,
  deleteUpload,
  storageUsage
} from '../../core/uploads.js';

/**
 * Herramienta Uploads: los archivos del proyecto (imágenes, sobre todo).
 *
 * No tiene documento JSON: su estado es la propia carpeta del servidor, que se
 * lee al abrirla. Lo que se sube queda servido en /uploads/<nombre>, así que
 * cualquier herramienta puede referenciarlo con esa URL.
 */
const ACCEPTED = '.png,.jpg,.jpeg,.gif,.webp,.avif,.svg,.ico,.pdf,.woff,.woff2,.txt,.json,.csv';

let root = null;
let loading = false;
let busy = '';

/**
 * Se queda con los archivos del <input> y lo deja listo para volver a usarlo.
 * El orden importa: `input.files` es una lista viva, así que vaciar el campo
 * antes de copiarla deja cero archivos (y no se subía nada).
 */
export function takeFiles(input) {
  const files = [...(input?.files || [])];
  if (input) input.value = '';
  return files;
}

async function sendFiles(fileList) {
  const files = [...(fileList || [])];
  if (files.length === 0) return;

  let uploaded = 0;
  const failures = [];

  for (const file of files) {
    busy = `Uploading ${file.name}…`;
    render();
    const result = await uploadFile(file);
    if (result.error) failures.push(`${file.name}: ${result.error}`);
    else uploaded += 1;
  }

  busy = '';
  render();

  if (uploaded) notify(`${uploaded} file(s) uploaded.`, 'success');
  failures.forEach((message) => notify(message, 'error'));
}

function renderDropZone(container) {
  const input = el('input', { type: 'file', multiple: true, accept: ACCEPTED, hidden: true });
  input.addEventListener('change', () => sendFiles(takeFiles(input)));

  const zone = el('div', { className: 'upload-dropzone' }, [
    el('p', { className: 'upload-dropzone-title', text: 'Drop files here' }),
    el('p', { className: 'special-hint', text: `Images, fonts, PDFs or data files, up to ${formatBytes(storageUsage().maxFileBytes)} each.` }),
    el('button', {
      type: 'button',
      className: 'btn btn-primary',
      text: 'Choose files',
      disabled: Boolean(busy),
      onclick: () => input.click()
    }),
    input
  ]);

  ['dragenter', 'dragover'].forEach((type) => zone.addEventListener(type, (event) => {
    event.preventDefault();
    zone.classList.add('is-over');
  }));
  ['dragleave', 'dragend'].forEach((type) => zone.addEventListener(type, () => zone.classList.remove('is-over')));
  zone.addEventListener('drop', (event) => {
    event.preventDefault();
    zone.classList.remove('is-over');
    if (event.dataTransfer?.files?.length) sendFiles(event.dataTransfer.files);
  });

  container.appendChild(zone);
  renderUsage(container);
  if (busy) container.appendChild(el('p', { className: 'save-status', text: busy }));
}

/** Espacio usado de la cuota del usuario (solo con Firebase Storage). */
function renderUsage(container) {
  const { quotaBytes, usedBytes } = storageUsage();
  if (!quotaBytes || usedBytes === null) return;

  const ratio = Math.min(1, usedBytes / quotaBytes);
  const tone = ratio >= 0.95 ? 'is-full' : ratio >= 0.8 ? 'is-high' : '';
  container.appendChild(el('div', { className: `storage-usage ${tone}` }, [
    el('div', {
      className: 'storage-usage-bar',
      role: 'meter',
      'aria-valuemin': '0',
      'aria-valuemax': String(quotaBytes),
      'aria-valuenow': String(usedBytes),
      'aria-label': 'Storage used'
    }, [el('span', { style: `width: ${(ratio * 100).toFixed(1)}%` })]),
    el('p', {
      className: 'special-hint',
      text: `${formatBytes(usedBytes)} of ${formatBytes(quotaBytes)} used across all your projects` +
        (tone ? ` · ${formatBytes(Math.max(0, quotaBytes - usedBytes))} left.` : '.')
    })
  ]));
}

function fileCard(file) {
  const preview = file.isImage
    ? el('img', { className: 'upload-thumb', src: file.url, alt: file.name, loading: 'lazy' })
    : el('span', { className: 'upload-thumb is-file', text: file.name.split('.').pop().toUpperCase() });

  return el('div', { className: 'upload-card' }, [
    preview,
    el('div', { className: 'upload-card-body' }, [
      el('span', { className: 'upload-card-name', text: file.name, title: file.name }),
      el('span', { className: 'upload-card-meta', text: `${formatBytes(file.bytes)} · ${formatSince(file.modifiedAt)}` }),
      file.isEdited
        ? el('span', { className: 'upload-card-badge', text: `edited version of ${file.editedFrom}` })
        : null,
      el('code', { className: 'upload-card-url', text: file.url })
    ]),
    el('div', { className: 'upload-card-actions' }, [
      el('button', {
        type: 'button',
        className: 'btn-mini',
        text: 'Copy URL',
        onclick: async () => {
          try {
            await navigator.clipboard.writeText(file.url);
            notify('URL copied to the clipboard.', 'success');
          } catch {
            notify('The URL could not be copied.', 'warning');
          }
        }
      }),
      el('button', {
        type: 'button',
        className: 'btn-mini is-danger',
        text: 'Delete',
        onclick: async () => {
          if (!window.confirm(`Delete ${file.name}? Anything using it will lose the image.`)) return;
          const result = await deleteUpload(file.name);
          if (result.error) notify(result.error, 'error');
          else notify(`${file.name} deleted.`, 'warning');
          render();
        }
      })
    ])
  ]);
}

function renderList(container) {
  const files = uploadedFiles();
  const state = uploadsState();

  container.appendChild(el('div', { className: 'tool-panel-head' }, [
    el('h2', { text: `Files (${files.length})` }),
    el('button', {
      type: 'button',
      className: 'btn btn-secondary',
      text: loading ? 'Reading…' : 'Refresh',
      disabled: loading,
      onclick: () => refresh()
    })
  ]));

  if (state.error) {
    container.appendChild(el('p', { className: 'doc-error', text: `The files could not be read: ${state.error}` }));
    return;
  }

  if (files.length === 0) {
    container.append(
      el('p', { className: 'upload-empty', text: 'No files uploaded yet.' }),
      el('p', { className: 'special-hint', text: 'Drop a file above, or use the Choose files button. Once uploaded you can pick it from Appearance and Header without typing a URL.' })
    );
    return;
  }

  const grid = el('div', { className: 'upload-grid' });
  files.forEach((file) => grid.appendChild(fileCard(file)));
  container.appendChild(grid);
  container.appendChild(el('p', {
    className: 'special-hint',
    text: 'Edited versions are kept next to their original: each new edit replaces the previous one.'
  }));
}

function render() {
  if (!root) return;
  clear(root);

  const intro = el('section', { className: 'tool-panel' });
  renderDropZone(intro);

  const list = el('section', { className: 'tool-panel' });
  renderList(list);

  root.append(intro, list);
}

async function refresh() {
  loading = true;
  render();
  const state = await refreshUploads();
  loading = false;
  render();
  if (state.error) notify(`The uploaded files could not be read: ${state.error}`, 'warning');
}

export const uploadsTool = {
  id: 'uploads',
  label: 'Uploads',
  title: 'Uploads',
  description: 'The files of the project. Anything uploaded here can be picked from Appearance, Header and Custom HTML.',
  documentKind: null,

  mount(container) {
    root = el('div', { className: 'tool-uploads' });
    container.appendChild(root);
    render();
    refresh();
  },

  activate() {
    render();
    refresh();
  }
};
