import { state, projectStats } from '../../core/store.js';
import { DOCUMENT_FILES, getDocumentDefs, isDirty, onDirtyChange, dirtyKinds } from '../../core/documents.js';
import { refreshServerDocuments, serverDocuments, flushAutosave, forgetProjectAutosave } from '../../core/workspace.js';
import { listProjects, createProjectRequest, renameProjectRequest, deleteProjectRequest } from '../../core/requests.js';
import { getActiveProjectId, setActiveProjectId } from '../../core/project.js';
import { pluginsState } from '../../core/plugins.js';
import { refreshUploads, uploadedFiles, uploadsState, storageUsage } from '../../core/uploads.js';
import { el, clear, notify, formatBytes, formatSince, openPrompt } from '../../core/dom.js';

/**
 * Herramienta Home: presentación y estado general.
 *
 * No tiene documento propio: lee los JSON disponibles en el servidor y los
 * compara con lo que hay en memoria para decir qué está guardado y qué no.
 */
let root = null;
let goToTool = () => {};
let loading = false;
let unsubscribeDirty = null;
let projectsInfo = { projects: [], backend: null, error: null, busy: false };

const TOOL_CARDS = [
  { id: 'pages', label: 'Pages', text: 'Create the pages, set their name and their identifier (slug).', document: DOCUMENT_FILES.site },
  { id: 'appearance', label: 'Appearance', text: 'Build the body of each page and the footer shared by all of them.', document: DOCUMENT_FILES.body },
  { id: 'header', label: 'Header', text: 'The header every page shares: logo, a short text and the links to your pages.', document: DOCUMENT_FILES.header },
  { id: 'custom', label: 'Custom HTML', text: 'Sections from an external provider: place them and tweak their texts, images and colors.', document: DOCUMENT_FILES.custom },
  { id: 'uploads', label: 'Uploads', text: 'The images and files of the project, ready to pick from the other tools.', document: 'no document' }
];

function statusRow({ label, fileName, fileInfo, dirty, available }) {
  const summary = fileInfo?.summary || {};
  const stats = summary.stats || {};
  const detail = [];

  if (fileInfo) {
    detail.push(`${formatBytes(fileInfo.bytes)} · saved ${formatSince(fileInfo.modifiedAt)}`);
    if (stats.pages !== undefined) detail.push(`${stats.pages} page(s)`);
    if (stats.nodes !== undefined) detail.push(`${stats.nodes} element(s)`);
    if (stats.classes !== undefined) detail.push(`${stats.classes} class(es)`);
    if (stats.behaviors !== undefined) detail.push(`${stats.behaviors} behavior(s)`);
  } else if (!available) {
    detail.push('Tool not built yet.');
  } else {
    detail.push('Not saved on the server yet.');
  }

  const stateLabel = !available ? 'planned' : dirty ? 'unsaved changes' : fileInfo ? 'saved' : 'missing';
  const stateClass = !available ? 'is-planned' : dirty ? 'is-dirty' : fileInfo ? 'is-saved' : 'is-missing';

  return el('li', { className: 'doc-row' }, [
    el('div', { className: 'doc-row-main' }, [
      el('span', { className: 'doc-row-label', text: label }),
      el('code', { className: 'doc-row-file', text: fileName })
    ]),
    el('span', { className: 'doc-row-detail', text: detail.join(' · ') }),
    el('span', { className: `doc-row-state ${stateClass}`, text: stateLabel })
  ]);
}

