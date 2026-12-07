/**
 * Controles del inspector. Cada fábrica devuelve un elemento DOM y avisa con
 *   onInput(value)  -> mientras se ajusta (vista previa en el lienzo)
 *   onCommit(value) -> al confirmar (Enter, soltar, perder foco)
 * Un valor '' significa "quitar la propiedad de esta variante".
 */

export function el(tag, attrs = {}, children = []) {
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

/* ---------- longitudes ---------- */

const UNIT_RANGES = {
  px: { max: 200, step: 1 },
  '%': { max: 100, step: 1 },
  rem: { max: 12, step: 0.25 },
  em: { max: 12, step: 0.25 },
  vw: { max: 100, step: 1 },
  vh: { max: 100, step: 1 },
  '': { max: 4, step: 0.05 } // sin unidad (line-height)
};

const UNIT_LABELS = { '': '×' };
const CUSTOM_LABEL = 'custom';

export function parseLength(value) {
  const text = String(value ?? '').trim();
  if (!text) return { num: '', unit: null, keyword: null };
  const match = text.match(/^(-?\d*\.?\d+)([a-z%]*)$/i);
  if (match) return { num: match[1], unit: match[2].toLowerCase(), keyword: null };
  return { num: '', unit: null, keyword: text };
}

/**
 * Número + unidad (+ palabras clave como auto/none) con deslizador opcional.
 * Valores no editables con estos controles (calc(), var()…) se muestran
 * como "custom" y se conservan hasta que se cambien.
 */
export function lengthControl({
  value = '',
  units = ['px', '%', 'rem', 'em'],
  keywords = [],
  slider = true,
  sliderMax = null,
  allowNegative = false,
  placeholder = '',
  compact = false,
  ariaLabel = '',
  onInput = () => {},
  onCommit = () => {}
}) {
  const parsed = parseLength(value);
  // Un 0 sin unidad en una longitud se muestra con la primera unidad (0 → 0 px)
  if (parsed.unit === '' && !units.includes('')) parsed.unit = units[0];
  let unit = parsed.unit ??(parsed.keyword && keywords.includes(parsed.keyword) ? parsed.keyword : units[0]);
  const isCustom = parsed.keyword && !keywords.includes(parsed.keyword);
  if (parsed.unit !== null && !units.includes(parsed.unit)) units = [...units, parsed.unit];

  const wrap = el('div', { className: `len-control${compact ? ' is-compact' : ''}` });
  const num = el('input', {
    type: 'number',
    className: 'len-number',
    placeholder: placeholder || (isCustom ? parsed.keyword : ''),
    'aria-label': ariaLabel || undefined
  });
  num.value = parsed.num;

  const select = el('select', { className: 'len-unit', 'aria-label': ariaLabel ? `${ariaLabel}: unit` : 'Unit' });
  units.forEach((u) => select.appendChild(el('option', { value: u, text: UNIT_LABELS[u] ?? u })));
  keywords.forEach((k) => select.appendChild(el('option', { value: k, text: k })));
  if (isCustom) select.appendChild(el('option', { value: '__custom', text: CUSTOM_LABEL }));
  select.value = isCustom ? '__custom' : unit;

  let range = null;
  const rangeSpec = () => UNIT_RANGES[unit] || UNIT_RANGES.px;
  const syncRange = () => {
    if (!range) return;
    const spec = rangeSpec();
    range.min = allowNegative ? String(-spec.max) : '0';
    range.max = String(sliderMax && unit === 'px' ? sliderMax : spec.max);
    range.step = String(spec.step);
    range.value = num.value || '0';
    range.disabled = keywords.includes(unit) || isCustomNow();
  };
  const isCustomNow = () => select.value === '__custom';

  const current = () => {
    if (isCustomNow()) return parsed.keyword;
    if (keywords.includes(select.value)) return select.value;
    if (num.value === '') return '';
    let n = Number(num.value);
    if (!allowNegative && n < 0) n = 0;
    return `${n}${select.value}`;
  };

  const syncDisabled = () => {
    num.disabled = keywords.includes(select.value) || isCustomNow();
    num.step = String(rangeSpec().step);
    if (!allowNegative) num.min = '0';
  };

  num.addEventListener('input', () => { if (range) range.value = num.value || '0'; onInput(current()); });
  num.addEventListener('change', () => onCommit(current()));
  num.addEventListener('keydown', (e) => { if (e.key === 'Enter') onCommit(current()); });

  select.addEventListener('change', () => {
    if (select.value !== '__custom') {
      unit = select.value;
      if (!keywords.includes(unit) && num.value === '') num.value = '0';
    }
    syncDisabled();
    syncRange();
    onCommit(current());
  });

  wrap.append(num, select);

  if (slider && !compact) {
    range = el('input', { type: 'range', className: 'len-range', 'aria-hidden': 'true', tabindex: '-1' });
    range.addEventListener('input', () => { num.value = range.value; onInput(current()); });
    range.addEventListener('change', () => onCommit(current()));
    const row = el('div', { className: 'len-row' }, [range, wrap]);
    syncDisabled();
    syncRange();
    return row;
  }

  syncDisabled();
  return wrap;
}

/* ---------- cajas (padding / margin) ---------- */

/** "10px 20px" -> ['10px','20px','10px','20px'] (arriba, derecha, abajo, izquierda) */
export function parseBox(value) {
  const parts = String(value ?? '').trim().split(/\s+(?![^(]*\))/).filter(Boolean);
  if (parts.length === 0) return ['', '', '', ''];
  const [t, r = t, b = t, l = r] = parts;
  return [t, r, b, l];
}

/** Shorthand mínimo; los lados vacíos cuentan como 0 si hay alguno definido. */
export function formatBox(sides) {
  if (sides.every((s) => !s)) return '';
  const [t, r, b, l] = sides.map((s) => s || '0');
  if (t === r && r === b && b === l) return t;
  if (t === b && r === l) return `${t} ${r}`;
  if (r === l) return `${t} ${r} ${b}`;
  return `${t} ${r} ${b} ${l}`;
}

const SIDE_LABELS = ['Top', 'Right', 'Bottom', 'Left'];

export function boxControl({ value = '', units, keywords = [], allowNegative = false, onInput = () => {}, onCommit = () => {} }) {
  const wrap = el('div', { className: 'box-control' });
  let sides = parseBox(value);
  let linked = sides.every((s) => s === sides[0]);

  const render = () => {
    wrap.innerHTML = '';
    const toggle = el('button', {
      type: 'button',
      className: `btn-mini box-link${linked ? '' : ' is-on'}`,
      text: linked ? 'Per side' : 'All equal',
      'aria-pressed': String(!linked)
    });
    toggle.addEventListener('click', () => {
      linked = !linked;
      if (linked) sides = [sides[0], sides[0], sides[0], sides[0]];
      render();
      if (linked) onCommit(formatBox(sides));
    });

    if (linked) {
      wrap.appendChild(lengthControl({
        value: sides[0],
        units,
        keywords,
        allowNegative,
        sliderMax: 120,
        onInput: (v) => { sides = [v, v, v, v]; onInput(formatBox(sides)); },
        onCommit: (v) => { sides = [v, v, v, v]; onCommit(formatBox(sides)); }
      }));
    } else {
      const grid = el('div', { className: 'box-sides' });
      sides.forEach((side, i) => {
        const control = lengthControl({
          value: side,
          units,
          keywords,
          allowNegative,
          compact: true,
          ariaLabel: SIDE_LABELS[i],
          onInput: (v) => { sides[i] = v; onInput(formatBox(sides)); },
          onCommit: (v) => { sides[i] = v; onCommit(formatBox(sides)); }
        });
        grid.appendChild(el('label', { className: 'box-side' }, [el('span', { text: SIDE_LABELS[i] }), control]));
      });
      wrap.appendChild(grid);
    }
    wrap.appendChild(toggle);
  };

  render();
  return wrap;
}

/* ---------- color ---------- */

function toHex(value) {
  const text = String(value || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(text)) return text.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(text)) return `#${text.slice(1).split('').map((c) => c + c).join('')}`.toLowerCase();
  const rgb = text.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgb) return `#${rgb.slice(1, 4).map((n) => Math.min(255, Number(n)).toString(16).padStart(2, '0')).join('')}`;
  return null;
}

