import {
  state,
  createPage,
  deletePage,
  updatePageMeta,
  selectPage,
  setProjectName,
  pageStats,
  findPageById
} from '../../core/store.js';
import { markDirty } from '../../core/documents.js';
import { saveWorkspaceDocument, scheduleAutosave } from '../../core/workspace.js';
import { el, clear, notify, openPrompt } from '../../core/dom.js';
import { PAGE_LINK_PATTERN } from '../../core/specialElements.js';
import { siteDocument } from './siteDocument.js';

/**
 * Herramienta Pages: crear, eliminar y describir las páginas del proyecto.
 *
 * Es la dueña de site.json. No toca el contenido de las páginas (eso es de
 * Appearance), pero al crear o eliminar una también cambia qué cuerpos existen,
 * así que marca los dos documentos como pendientes de guardar.
 */
let root = null;
let goToTool = () => {};

function markPagesChanged({ alsoBody = false } = {}) {
  markDirty('site');
  if (alsoBody) markDirty('body');
  scheduleAutosave();
}

/* ---------- lista ---------- */

function renderList(container) {
  const list = el('div', { className: 'pages-list-items' });

  state.pages.forEach((page, index) => {
    const stats = pageStats(page);
    const isActive = page.id === state.selectedPageId;
    const item = el('button', {
      type: 'button',
      className: `page-item${isActive ? ' is-active' : ''}`,
      onclick: () => {
        selectPage(page.id);
        render();
      }
    }, [
      el('span', { className: 'page-item-name', text: page.name }),
      el('span', { className: 'page-item-slug', text: PAGE_LINK_PATTERN.replace('{slug}', page.slug) }),
      el('span', {
        className: 'page-item-meta',
        text: stats.isEmpty
          ? 'empty body'
          : `${stats.elements} element${stats.elements === 1 ? '' : 's'}${stats.behaviors ? ` · ${stats.behaviors} behavior${stats.behaviors === 1 ? '' : 's'}` : ''}`
      }),
      index === 0 ? el('span', { className: 'page-item-badge', text: 'first' }) : null
    ]);
    list.appendChild(item);
  });

  container.append(
    el('div', { className: 'pages-list-header' }, [
      el('h2', { text: `Pages (${state.pages.length})` }),
      el('button', { type: 'button', className: 'btn btn-primary', text: '+ New page', onclick: createPageFlow })
    ]),
    list
  );
}

async function createPageFlow() {
  const values = await openPrompt({
    title: 'New page',
    confirmLabel: 'Create page',
    fields: [
      { key: 'name', label: 'Page name', placeholder: 'e.g. About us', required: true, hint: 'Shown in the editor and in the page list.' },
      { key: 'slug', label: 'Identifier (slug) — optional', placeholder: 'about-us', hint: 'Used for links and file names. Derived from the name when left empty.' }
    ]
  });
  if (!values) return;

  const page = createPage(values.name);
  if (values.slug) updatePageMeta(page.id, { slug: values.slug });
  markPagesChanged({ alsoBody: true });
  render();
  notify(`Page "${page.name}" created. Its body is empty: open Appearance to build it.`, 'success');
}

/* ---------- detalle ---------- */

function field({ id, label, value, hint, onCommit, multiline = false }) {
  const input = multiline
    ? el('textarea', { id, rows: '3', spellcheck: 'false' })
    : el('input', { type: 'text', id, spellcheck: 'false' });
  input.value = value || '';
  input.addEventListener('change', () => onCommit(input.value));
  return el('div', { className: 'control-row' }, [
    el('label', { for: id, text: label }),
    input,
    hint ? el('p', { className: 'special-hint', text: hint }) : null
  ]);
}