function renderDocuments(container) {
  const server = serverDocuments();
  const byKind = new Map((server.files || []).map((file) => [file.kind, file]));
  const list = el('ul', { className: 'doc-list' });

  getDocumentDefs().forEach((def) => {
    list.appendChild(statusRow({
      label: def.label,
      fileName: def.fileName || DOCUMENT_FILES[def.kind] || `${def.kind}.json`,
      fileInfo: byKind.get(def.kind),
      dirty: isDirty(def.kind),
      available: true
    }));
  });

  const head = el('div', { className: 'tool-panel-head' }, [
    el('h2', { text: 'Documents on the server' }),
    el('button', {
      type: 'button',
      className: 'btn btn-secondary',
      text: loading ? 'Reading…' : 'Refresh',
      disabled: loading,
      onclick: () => refresh()
    })
  ]);

  const foot = server.error
    ? el('p', { className: 'doc-error', text: `The server could not be read: ${server.error}` })
    : el('p', {
      className: 'special-hint',
      text: server.checkedAt
        ? `Checked ${formatSince(server.checkedAt)}. Each tool writes its own document when you press Save.`
        : 'Not read yet.'
    });

  container.append(head, list, foot);
}

/* ---------- proyectos (Firestore: users/{uid}/projects/{id}) ---------- */

async function refreshProjects() {
  const response = await listProjects();
  projectsInfo = {
    ...projectsInfo,
    projects: response.error ? [] : (response.projects || []),
    backend: response.backend || (response.error ? null : 'functions'),
    error: response.error || null
  };
}

/** Antes de salir del proyecto actual: lo pendiente se queda en su copia local. */
function confirmLeaveProject() {
  flushAutosave();
  const pending = dirtyKinds();
  if (pending.length === 0) return true;
  return window.confirm(`Unsaved changes in ${pending.join(', ')} stay only in this browser's local copy of the current project. Continue?`);
}

function openProject(id) {
  if (id === getActiveProjectId()) return;
  if (!confirmLeaveProject()) return;
  setActiveProjectId(id);
  // Recarga limpia: el estado del editor es global y no debe mezclarse
  window.location.reload();
}

async function runProjectAction(action) {
  projectsInfo.busy = true;
  render();
  try {
    return await action();
  } finally {
    projectsInfo.busy = false;
    await refreshProjects();
    render();
  }
}

async function newProject() {
  const values = await openPrompt({
    title: 'New project',
    fields: [{ key: 'name', label: 'Name', placeholder: 'My new site', required: true }],
    confirmLabel: 'Create and open'
  });
  if (!values || !confirmLeaveProject()) return;

  const response = await runProjectAction(() => createProjectRequest(values.name));
  if (response.error) {
    notify(`The project could not be created: ${response.error}`, 'error');
    return;
  }
  setActiveProjectId(response.project.id);
  window.location.reload();
}

async function renameProject(project) {
  const values = await openPrompt({
    title: 'Rename project',
    fields: [{ key: 'name', label: 'Name', value: project.name, required: true }],
    confirmLabel: 'Rename'
  });
  if (!values || values.name === project.name) return;

  const response = await runProjectAction(() => renameProjectRequest(project.id, values.name));
  if (response.error) notify(`The project could not be renamed: ${response.error}`, 'error');
  else notify(`Project renamed to "${response.project.name}".`, 'success');
}

async function removeProject(project) {
  if (!window.confirm(`Delete the project "${project.name}" and every document saved in it? This cannot be undone.`)) return;

  const response = await runProjectAction(() => deleteProjectRequest(project.id));
  if (response.error) {
    notify(`The project could not be deleted: ${response.error}`, 'error');
    return;
  }
  forgetProjectAutosave(project.id);
  notify(`Project "${project.name}" deleted.`, 'success');
}

function projectRow(project, activeId) {
  const isActive = project.id === activeId;
  const { busy } = projectsInfo;
  const actions = isActive
    ? [el('span', { className: 'doc-row-state is-saved', text: 'open' })]
    : [
      el('button', { type: 'button', className: 'btn-mini', text: 'Open', disabled: busy, onclick: () => openProject(project.id) }),
      el('button', { type: 'button', className: 'btn-mini is-danger', text: 'Delete', disabled: busy, onclick: () => removeProject(project) })
    ];

  return el('li', { className: 'doc-row' }, [
    el('div', { className: 'doc-row-main' }, [
      el('span', { className: 'doc-row-label', text: project.name }),
      el('code', { className: 'doc-row-file', text: project.id })
    ]),
    el('span', {
      className: 'doc-row-detail',
      text: project.updatedAt ? `updated ${formatSince(project.updatedAt)}` : ''
    }),
    el('span', { className: 'project-row-actions' }, [
      el('button', { type: 'button', className: 'btn-mini', text: 'Rename', disabled: busy, onclick: () => renameProject(project) }),
      ...actions
    ])
  ]);
}