export function colorControl({ value = '', onInput = () => {}, onCommit = () => {} }) {
  const wrap = el('div', { className: 'color-control' });
  const swatch = el('input', { type: 'color', 'aria-label': 'Pick a color' });
  swatch.value = toHex(value) || '#000000';
  const text = el('input', { type: 'text', className: 'color-text', placeholder: 'not set', spellcheck: 'false' });
  text.value = value || '';

  swatch.addEventListener('input', () => { text.value = swatch.value; onInput(swatch.value); });
  swatch.addEventListener('change', () => onCommit(swatch.value));
  text.addEventListener('change', () => {
    const hex = toHex(text.value);
    if (hex) swatch.value = hex;
    onCommit(text.value.trim());
  });
  text.addEventListener('keydown', (e) => { if (e.key === 'Enter') text.dispatchEvent(new Event('change')); });

  wrap.append(swatch, text);
  return wrap;
}

/* ---------- selección ---------- */

/**
 * Lista desplegable. `options` admite grupos ({ group, options: [...] }) y
 * `fontPreview` pinta cada opción con su propia tipografía.
 */
export function selectControl({ value = '', options = [], placeholder = 'Inherited', fontPreview = false, onCommit = () => {} }) {
  const select = el('select', { className: 'inspector-select' });
  select.appendChild(el('option', { value: '', text: placeholder }));
  let found = value === '';

  const addOption = (parent, opt) => {
    if (!opt) return;
    const option = el('option', { value: opt.value, text: opt.label });
    if (fontPreview && opt.value) option.style.fontFamily = opt.value;
    parent.appendChild(option);
    if (opt.value === value) found = true;
  };

  options.forEach((entry) => {
    if (entry && Array.isArray(entry.options)) {
      const group = el('optgroup', { label: entry.group });
      entry.options.forEach((opt) => addOption(group, opt));
      select.appendChild(group);
      return;
    }
    addOption(select, entry);
  });

  if (!found) select.appendChild(el('option', { value, text: `${value} (${CUSTOM_LABEL})` }));
  select.value = value;
  select.addEventListener('change', () => onCommit(select.value));
  return select;
}

