/**
 * Utilidades de interfaz compartidas por el armazón y por las herramientas.
 * Nada aquí conoce el modelo: solo DOM y avisos.
 */

export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  Object.entries(attrs).forEach(([key, value]) => {
    if (value === undefined || value === null || value === false) return;
    if (key === 'className') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'html') node.innerHTML = value;
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? '' : value);
  });
  (Array.isArray(children) ? children : [children]).forEach((child) => {
    if (child === null || child === undefined || child === false) return;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  });
  return node;
}

export function clear(node) {
  if (node) node.innerHTML = '';
  return node;
}

/** Aviso flotante abajo a la derecha. tone: info | success | warning | error */
export function notify(message, tone = 'info') {
  const region = document.getElementById('toast-region');
  if (!region) return;
  const toast = el('div', { className: `toast is-${tone}`, text: message });
  region.appendChild(toast);
  setTimeout(() => toast.classList.add('is-leaving'), 3800);
  setTimeout(() => toast.remove(), 4300);
}

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  const fixed = (value) => value.toFixed(1).replace(/\.0$/, '');
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${fixed(n / 1024)} kB`;
  if (n < 1024 ** 3) return `${fixed(n / 1024 ** 2)} MB`;
  return `${fixed(n / 1024 ** 3)} GB`;
}

/** "2 minutes ago" a partir de una fecha ISO. */
export function formatSince(isoDate) {
  if (!isoDate) return 'never';
  const then = new Date(isoDate).getTime();
  if (Number.isNaN(then)) return 'unknown';
  const seconds = Math.max(0, Math.round((Date.now() - then) / 1000));
  if (seconds < 45) return 'just now';
  const units = [
    ['minute', 60],
    ['hour', 3600],
    ['day', 86400]
  ];
  let label = 'minute';
  let size = 60;
  units.forEach(([name, length]) => {
    if (seconds >= length) { label = name; size = length; }
  });
  const value = Math.round(seconds / size);
  return `${value} ${label}${value === 1 ? '' : 's'} ago`;
}

/**
 * Diálogo modal sencillo con campos de texto. Devuelve los valores o null.
 * Lo usan las herramientas para pedir datos (p. ej. el nombre de una página).
 */
export function openPrompt({ title, fields = [], confirmLabel = 'Create', cancelLabel = 'Cancel' }) {
  return new Promise((resolve) => {
    const inputs = new Map();
    const dialog = el('dialog', { className: 'prompt-dialog' });

    const form = el('form', { method: 'dialog', className: 'prompt-form' });
    form.appendChild(el('h2', { text: title }));

    fields.forEach((field) => {
      const input = el('input', {
        type: 'text',
        id: `prompt-${field.key}`,
        placeholder: field.placeholder || '',
        spellcheck: 'false'
      });
      input.value = field.value || '';
      inputs.set(field.key, input);
      form.appendChild(el('div', { className: 'control-row' }, [
        el('label', { for: `prompt-${field.key}`, text: field.label }),
        input,
        field.hint ? el('p', { className: 'special-hint', text: field.hint }) : null
      ]));
    });

    const error = el('p', { className: 'behavior-error', hidden: true, role: 'alert' });
    form.appendChild(error);

    const cancel = el('button', { type: 'button', className: 'btn btn-secondary', text: cancelLabel });
    const confirm = el('button', { type: 'submit', className: 'btn btn-primary', text: confirmLabel });
    form.appendChild(el('div', { className: 'prompt-actions' }, [cancel, confirm]));

    const close = (value) => {
      dialog.close();
      dialog.remove();
      resolve(value);
    };

    cancel.addEventListener('click', () => close(null));
    dialog.addEventListener('cancel', (event) => { event.preventDefault(); close(null); });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const values = {};
      inputs.forEach((input, key) => { values[key] = input.value.trim(); });
      const required = fields.find((f) => f.required && !values[f.key]);
      if (required) {
        error.hidden = false;
        error.textContent = `${required.label} is required.`;
        inputs.get(required.key).focus();
        return;
      }
      close(values);
    });

    dialog.appendChild(form);
    document.body.appendChild(dialog);
    dialog.showModal();
    inputs.values().next().value?.focus();
  });
}
