import { state, getPluginData, setPluginData } from '../../core/store.js';
import { SCHEMA_VERSION, GENERATOR, markDirty } from '../../core/documents.js';
import { saveWorkspaceDocument, scheduleAutosave } from '../../core/workspace.js';
import { pickImageUrl } from '../../core/imageTools.js';
import { el, clear, notify } from '../../core/dom.js';

/**
 * Utilidades que llegan del proveedor externo.
 *
 * Una sola implementación sirve para todas: el proveedor describe la vista
 * (rules, form o html) y aquí se pinta y se guarda. Sus respuestas van a
 * plugin-<id>.json, un documento por utilidad, con el mismo ciclo de guardado
 * que el resto de herramientas.
 */
export const PLUGIN_FORMAT = 'dom-css-studio.plugin';

export function pluginKind(plugin) {
  return `plugin-${plugin.id}`;
}

/* ---------- documento ---------- */

export function createPluginDocument(plugin) {
  const kind = pluginKind(plugin);

  return {
    kind,
    label: plugin.label,
    fileName: `${kind}.json`,
    format: PLUGIN_FORMAT,
    order: 100,

    build(now = new Date()) {
      const values = getPluginData(plugin.id);
      return {
        format: PLUGIN_FORMAT,
        schemaVersion: SCHEMA_VERSION,
        generator: { ...GENERATOR },
        project: {
          name: state.projectName || 'Untitled project',
          savedAt: now.toISOString(),
          stats: { answers: Object.keys(values).length }
        },
        plugin: { id: plugin.id, label: plugin.label, view: plugin.view.kind },
        conventions: {
          role: 'Answers for a utility provided from outside the application.',
          values: plugin.view.kind === 'rules'
            ? 'values.rules[<rule id>] holds { covered, fields } for each rule.'
            : 'values.fields[<field key>] holds each answer.'
        },
        values
      };
    },

    load(doc) {
      if (doc?.format !== PLUGIN_FORMAT) {
        throw new Error(`Unrecognised format: "${PLUGIN_FORMAT}" was expected.`);
      }
      setPluginData(plugin.id, doc.values || {});
      return { warnings: [] };
    }
  };
}

/* ---------- campos ---------- */

function fieldControl(plugin, field, value, onCommit) {
  if (field.type === 'checkbox') {
    const input = el('input', { type: 'checkbox', id: `plg-${plugin.id}-${field.key}` });
    input.checked = Boolean(value);
    input.addEventListener('change', () => onCommit(input.checked));
    return el('label', { className: 'behavior-check' }, [input, field.label]);
  }

  if (field.type === 'select') {
    const select = el('select', { className: 'inspector-select' });
    select.appendChild(el('option', { value: '', text: 'Not set' }));
    field.options.forEach((option) => select.appendChild(el('option', { value: option.value, text: option.label })));
    select.value = value || '';
    select.addEventListener('change', () => onCommit(select.value));
    return select;
  }

  if (field.type === 'color') {
    const swatch = el('input', { type: 'color' });
    swatch.value = /^#[0-9a-f]{6}$/i.test(value || '') ? value : '#2563eb';
    const text = el('input', { type: 'text', className: 'color-text', spellcheck: 'false' });
    text.value = value || '';
    swatch.addEventListener('change', () => { text.value = swatch.value; onCommit(swatch.value); });
    text.addEventListener('change', () => onCommit(text.value.trim()));
    return el('div', { className: 'color-control' }, [swatch, text]);
  }

  if (field.type === 'image') {
    const input = el('input', { type: 'text', spellcheck: 'false', placeholder: field.placeholder || '/uploads/image.png' });
    input.value = value || '';
    input.addEventListener('change', () => onCommit(input.value.trim()));
    return el('div', { className: 'inline-action-row' }, [
      input,
      el('button', {
        type: 'button',
        className: 'btn-mini',
        text: 'Choose…',
        onclick: async () => {
          const url = await pickImageUrl({ currentUrl: value, title: field.label });
          if (url === null) return;
          onCommit(url);
        }
      })
    ]);
  }

  if (field.type === 'textarea') {
    const area = el('textarea', { rows: '3', spellcheck: 'false', placeholder: field.placeholder || '' });
    area.value = value || '';
    area.addEventListener('change', () => onCommit(area.value));
    return area;
  }

  const input = el('input', { type: 'text', spellcheck: 'false', placeholder: field.placeholder || '' });
  input.value = value || '';
  input.addEventListener('change', () => onCommit(input.value.trim()));
  return input;
}

function fieldRow(plugin, field, value, onCommit) {
  const control = fieldControl(plugin, field, value, onCommit);
  if (field.type === 'checkbox') {
    return el('div', { className: 'control-row' }, [control, field.hint ? el('p', { className: 'special-hint', text: field.hint }) : null]);
  }
  return el('div', { className: 'control-row' }, [
    el('label', { text: field.label }),
    control,
    field.hint ? el('p', { className: 'special-hint', text: field.hint }) : null
  ]);
}

