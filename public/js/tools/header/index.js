import { state, findPageById } from '../../core/store.js';
import { markDirty } from '../../core/documents.js';
import { saveWorkspaceDocument, scheduleAutosave } from '../../core/workspace.js';
import { el, clear, notify } from '../../core/dom.js';
import { pickImageUrl } from '../../core/imageTools.js';
import {
  ensureHeaderData,
  createPageLink,
  createCustomLink,
  buildHeaderHtml,
  buildHeaderCss,
  linkLabel,
  linkHref,
  HEADER_TEXT_TAGS,
  HEADER_LAYOUTS,
  LOGO_LINK_KINDS,
  headerDocument
} from './headerDocument.js';

/**
 * Herramienta Header: un formulario, no un lienzo.
 *
 * El header es igual en todas las páginas y se compone de pocas piezas (logo,
 * un texto breve y los enlaces a las páginas), así que editarlo con campos es
 * más rápido y menos frágil que construirlo nodo a nodo. La vista previa de
 * abajo es el mismo HTML y CSS que se guardan.
 */
let root = null;
let goToTool = () => {};

function touched({ rerender = false } = {}) {
  markDirty('header');
  scheduleAutosave();
  if (rerender) render();
  else updatePreview();
}

/* ---------- campos ---------- */

function textField({ id, label, value, placeholder, hint, onCommit, onInput }) {
  const input = el('input', { type: 'text', id, placeholder: placeholder || '', spellcheck: 'false' });
  input.value = value || '';
  input.addEventListener('change', () => onCommit(input.value));
  if (onInput) input.addEventListener('input', () => onInput(input.value));
  return el('div', { className: 'control-row' }, [
    el('label', { for: id, text: label }),
    input,
    hint ? el('p', { className: 'special-hint', text: hint }) : null
  ]);
}

function imageField({ id, label, value, placeholder, hint, onCommit }) {
  const input = el('input', { type: 'text', id, placeholder: placeholder || '', spellcheck: 'false' });
  input.value = value || '';
  input.addEventListener('change', () => onCommit(input.value.trim()));

  const choose = el('button', {
    type: 'button',
    className: 'btn-mini',
    text: 'Choose…',
    title: 'Pick one of the uploaded files',
    onclick: async () => {
      const url = await pickImageUrl({ currentUrl: value, title: label });
      if (url === null) return;
      onCommit(url);
    }
  });

  return el('div', { className: 'control-row' }, [
    el('label', { for: id, text: label }),
    el('div', { className: 'inline-action-row' }, [input, choose]),
    hint ? el('p', { className: 'special-hint', text: hint }) : null
  ]);
}

function selectField({ id, label, value, options, hint, onCommit }) {
  const select = el('select', { id, className: 'inspector-select' });
  options.forEach((opt) => select.appendChild(el('option', { value: opt.value, text: opt.label })));
  select.value = value;
  select.addEventListener('change', () => onCommit(select.value));
  return el('div', { className: 'control-row' }, [
    el('label', { for: id, text: label }),
    select,
    hint ? el('p', { className: 'special-hint', text: hint }) : null
  ]);
}