/** Valores de una lista con grupos, en plano. */
export function flattenOptions(options = []) {
  return options.flatMap((entry) => (entry && Array.isArray(entry.options)
    ? entry.options.map((opt) => opt.value)
    : [entry?.value]));
}

export function segmentedControl({ value = '', options = [], allowClear = true, onCommit = () => {} }) {
  const wrap = el('div', { className: 'segmented', role: 'group' });
  options.forEach((opt) => {
    const active = opt.value === value;
    const btn = el('button', {
      type: 'button',
      className: `segmented-btn${active ? ' is-active' : ''}`,
      text: opt.label,
      title: opt.title || opt.label,
      'aria-pressed': String(active)
    });
    btn.addEventListener('click', () => onCommit(active && allowClear ? '' : opt.value));
    wrap.appendChild(btn);
  });
  return wrap;
}

/* ---------- fila de propiedad ---------- */

/**
 * Etiqueta + control. Si la variante activa define la propiedad (isOwn),
 * muestra un punto y un botón para quitarla y volver al valor heredado.
 */
export function propertyRow({ label, control, isOwn = false, onReset = null, hint = '' }) {
  const head = el('div', { className: 'prop-head' }, [
    el('span', {
      className: `prop-label${isOwn ? ' is-own' : ''}`,
      text: label,
      title: isOwn ? 'Set in this state and width' : 'Inherited or default value'
    })
  ]);
  if (isOwn && onReset) {
    head.appendChild(el('button', {
      type: 'button',
      className: 'prop-reset',
      title: 'Remove this value (back to the inherited one)',
      text: 'Remove',
      onclick: onReset
    }));
  }
  return el('div', { className: 'control-row prop-row' }, [
    head,
    control,
    hint ? el('p', { className: 'special-hint', text: hint }) : null
  ]);
}
