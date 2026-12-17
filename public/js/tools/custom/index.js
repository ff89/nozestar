import {
  state,
  getCustomSections,
  getCustomProvider,
  findCustomSection,
  syncCustomPlacements,
  pagesWithSection,
  isSectionPlaced
} from '../../core/store.js';
import { markDirty } from '../../core/documents.js';
import { saveWorkspaceDocument, scheduleAutosave } from '../../core/workspace.js';
import { fetchProvider, providerState } from '../../core/providers.js';
import { pickImageUrl } from '../../core/imageTools.js';
import { el, clear, notify, formatSince } from '../../core/dom.js';
import { customDocument, ingestProviderDocument } from './customDocument.js';

/**
 * Herramienta Custom HTML: secciones que llegan de un proveedor externo.
 *
 * Aquí se decide en qué página va cada una, se puede tocar su HTML y su CSS
 * como texto y hay edición básica (textos, imágenes y colores) que trabaja
 * sobre ese mismo HTML. En Appearance las secciones se ven y se ordenan, pero
 * no se editan.
 */
const TEXT_SELECTOR = 'h1,h2,h3,h4,h5,h6,p,span,li,a,button,blockquote,strong,em,figcaption,td,th';
const COLOR_PATTERN = /#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/gi;

let root = null;
let goToTool = () => {};
let loading = false;

function changed({ body = false, rerender = true } = {}) {
  markDirty('custom');
  if (body) markDirty('body');
  scheduleAutosave();
  if (rerender) render();
}

/* ---------- lectura y escritura del HTML de una sección ---------- */

function parseSection(html) {
  const doc = new DOMParser().parseFromString(`<div id="cx-root">${html}</div>`, 'text/html');
  return doc.getElementById('cx-root');
}

function ownTextNode(element) {
  return [...element.childNodes].find((node) => node.nodeType === 3 && node.textContent.trim());
}

function textTargets(container) {
  return [...container.querySelectorAll(TEXT_SELECTOR)].filter((element) => ownTextNode(element));
}

function editSectionHtml(section, mutate) {
  const container = parseSection(section.html);
  mutate(container);
  section.html = container.innerHTML;
}

export function uniqueColors(section) {
  const found = new Map();
  [...`${section.css}\n${section.html}`.matchAll(COLOR_PATTERN)].forEach((match) => {
    const value = match[0].toLowerCase();
    found.set(value, (found.get(value) || 0) + 1);
  });
  return [...found.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([value, count]) => ({ value, count }));
}

export function replaceColor(section, from, to) {
  const pattern = new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  section.css = section.css.replace(pattern, to);
  section.html = section.html.replace(pattern, to);
}

/* ---------- vista previa aislada ---------- */

function sectionPreview(section) {
  const host = el('div', { className: 'cx-preview-host' });
  // Shadow DOM: el CSS del proveedor no puede escaparse y romper el editor
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `<style>:host{display:block}${section.css}</style>${section.html}`;
  return el('div', { className: 'cx-preview' }, [host]);
}

/* ---------- edición básica ---------- */