function colorField({ id, label, value, onCommit }) {
  const swatch = el('input', { type: 'color', id, 'aria-label': label });
  swatch.value = /^#[0-9a-f]{6}$/i.test(value || '') ? value : '#ffffff';
  const text = el('input', { type: 'text', className: 'color-text', spellcheck: 'false' });
  text.value = value || '';

  swatch.addEventListener('change', () => { text.value = swatch.value; onCommit(swatch.value); });
  text.addEventListener('change', () => {
    if (/^#[0-9a-f]{6}$/i.test(text.value.trim())) swatch.value = text.value.trim();
    onCommit(text.value.trim());
  });

  return el('div', { className: 'control-row' }, [
    el('label', { for: id, text: label }),
    el('div', { className: 'color-control' }, [swatch, text])
  ]);
}

function checkField({ id, label, checked, onCommit }) {
  const input = el('input', { type: 'checkbox', id });
  input.checked = Boolean(checked);
  input.addEventListener('change', () => onCommit(input.checked));
  return el('label', { className: 'behavior-check', for: id }, [input, label]);
}

function numberField({ id, label, value, min, max, suffix, onCommit }) {
  const input = el('input', { type: 'number', id, min: String(min), max: String(max) });
  input.value = String(value);
  input.addEventListener('change', () => onCommit(Number(input.value)));
  return el('div', { className: 'control-row' }, [
    el('label', { for: id, text: label }),
    el('div', { className: 'inline-action-row' }, [input, suffix ? el('span', { className: 'special-hint', text: suffix }) : null])
  ]);
}

/* ---------- secciones ---------- */

function renderLogo(header, container) {
  container.append(
    el('h2', { text: 'Logo' }),
    imageField({
      id: 'header-logo-src',
      label: 'Logo image',
      value: header.logo.src,
      placeholder: 'https://… or /uploads/logo.svg',
      hint: 'Pick an uploaded file or paste a URL. Leave it empty for a header with no logo.',
      onCommit: (v) => { header.logo.src = v.trim(); touched({ rerender: true }); }
    })
  );

  if (!header.logo.src) return;

  container.appendChild(el('div', { className: 'header-logo-preview' }, [
    el('img', { src: header.logo.src, alt: header.logo.alt || 'Logo preview' })
  ]));

  container.append(
    textField({
      id: 'header-logo-alt',
      label: 'Alternative text',
      value: header.logo.alt,
      placeholder: 'Company name',
      hint: 'What a screen reader says in place of the image.',
      onCommit: (v) => { header.logo.alt = v.trim(); touched(); }
    }),
    numberField({
      id: 'header-logo-height',
      label: 'Height',
      value: header.logo.height,
      min: 12,
      max: 200,
      suffix: 'px · the width follows the image',
      onCommit: (v) => { header.logo.height = v; touched(); }
    }),
    selectField({
      id: 'header-logo-link',
      label: 'The logo links to',
      value: header.logo.link.kind,
      options: LOGO_LINK_KINDS,
      onCommit: (v) => { header.logo.link.kind = v; touched({ rerender: true }); }
    })
  );

  if (header.logo.link.kind === 'page') {
    container.appendChild(selectField({
      id: 'header-logo-page',
      label: 'Target page',
      value: header.logo.link.pageId,
      options: state.pages.map((page) => ({ value: page.id, label: `${page.name} (${page.slug})` })),
      onCommit: (v) => { header.logo.link.pageId = v; touched(); }
    }));
  } else if (header.logo.link.kind === 'url') {
    container.appendChild(textField({
      id: 'header-logo-url',
      label: 'URL',
      value: header.logo.link.url,
      placeholder: 'https://example.com',
      onCommit: (v) => { header.logo.link.url = v.trim(); touched(); }
    }));
  }
}

function renderText(header, container) {
  container.append(
    el('h2', { text: 'Short text' }),
    textField({
      id: 'header-text',
      label: 'Text',
      value: header.text.content,
      placeholder: 'A tagline, a claim, a phone number…',
      hint: 'Shown next to the logo. Leave it empty to skip it.',
      onCommit: (v) => { header.text.content = v; touched({ rerender: true }); }
    }),
    selectField({
      id: 'header-text-tag',
      label: 'Element',
      value: header.text.tag,
      options: HEADER_TEXT_TAGS,
      hint: 'A paragraph fits a tagline; a heading carries more weight for search engines.',
      onCommit: (v) => { header.text.tag = v; touched(); }
    })
  );
}

function renderLinks(header, container) {
  container.appendChild(el('h2', { text: `Navigation links (${header.links.length})` }));

  if (header.links.length === 0) {
    container.appendChild(el('p', { className: 'special-hint', text: 'No links yet: add the pages you want in the menu.' }));
  }

  const list = el('div', { className: 'header-links' });
  header.links.forEach((link, index) => {
    const page = link.kind === 'page' ? findPageById(link.pageId) : null;
    const row = el('div', { className: 'header-link-row' });

    const label = el('input', { type: 'text', placeholder: page ? page.name : 'Link text', spellcheck: 'false' });
    label.value = link.label;
    label.addEventListener('change', () => { link.label = label.value; touched(); });

    const target = link.kind === 'page'
      ? el('span', { className: 'header-link-target', text: `${page ? page.name : 'page'} · ${linkHref(link)}` })
      : (() => {
        const url = el('input', { type: 'text', placeholder: 'https://example.com', spellcheck: 'false' });
        url.value = link.url;
        url.addEventListener('change', () => { link.url = url.value.trim(); touched(); });
        return url;
      })();

    const actions = el('div', { className: 'header-link-actions' }, [
      el('button', {
        type: 'button', className: 'tree-action-btn', text: '↑', title: 'Move up', disabled: index === 0,
        onclick: () => {
          header.links.splice(index - 1, 0, header.links.splice(index, 1)[0]);
          touched({ rerender: true });
        }
      }),
      el('button', {
        type: 'button', className: 'tree-action-btn', text: '↓', title: 'Move down', disabled: index === header.links.length - 1,
        onclick: () => {
          header.links.splice(index + 1, 0, header.links.splice(index, 1)[0]);
          touched({ rerender: true });
        }
      }),
      el('button', {
        type: 'button', className: 'tree-action-btn is-danger', text: '×', title: 'Remove this link',
        onclick: () => {
          header.links.splice(index, 1);
          touched({ rerender: true });
        }
      })
    ]);

    const newTab = el('input', { type: 'checkbox', title: 'Open in a new tab' });
    newTab.checked = link.newTab;
    newTab.addEventListener('change', () => { link.newTab = newTab.checked; touched(); });

    row.append(
      el('span', { className: `header-link-kind is-${link.kind}`, text: link.kind === 'page' ? 'page' : 'url' }),
      label,
      target,
      el('label', { className: 'behavior-toggle', title: 'Open in a new tab' }, [newTab, 'New tab']),
      actions
    );
    list.appendChild(row);
  });
  container.appendChild(list);

  // Páginas que aún no están en el menú
  const used = new Set(header.links.filter((l) => l.kind === 'page').map((l) => l.pageId));
  const available = state.pages.filter((page) => !used.has(page.id));

  const adders = el('div', { className: 'header-add-links' });
  if (available.length) {
    const select = el('select', { className: 'inspector-select' });
    available.forEach((page) => select.appendChild(el('option', { value: page.id, label: page.name, text: page.name })));
    adders.append(
      select,
      el('button', {
        type: 'button', className: 'btn btn-secondary', text: 'Add page link',
        onclick: () => {
          const page = findPageById(select.value);
          if (!page) return;
          header.links.push(createPageLink(page));
          touched({ rerender: true });
        }
      })
    );
  } else {
    adders.appendChild(el('span', { className: 'special-hint', text: 'Every page is already in the menu.' }));
  }

  adders.appendChild(el('button', {
    type: 'button', className: 'btn btn-secondary', text: 'Add external link',
    onclick: () => { header.links.push(createCustomLink()); touched({ rerender: true }); }
  }));

  container.append(adders, el('p', {
    className: 'special-hint',
    text: 'Pages come from the Pages tool: their link follows the slug, so renaming it does not break the menu.'
  }));
}

function renderStyle(header, container) {
  const s = header.style;
  container.append(
    el('h2', { text: 'Style' }),
    selectField({
      id: 'header-layout',
      label: 'Layout',
      value: s.layout,
      options: HEADER_LAYOUTS,
      hint: 'On mobile every layout stacks, like the rest of the project.',
      onCommit: (v) => { s.layout = v; touched(); }
    }),
    colorField({ id: 'header-bg', label: 'Background color', value: s.backgroundColor, onCommit: (v) => { s.backgroundColor = v; touched(); } }),
    colorField({ id: 'header-fg', label: 'Text color', value: s.textColor, onCommit: (v) => { s.textColor = v; touched(); } }),
    colorField({ id: 'header-link-color', label: 'Link color', value: s.linkColor, onCommit: (v) => { s.linkColor = v; touched(); } }),
    textField({
      id: 'header-max-width',
      label: 'Maximum width',
      value: s.maxWidth,
      placeholder: '1200px',
      hint: 'The content is centred inside that width; use none for full width.',
      onCommit: (v) => { s.maxWidth = v.trim() || '1200px'; touched(); }
    }),
    textField({
      id: 'header-padding',
      label: 'Inner spacing',
      value: s.padding,
      placeholder: '16px 24px',
      onCommit: (v) => { s.padding = v.trim() || '16px 24px'; touched(); }
    }),
    el('div', { className: 'control-row' }, [
      checkField({ id: 'header-border', label: 'Line under the header', checked: s.borderBottom, onCommit: (v) => { s.borderBottom = v; touched(); } }),
      checkField({ id: 'header-sticky', label: 'Stays visible when scrolling', checked: s.sticky, onCommit: (v) => { s.sticky = v; touched(); } })
    ])
  );
}

/* ---------- vista previa ---------- */

function updatePreview() {
  const frame = document.getElementById('header-preview-frame');
  if (!frame) return;
  const header = ensureHeaderData();

  frame.innerHTML = '';
  const style = el('style', { text: buildHeaderCss(header) });
  const holder = el('div', { className: 'header-preview-page' });
  holder.innerHTML = buildHeaderHtml(header);
  frame.append(style, holder);
}

function renderPreview(container) {
  container.append(
    el('div', { className: 'tool-panel-head' }, [
      el('h2', { text: 'Preview' }),
      el('span', { className: 'special-hint', text: 'The same HTML and CSS that get saved.' })
    ]),
    el('div', { id: 'header-preview-frame', className: 'header-preview-frame' })
  );
}

/* ---------- herramienta ---------- */

function render() {
  if (!root) return;
  const header = ensureHeaderData();
  clear(root);

  if (state.pages.length === 0) {
    root.append(
      el('p', { className: 'special-hint', text: 'There are no pages yet: the menu of a header is built from them.' }),
      el('button', { type: 'button', className: 'btn btn-primary', text: 'Go to Pages', onclick: () => goToTool('pages') })
    );
    return;
  }

  const content = el('section', { className: 'tool-panel header-form' });
  renderLogo(header, content);
  renderText(header, content);

  const links = el('section', { className: 'tool-panel' });
  renderLinks(header, links);

  const style = el('section', { className: 'tool-panel' });
  renderStyle(header, style);

  const preview = el('section', { className: 'tool-panel' });
  renderPreview(preview);

  root.append(
    el('p', {
      className: 'home-lead',
      text: 'One header for every page. Fill in the form and it is turned into ready-to-use HTML and CSS.'
    }),
    el('div', { className: 'header-layout' }, [
      el('div', { className: 'header-column' }, [content, style]),
      el('div', { className: 'header-column' }, [links, preview])
    ])
  );

  updatePreview();
}

export const headerTool = {
  id: 'header',
  label: 'Header',
  title: 'Header',
  description: 'The header shared by every page: logo, a short text and the links to your pages.',
  documentKind: 'header',
  saveLabel: 'Save',
  document: headerDocument,

  mount(container, { navigate } = {}) {
    root = el('div', { className: 'tool-header' });
    container.appendChild(root);
    if (navigate) goToTool = navigate;
    render();
  },

  activate() {
    render();
  },

  async save() {
    const result = await saveWorkspaceDocument('header');
    if (result.error) {
      notify(`Could not save the header: ${result.error}`, 'error');
      return result;
    }
    notify('Header saved.', 'success');
    return result;
  }
};