function renderProjects(container) {
  const { projects, backend, error, busy } = projectsInfo;
  const activeId = getActiveProjectId();
  const multi = backend !== 'files';

  container.appendChild(el('div', { className: 'tool-panel-head' }, [
    el('h2', { text: `Projects (${projects.length})` }),
    el('button', {
      type: 'button',
      className: 'btn btn-secondary',
      text: 'New project',
      disabled: busy || !multi || Boolean(error),
      onclick: () => newProject()
    })
  ]));

  if (error) {
    container.appendChild(el('p', { className: 'doc-error', text: `The projects could not be read: ${error}` }));
    return;
  }

  if (!multi) {
    container.appendChild(el('p', {
      className: 'special-hint',
      text: 'Local files: there is only one project (the projects/ folder). Set CLOUD_FUNCTIONS_URL to keep several projects per user in Firestore.'
    }));
    return;
  }

  const list = el('ul', { className: 'doc-list' });
  projects.forEach((project) => list.appendChild(projectRow(project, activeId)));
  container.appendChild(list);

  if (!projects.some((project) => project.id === activeId)) {
    container.appendChild(el('p', {
      className: 'doc-error',
      text: `The open project "${activeId}" is not on the server yet: it will be created when a tool saves.`
    }));
  }
}

function renderProviderPanel(container) {
  const state = pluginsState();
  const plugins = state.plugins || [];

  container.appendChild(el('div', { className: 'tool-panel-head' }, [
    el('h2', { text: `Utilities from the provider (${plugins.length})` })
  ]));

  if (state.error) {
    container.appendChild(el('p', { className: 'doc-error', text: `The provider could not be read: ${state.error}` }));
    return;
  }

  if (plugins.length === 0) {
    container.appendChild(el('p', { className: 'special-hint', text: 'The provider offers no extra utilities right now.' }));
    return;
  }

  const list = el('div', { className: 'home-tools' });
  plugins.forEach((plugin) => {
    list.appendChild(el('button', {
      type: 'button',
      className: 'home-tool-card',
      onclick: () => goToTool(plugin.id)
    }, [
      el('span', { className: 'home-tool-label', text: plugin.label }),
      el('span', { className: 'home-tool-text', text: plugin.description }),
      el('code', { className: 'home-tool-doc', text: plugin.saves ? `plugin-${plugin.id}.json` : 'nothing to save' })
    ]));
  });

  container.append(list, el('p', {
    className: 'special-hint',
    text: `${state.provider?.name || 'External provider'} · ${state.configured ? 'live provider' : 'sample data, set PROVIDER_URL to use your own provider'}${state.fetchedAt ? ` · read ${formatSince(state.fetchedAt)}` : ''}`
  }));
}

function renderUploadsPanel(container) {
  const files = uploadedFiles();
  const state = uploadsState();

  container.appendChild(el('div', { className: 'tool-panel-head' }, [
    el('h2', { text: `Uploaded files (${files.length})` }),
    el('button', { type: 'button', className: 'btn btn-secondary', text: 'Open Uploads', onclick: () => goToTool('uploads') })
  ]));

  if (state.error) {
    container.appendChild(el('p', { className: 'doc-error', text: `The files could not be read: ${state.error}` }));
    return;
  }
  if (files.length === 0) {
    container.appendChild(el('p', { className: 'special-hint', text: 'No files uploaded yet.' }));
    return;
  }

  const strip = el('div', { className: 'home-upload-strip' });
  files.filter((file) => file.isImage).slice(0, 8).forEach((file) => {
    strip.appendChild(el('img', { src: file.url, alt: file.name, title: file.name, loading: 'lazy' }));
  });
  const { quotaBytes, usedBytes } = storageUsage();
  const quota = quotaBytes && usedBytes !== null
    ? ` · ${formatBytes(usedBytes)} of ${formatBytes(quotaBytes)} used across all your projects`
    : '';
  container.append(strip, el('p', {
    className: 'special-hint',
    text: `${formatBytes(files.reduce((sum, file) => sum + file.bytes, 0))} in this project · ${files.filter((f) => f.isEdited).length} edited version(s)${quota}.`
  }));
}