function basicEditing(section) {
  const box = el('details', { className: 'cx-editor' });
  box.appendChild(el('summary', { text: 'Basic editing' }));

  const container = parseSection(section.html);
  let anything = false;

  if (section.editable.texts) {
    const texts = textTargets(container);
    if (texts.length) {
      anything = true;
      box.appendChild(el('h4', { text: `Texts (${texts.length})` }));
      texts.forEach((element, index) => {
        const input = el('input', { type: 'text', spellcheck: 'false' });
        input.value = ownTextNode(element).textContent.trim();
        input.addEventListener('change', () => {
          editSectionHtml(section, (fresh) => {
            const target = textTargets(fresh)[index];
            if (!target) return;
            const node = ownTextNode(target);
            if (node) node.textContent = input.value;
            else target.textContent = input.value;
          });
          changed();
        });
        box.appendChild(el('div', { className: 'control-row' }, [
          el('label', { text: `<${element.tagName.toLowerCase()}>` }),
          input
        ]));
      });
    }
  }

  if (section.editable.images) {
    const images = [...container.querySelectorAll('img')];
    if (images.length) {
      anything = true;
      box.appendChild(el('h4', { text: `Images (${images.length})` }));
      images.forEach((image, index) => {
        const input = el('input', { type: 'text', spellcheck: 'false', placeholder: 'https://… or /uploads/photo.jpg' });
        input.value = image.getAttribute('src') || '';

        const apply = (url) => {
          editSectionHtml(section, (fresh) => {
            const target = [...fresh.querySelectorAll('img')][index];
            if (target) target.setAttribute('src', url);
          });
          changed();
        };

        input.addEventListener('change', () => apply(input.value.trim()));
        box.appendChild(el('div', { className: 'control-row' }, [
          el('label', { text: image.getAttribute('alt') || `Image ${index + 1}` }),
          el('div', { className: 'inline-action-row' }, [
            input,
            el('button', {
              type: 'button',
              className: 'btn-mini',
              text: 'Choose…',
              onclick: async () => {
                const url = await pickImageUrl({ currentUrl: input.value, title: 'Section image' });
                if (url === null) return;
                apply(url);
              }
            })
          ])
        ]));
      });
    }
  }

  if (section.editable.colors) {
    const colors = uniqueColors(section);
    if (colors.length) {
      anything = true;
      box.appendChild(el('h4', { text: `Colors (${colors.length})` }));
      const grid = el('div', { className: 'cx-colors' });
      colors.forEach(({ value, count }) => {
        const swatch = el('input', { type: 'color', value, title: `${value} · used ${count} time(s)` });
        swatch.value = value.length === 4
          ? `#${value.slice(1).split('').map((c) => c + c).join('')}`
          : value;
        swatch.addEventListener('change', () => {
          replaceColor(section, value, swatch.value);
          changed();
        });
        grid.appendChild(el('label', { className: 'cx-color' }, [
          swatch,
          el('code', { text: value })
        ]));
      });
      box.appendChild(grid);
    }
  }

  if (!anything) {
    box.appendChild(el('p', { className: 'special-hint', text: 'This section has nothing the basic editor can change: use the HTML and CSS below.' }));
  }
  return box;
}

/* ---------- HTML y CSS como texto ---------- */

function codeEditing(section) {
  const box = el('details', { className: 'cx-editor' });
  box.appendChild(el('summary', { text: 'HTML and CSS' }));

  const html = el('textarea', { className: 'cx-code', rows: '10', spellcheck: 'false' });
  html.value = section.html;
  const css = el('textarea', { className: 'cx-code', rows: '10', spellcheck: 'false' });
  css.value = section.css;

  box.append(
    el('div', { className: 'control-row' }, [el('label', { text: 'HTML' }), html]),
    el('div', { className: 'control-row' }, [el('label', { text: 'CSS (its media queries included)' }), css]),
    el('div', { className: 'raw-css-actions' }, [
      el('button', {
        type: 'button',
        className: 'btn-mini',
        text: 'Reset from provider',
        title: 'Bring back the HTML and CSS the provider sent',
        onclick: () => {
          if (!window.confirm('Discard your changes to this section and use the provider version?')) return;
          section.html = section.providerHtml;
          section.css = section.providerCss;
          changed();
        }
      }),
      el('button', {
        type: 'button',
        className: 'btn-mini btn-save-css',
        text: 'Apply',
        onclick: () => {
          section.html = html.value;
          section.css = css.value;
          changed();
        }
      })
    ])
  );
  return box;
}

/* ---------- secciones ---------- */

function pageOptions() {
  return [
    { value: '', label: 'Not placed' },
    { value: '*', label: 'Every page' },
    ...state.pages.map((page) => ({ value: page.id, label: page.name }))
  ];
}

function sectionCard(section) {
  const placed = isSectionPlaced(section.id);
  const where = pagesWithSection(section.id).map((page) => page.name);

  const pageSelect = el('select', { className: 'inspector-select' });
  pageOptions().forEach((option) => pageSelect.appendChild(el('option', { value: option.value, text: option.label })));
  pageSelect.value = section.pageId || '';
  pageSelect.addEventListener('change', () => {
    section.pageId = pageSelect.value;
    syncCustomPlacements();
    changed({ body: true });
  });

  return el('article', { className: 'cx-card' }, [
    el('div', { className: 'cx-card-head' }, [
      el('div', {}, [
        el('h3', { text: section.name }),
        el('code', { className: 'cx-card-id', text: section.id })
      ]),
      el('span', {
        className: `cx-card-state ${placed ? 'is-placed' : 'is-unplaced'}`,
        text: placed ? `on ${where.join(', ')}` : 'not placed'
      })
    ]),

    el('div', { className: 'control-row' }, [
      el('label', { text: 'Shown on' }),
      pageSelect,
      el('p', {
        className: 'special-hint',
        text: section.providerPage
          ? `The provider suggested "${section.providerPage}". In Appearance it can be moved up and down, but not edited.`
          : 'In Appearance it can be moved up and down, but not edited.'
      })
    ]),

    sectionPreview(section),
    basicEditing(section),
    codeEditing(section),

    el('p', {
      className: 'special-hint',
      text: section.fetchedAt ? `Received ${formatSince(section.fetchedAt)}.` : ''
    })
  ]);
}