/* ---------- herramienta ---------- */

export function createPluginTool(plugin) {
  const kind = pluginKind(plugin);
  let root = null;

  const touch = () => {
    if (!plugin.saves) return;
    markDirty(kind);
    scheduleAutosave();
  };

  const renderRules = (container, values) => {
    if (!values.rules || typeof values.rules !== 'object') values.rules = {};
    const covered = plugin.view.rules.filter((rule) => values.rules[rule.id]?.covered).length;
    const missing = plugin.view.rules.filter((rule) => rule.required && !values.rules[rule.id]?.covered);

    container.append(
      el('div', { className: 'tool-panel-head' }, [
        el('h2', { text: `Checklist (${covered} of ${plugin.view.rules.length})` }),
        el('span', {
          className: missing.length ? 'plugin-missing' : 'save-ok',
          text: missing.length ? `${missing.length} required rule(s) still open` : 'every required rule is covered'
        })
      ]),
      plugin.view.intro ? el('p', { className: 'home-lead', text: plugin.view.intro }) : null
    );

    plugin.view.rules.forEach((rule) => {
      const answer = values.rules[rule.id] || (values.rules[rule.id] = { covered: false, fields: {} });
      if (!answer.fields || typeof answer.fields !== 'object') answer.fields = {};

      const check = el('input', { type: 'checkbox', id: `plg-${plugin.id}-${rule.id}` });
      check.checked = Boolean(answer.covered);
      check.addEventListener('change', () => {
        answer.covered = check.checked;
        touch();
        render();
      });

      const card = el('article', { className: `plugin-rule${answer.covered ? ' is-covered' : ''}${rule.required ? ' is-required' : ''}` }, [
        el('div', { className: 'plugin-rule-head' }, [
          el('label', { className: 'behavior-check', for: `plg-${plugin.id}-${rule.id}` }, [check, rule.label]),
          rule.required ? el('span', { className: 'plugin-rule-tag', text: 'required' }) : null
        ]),
        rule.help ? el('p', { className: 'special-hint', text: rule.help }) : null
      ]);

      rule.fields.forEach((field) => {
        card.appendChild(fieldRow(plugin, field, answer.fields[field.key], (value) => {
          answer.fields[field.key] = value;
          touch();
        }));
      });

      container.appendChild(card);
    });
  };

  const renderForm = (container, values) => {
    if (!values.fields || typeof values.fields !== 'object') values.fields = {};
    container.append(
      el('div', { className: 'tool-panel-head' }, [el('h2', { text: 'Details' })]),
      plugin.view.intro ? el('p', { className: 'home-lead', text: plugin.view.intro }) : null
    );
    plugin.view.fields.forEach((field) => {
      container.appendChild(fieldRow(plugin, field, values.fields[field.key], (value) => {
        values.fields[field.key] = value;
        touch();
      }));
    });
  };

  const renderHtml = (container) => {
    const host = el('div', { className: 'plugin-html-host' });
    container.appendChild(host);
    // Shadow DOM: el contenido del proveedor no puede alterar el editor
    try {
      const shadow = host.attachShadow({ mode: 'open' });
      shadow.innerHTML = `<style>:host{display:block;color:inherit;font:inherit}${plugin.view.css || ''}</style>${plugin.view.html}`;
    } catch {
      host.textContent = 'This content could not be displayed in this browser.';
    }
  };

  function render() {
    if (!root) return;
    clear(root);

    const panel = el('section', { className: 'tool-panel' });
    const values = plugin.saves ? getPluginData(plugin.id) : {};

    if (plugin.view.kind === 'rules') renderRules(panel, values);
    else if (plugin.view.kind === 'form') renderForm(panel, values);
    else renderHtml(panel);

    root.append(
      panel,
      el('p', {
        className: 'special-hint',
        text: plugin.saves
          ? 'Provided from outside the application. Your answers are saved with the project.'
          : 'Provided from outside the application. Nothing to save here.'
      })
    );
  }

  return {
    id: plugin.id,
    label: plugin.label,
    title: plugin.title,
    description: plugin.description,
    documentKind: plugin.saves ? kind : null,
    saveLabel: 'Save',
    group: 'provider',
    plugin,

    mount(container) {
      root = el('div', { className: 'tool-plugin' });
      container.appendChild(root);
      render();
    },

    activate() {
      render();
    },

    save: plugin.saves
      ? async () => {
        const result = await saveWorkspaceDocument(kind);
        if (result.error) {
          notify(`Could not save ${plugin.label}: ${result.error}`, 'error');
          return result;
        }
        notify(`${plugin.label} saved.`, 'success');
        return result;
      }
      : undefined
  };
}