function renderSummary(container) {
  const stats = projectStats();
  const tiles = [
    ['pages', stats.pages],
    ['elements', stats.elements],
    ['classes', stats.classes],
    ['behaviors', stats.behaviors]
  ];

  container.append(
    el('div', { className: 'tool-panel-head' }, [el('h2', { text: 'Current project' })]),
    el('p', { className: 'home-project-name', text: state.projectName || 'Untitled project' }),
    el('div', { className: 'home-stats' }, tiles.map(([label, value]) => el('div', { className: 'home-stat' }, [
      el('span', { className: 'home-stat-value', text: String(value) }),
      el('span', { className: 'home-stat-label', text: label })
    ]))),
    el('p', {
      className: 'special-hint',
      text: `Shared footer: ${stats.footer.isEmpty ? 'empty' : `${stats.footer.elements} element(s)`}${stats.emptyPages > 0 ? ` · ${stats.emptyPages} page(s) still have an empty body` : ''}.`
    })
  );
}

function renderIntro(container) {
  container.append(
    el('h1', { text: 'DOM & CSS Studio' }),
    el('p', { className: 'home-lead', text: 'A set of small tools that build the same site. Each one owns a JSON document, and they only talk to each other through those files, so a tool can be used, replaced or automated on its own.' }),
    el('div', { className: 'home-tools' }, TOOL_CARDS.map((card) => el('button', {
      type: 'button',
      className: 'home-tool-card',
      onclick: () => goToTool(card.id)
    }, [
      el('span', { className: 'home-tool-label', text: card.label }),
      el('span', { className: 'home-tool-text', text: card.text }),
      el('code', { className: 'home-tool-doc', text: card.document })
    ])))
  );
}

function render() {
  if (!root) return;
  clear(root);

  const intro = el('section', { className: 'tool-panel home-intro' });
  const summary = el('section', { className: 'tool-panel' });
  const projects = el('section', { className: 'tool-panel' });
  const documents = el('section', { className: 'tool-panel' });
  const uploads = el('section', { className: 'tool-panel' });
  const provider = el('section', { className: 'tool-panel' });

  renderIntro(intro);
  renderSummary(summary);
  renderProjects(projects);
  renderDocuments(documents);
  renderUploadsPanel(uploads);
  renderProviderPanel(provider);

  root.append(intro, summary, projects, documents, uploads, provider);
}

async function refresh() {
  loading = true;
  render();
  const [result] = await Promise.all([refreshServerDocuments(), refreshUploads(), refreshProjects()]);
  loading = false;
  render();
  if (result.error) notify(`The server could not be read: ${result.error}`, 'warning');
}

export const homeTool = {
  id: 'home',
  label: 'Home',
  title: 'Home',
  description: 'What this project holds right now and which documents are saved on the server.',
  documentKind: null,

  mount(container, { navigate } = {}) {
    root = el('div', { className: 'tool-home' });
    container.appendChild(root);
    if (navigate) goToTool = navigate;
    unsubscribeDirty = onDirtyChange(() => { if (root?.isConnected) render(); });
    render();
    refresh();
  },

  activate() {
    render();
    refresh();
  },

  unmount() {
    unsubscribeDirty?.();
    unsubscribeDirty = null;
  }
};