function renderDetail(container) {
  const page = findPageById(state.selectedPageId) || state.pages[0];
  if (!page) return;

  const stats = pageStats(page);
  const canDelete = state.pages.length > 1;

  container.append(
    el('div', { className: 'pages-detail-header' }, [
      el('h2', { text: page.name }),
      el('span', { className: 'pages-detail-file', text: PAGE_LINK_PATTERN.replace('{slug}', page.slug) })
    ]),

    field({
      id: 'page-name',
      label: 'Page name',
      value: page.name,
      onCommit: (v) => {
        if (!v.trim()) { render(); return; }
        updatePageMeta(page.id, { name: v });
        markPagesChanged();
        render();
      }
    }),

    field({
      id: 'page-slug',
      label: 'Identifier (slug)',
      value: page.slug,
      hint: `Links between pages use it: ${PAGE_LINK_PATTERN.replace('{slug}', page.slug)}. It is made unique automatically.`,
      onCommit: (v) => {
        updatePageMeta(page.id, { slug: v });
        markPagesChanged();
        render();
      }
    }),

    field({
      id: 'page-title',
      label: 'Browser title (optional)',
      value: page.title,
      hint: 'What the <title> tag will say. The page name is used when empty.',
      onCommit: (v) => { updatePageMeta(page.id, { title: v }); markPagesChanged(); }
    }),

    field({
      id: 'page-description',
      label: 'Description (optional)',
      value: page.description,
      multiline: true,
      hint: 'Short summary for the meta description.',
      onCommit: (v) => { updatePageMeta(page.id, { description: v }); markPagesChanged(); }
    }),

    el('div', { className: 'pages-detail-body' }, [
      el('h3', { text: 'Body' }),
      el('p', {
        className: 'special-hint',
        text: stats.isEmpty
          ? 'This page has no content yet.'
          : `${stats.elements} element${stats.elements === 1 ? '' : 's'} and ${stats.behaviors} behavior${stats.behaviors === 1 ? '' : 's'}, saved in body.json.`
      }),
      el('button', {
        type: 'button',
        className: 'btn btn-secondary',
        text: 'Edit this body in Appearance',
        onclick: () => { selectPage(page.id); goToTool('appearance'); }
      })
    ]),

    el('div', { className: 'pages-detail-danger' }, [
      el('button', {
        type: 'button',
        className: 'btn btn-secondary btn-danger',
        text: 'Delete this page',
        disabled: !canDelete,
        title: canDelete ? '' : 'The project needs at least one page',
        onclick: () => {
          if (!window.confirm(`Delete the page "${page.name}" and its body? This cannot be undone here.`)) return;
          const result = deletePage(page.id);
          if (result.error) { notify(result.error, 'warning'); return; }
          markPagesChanged({ alsoBody: true });
          render();
          notify(`Page "${page.name}" deleted. Save Pages and Appearance to apply it.`, 'warning');
        }
      })
    ])
  );
}

/* ---------- herramienta ---------- */

function render() {
  if (!root) return;
  clear(root);

  const projectRow = field({
    id: 'project-name',
    label: 'Project name',
    value: state.projectName,
    hint: 'Shown in the sidebar and stored in site.json.',
    onCommit: (v) => {
      setProjectName(v);
      markPagesChanged();
      document.dispatchEvent(new CustomEvent('dcs:project-name'));
      render();
    }
  });

  const list = el('aside', { className: 'pages-list' });
  const detail = el('section', { className: 'pages-detail' });
  renderList(list);
  renderDetail(detail);

  root.append(
    el('section', { className: 'tool-panel' }, [projectRow]),
    el('div', { className: 'pages-layout' }, [list, detail])
  );
}

export const pagesTool = {
  id: 'pages',
  label: 'Pages',
  title: 'Pages',
  description: 'Create, describe and remove the pages of the project. Saved in site.json.',
  documentKind: 'site',
  saveLabel: 'Save',
  document: siteDocument,

  mount(container, { navigate } = {}) {
    root = el('div', { className: 'tool-pages' });
    container.appendChild(root);
    if (navigate) goToTool = navigate;
    render();
  },

  activate() {
    render();
  },

  async save() {
    const result = await saveWorkspaceDocument('site');
    if (result.error) {
      notify(`Could not save the pages: ${result.error}`, 'error');
      return result;
    }
    notify('Pages saved.', 'success');
    render();
    return result;
  }
};