/* ---------- proveedor ---------- */

async function fetchSections({ overwrite = false } = {}) {
  loading = true;
  render();

  const result = await fetchProvider('custom-html');
  loading = false;

  if (result.error) {
    render();
    notify(`The provider could not be read: ${result.error}`, 'error');
    return;
  }

  const ingest = ingestProviderDocument(result.document, { overwrite, source: result.source });
  changed({ body: true });

  const parts = [];
  if (ingest.added) parts.push(`${ingest.added} new`);
  if (ingest.updated) parts.push(`${ingest.updated} updated`);
  if (ingest.kept) parts.push(`${ingest.kept} left as you edited them`);
  notify(`Sections received: ${parts.join(', ') || 'nothing new'}.`, 'success');
  ingest.warnings.forEach((warning) => notify(warning, 'warning'));
}

function renderProviderPanel(container) {
  const provider = getCustomProvider();
  const status = providerState('custom-html');

  container.append(
    el('div', { className: 'tool-panel-head' }, [
      el('h2', { text: 'Provider' }),
      el('div', { className: 'inline-action-row' }, [
        el('button', {
          type: 'button',
          className: 'btn btn-primary',
          text: loading ? 'Fetching…' : 'Fetch sections',
          disabled: loading,
          onclick: () => fetchSections()
        }),
        el('button', {
          type: 'button',
          className: 'btn btn-secondary',
          text: 'Fetch and overwrite',
          title: 'Bring the provider version of every section, discarding your edits',
          disabled: loading,
          onclick: () => {
            if (!window.confirm('Overwrite the HTML and CSS of every section with the provider version?')) return;
            fetchSections({ overwrite: true });
          }
        })
      ])
    ]),
    el('p', {
      className: 'special-hint',
      text: provider
        ? `${provider.name}${provider.version ? ` · v${provider.version}` : ''} · received ${formatSince(provider.fetchedAt)}${status.configured ? '' : ' · sample data, set PROVIDER_URL to use your own provider'}`
        : 'Nothing fetched yet. Press “Fetch sections” to ask the provider what it offers.'
    }),
    status.error ? el('p', { className: 'doc-error', text: status.error }) : null
  );
}

function render() {
  if (!root) return;
  clear(root);

  const sections = getCustomSections();
  const panel = el('section', { className: 'tool-panel' });
  renderProviderPanel(panel);

  const list = el('div', { className: 'cx-list' });
  if (sections.length === 0) {
    list.appendChild(el('section', { className: 'tool-panel' }, [
      el('p', { className: 'upload-empty', text: 'No custom sections yet.' }),
      el('p', { className: 'special-hint', text: 'Fetch them from the provider: each one arrives with its own HTML, CSS and the page it belongs to.' })
    ]));
  } else {
    sections.forEach((section) => list.appendChild(sectionCard(section)));
  }

  root.append(panel, list);
}

export const customTool = {
  id: 'custom',
  label: 'Custom HTML',
  title: 'Custom HTML',
  description: 'Sections that come from an external provider: place them, edit their texts, images and colors, or change their HTML and CSS.',
  documentKind: 'custom',
  saveLabel: 'Save',
  document: customDocument,

  mount(container, { navigate } = {}) {
    root = el('div', { className: 'tool-custom' });
    container.appendChild(root);
    if (navigate) goToTool = navigate;
    render();
  },

  activate() {
    render();
  },

  async save() {
    const result = await saveWorkspaceDocument('custom');
    if (result.error) {
      notify(`Could not save the sections: ${result.error}`, 'error');
      return result;
    }
    notify('Custom sections saved.', 'success');
    return result;
  }
};
