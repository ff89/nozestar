import { fetchProvider, providerState } from './providers.js';

/**
 * Utilidades que llegan de fuera ("plugins").
 *
 * El proveedor externo dice qué utilidades ofrece y con qué vista se pintan;
 * la aplicación no trae nada suyo sobre ellas. Las vistas que sabe pintar son
 * tres, de modo que un proveedor puede añadir utilidades nuevas sin tocar
 * este código:
 *   rules — lista de requisitos con casillas y campos (p. ej. Privacy)
 *   form  — un formulario de campos sueltos
 *   html  — contenido de solo lectura (fichas, recordatorios)
 */
export const PLUGIN_VIEWS = ['rules', 'form', 'html'];
const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;

let cache = { plugins: [], provider: null, source: null, configured: false, error: null, fetchedAt: null };

function normalizeField(raw, index) {
  const key = String(raw?.key || '').trim() || `field-${index + 1}`;
  const type = ['text', 'textarea', 'checkbox', 'select', 'color', 'image'].includes(raw?.type) ? raw.type : 'text';
  return {
    key,
    type,
    label: String(raw?.label || key),
    hint: String(raw?.hint || ''),
    placeholder: String(raw?.placeholder || ''),
    options: Array.isArray(raw?.options)
      ? raw.options.map((option) => ({ value: String(option?.value ?? ''), label: String(option?.label ?? option?.value ?? '') }))
      : []
  };
}

function normalizePlugin(raw) {
  const id = String(raw?.id || '').trim().toLowerCase();
  if (!ID_PATTERN.test(id)) return { error: `"${raw?.id}" is not a valid utility id.` };

  const kind = raw?.view?.kind;
  if (!PLUGIN_VIEWS.includes(kind)) {
    return { error: `Utility "${id}" asks for an unknown view ("${kind}").` };
  }

  const view = { kind, intro: String(raw.view.intro || '') };

  if (kind === 'rules') {
    view.rules = (Array.isArray(raw.view.rules) ? raw.view.rules : []).map((rule, index) => ({
      id: String(rule?.id || `rule-${index + 1}`),
      label: String(rule?.label || `Rule ${index + 1}`),
      help: String(rule?.help || ''),
      required: Boolean(rule?.required),
      fields: (Array.isArray(rule?.fields) ? rule.fields : []).map(normalizeField)
    }));
  } else if (kind === 'form') {
    view.fields = (Array.isArray(raw.view.fields) ? raw.view.fields : []).map(normalizeField);
  } else {
    view.html = String(raw.view.html || '');
    view.css = String(raw.view.css || '');
  }

  return {
    plugin: {
      id,
      label: String(raw.label || id),
      title: String(raw.title || raw.label || id),
      description: String(raw.description || ''),
      saves: kind !== 'html' && raw.saves !== false,
      view
    }
  };
}

/** Pide la lista al proveedor. Nunca lanza: si falla, devuelve el motivo. */
export async function loadProviderPlugins({ timeoutMs = 6000 } = {}) {
  const timeout = new Promise((resolve) => setTimeout(() => resolve({ error: 'The provider took too long to answer.' }), timeoutMs));
  const result = await Promise.race([fetchProvider('plugins'), timeout]);

  if (result.error) {
    cache = { ...cache, plugins: [], error: result.error, fetchedAt: new Date().toISOString() };
    return { ...cache, warnings: [] };
  }

  const warnings = [];
  const plugins = [];
  (Array.isArray(result.document?.plugins) ? result.document.plugins : []).forEach((raw) => {
    const normalized = normalizePlugin(raw);
    if (normalized.error) warnings.push(normalized.error);
    else plugins.push(normalized.plugin);
  });

  cache = {
    plugins,
    provider: result.document?.provider || null,
    source: result.source || null,
    configured: Boolean(result.configured),
    error: null,
    fetchedAt: new Date().toISOString()
  };
  return { ...cache, warnings };
}

export function providerPlugins() {
  return cache.plugins;
}

export function pluginsState() {
  return { ...cache, provider: cache.provider, status: providerState('plugins') };
}
