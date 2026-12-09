import { el, formatBytes, notify } from './dom.js';
import {
  refreshUploads,
  uploadedImages,
  uploadsState,
  uploadDerived,
  isUploadUrl,
  uploadNameFromUrl,
  originalUrlFor
} from './uploads.js';

/**
 * Elegir y editar imágenes, compartido por Appearance y Header.
 *
 * El selector muestra lo que hay en /uploads y, además, deja pegar una URL de
 * fuera. El editor (opacidad y desenfoque) se aplica de verdad sobre los
 * píxeles con un <canvas> y sube el resultado como una versión nueva: el
 * servidor borra las ediciones anteriores de ese mismo original.
 */

/* ---------- selector ---------- */

export async function pickImageUrl({ currentUrl = '', title = 'Choose an image' } = {}) {
  await refreshUploads();

  return new Promise((resolve) => {
    const dialog = el('dialog', { className: 'image-picker' });
    const close = (value) => {
      dialog.close();
      dialog.remove();
      resolve(value);
    };

    const images = uploadedImages();
    const state = uploadsState();

    const grid = el('div', { className: 'image-picker-grid' });
    if (state.error) {
      grid.appendChild(el('p', { className: 'doc-error', text: `The uploaded files could not be read: ${state.error}` }));
    } else if (images.length === 0) {
      grid.appendChild(el('p', { className: 'special-hint', text: 'No files uploaded yet. Open the Uploads tool to add some.' }));
    } else {
      images.forEach((file) => {
        const card = el('button', {
          type: 'button',
          className: `image-picker-item${file.url === currentUrl ? ' is-current' : ''}`,
          title: `${file.name} · ${formatBytes(file.bytes)}`,
          onclick: () => close(file.url)
        }, [
          el('img', { src: file.url, alt: file.name, loading: 'lazy' }),
          el('span', { className: 'image-picker-name', text: file.name }),
          file.isEdited ? el('span', { className: 'image-picker-badge', text: 'edited' }) : null
        ]);
        grid.appendChild(card);
      });
    }

    const urlInput = el('input', { type: 'text', placeholder: 'https://… or /img/photo.jpg', spellcheck: 'false' });
    urlInput.value = currentUrl && !isUploadUrl(currentUrl) ? currentUrl : '';

    dialog.append(
      el('header', { className: 'save-header' }, [
        el('h2', { text: title }),
        el('button', { type: 'button', className: 'btn-mini', text: 'Close', onclick: () => close(null) })
      ]),
      el('div', { className: 'image-picker-body' }, [
        el('h3', { text: `Uploaded files (${images.length})` }),
        grid,
        el('h3', { text: 'Or use an external URL' }),
        el('div', { className: 'inline-action-row' }, [
          urlInput,
          el('button', {
            type: 'button',
            className: 'btn btn-secondary',
            text: 'Use this URL',
            onclick: () => close(urlInput.value.trim() || null)
          })
        ]),
        currentUrl
          ? el('button', {
            type: 'button',
            className: 'btn-mini',
            text: 'Remove the current image',
            onclick: () => close('')
          })
          : null
      ])
    );

    dialog.addEventListener('cancel', (event) => { event.preventDefault(); close(null); });
    document.body.appendChild(dialog);
    dialog.showModal();
  });
}

/* ---------- edición ---------- */

export const DEFAULT_EDIT = { opacity: 1, blur: 0 };

export function normalizeEdit(edit) {
  const opacity = Number(edit?.opacity);
  const blur = Number(edit?.blur);
  return {
    opacity: Number.isFinite(opacity) ? Math.min(1, Math.max(0.05, opacity)) : 1,
    blur: Number.isFinite(blur) ? Math.min(40, Math.max(0, blur)) : 0
  };
}

export function hasEdit(edit) {
  const { opacity, blur } = normalizeEdit(edit);
  return opacity < 1 || blur > 0;
}

/** Filtro CSS equivalente, para la vista previa del inspector. */
export function editFilterCss(edit) {
  const { opacity, blur } = normalizeEdit(edit);
  const parts = [];
  if (blur > 0) parts.push(`blur(${blur}px)`);
  if (opacity < 1) parts.push(`opacity(${opacity})`);
  return parts.join(' ') || 'none';
}

/** Solo se puede hornear lo que está en nuestro servidor (el canvas se mancha con imágenes de fuera). */
export function canBake(url) {
  return isUploadUrl(url);
}

/**
 * Carga una imagen para dibujarla en un canvas. Los archivos subidos se sirven
 * desde este mismo dominio (/uploads/ en local, /api/uploads/…/content con
 * Firebase Storage), así que el canvas no queda "manchado" y no hace falta CORS.
 */
function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('the image could not be loaded; reload the page and try again'));
    image.src = url;
  });
}

function canvasToBlob(canvas, type) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('the image could not be encoded'))), type, 0.92);
  });
}

/**
 * Aplica opacidad y desenfoque sobre los píxeles del ORIGINAL (no de la última
 * versión, para que las ediciones no se acumulen) y sube el resultado.
 * Devuelve { url, name, replaced } o { error }.
 */
export async function bakeImageEdit({ sourceUrl, edit }) {
  // La lista dice qué archivo es original y cuál una edición suya
  await refreshUploads();
  const original = originalUrlFor(sourceUrl);
  if (!canBake(original)) {
    return { error: 'Only uploaded images can be edited. Upload it in the Uploads tool first.' };
  }

  const { opacity, blur } = normalizeEdit(edit);
  if (opacity === 1 && blur === 0) return { error: 'Nothing to apply: change the opacity or the blur first.' };

  let image;
  try {
    image = await loadImage(original);
  } catch (err) {
    return { error: `The image could not be opened (${err.message}).` };
  }

  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  if (!width || !height) return { error: 'The image has no usable size (an SVG without width cannot be edited).' };

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { error: 'This browser cannot process images.' };

  ctx.filter = editFilterCss({ opacity, blur });
  // Se dibuja algo más grande que el lienzo para que el desenfoque no deje
  // un borde transparente alrededor
  const bleed = Math.ceil(blur * 2);
  ctx.drawImage(image, -bleed, -bleed, width + bleed * 2, height + bleed * 2);

  // Por el nombre, no por la URL: las de Storage terminan en /content?project=…
  const originalName = uploadNameFromUrl(original) || original;
  const keepsAlpha = opacity < 1 || /\.(png|webp|gif|avif)$/i.test(originalName);
  const type = keepsAlpha ? 'image/png' : 'image/jpeg';
  const extension = keepsAlpha ? '.png' : '.jpg';

  let blob;
  try {
    blob = await canvasToBlob(canvas, type);
  } catch (err) {
    const tainted = err?.name === 'SecurityError';
    return {
      error: tainted
        ? 'The browser blocked reading the image. Reload the page and try again.'
        : `The edited image could not be created (${err.message}).`
    };
  }

  const result = await uploadDerived(blob, {
    derivedFrom: originalName,
    extension,
    type
  });
  if (result.error) return result;

  if (result.replaced?.length) {
    notify(`Saved as ${result.name}; ${result.replaced.length} earlier version(s) removed.`, 'success');
  }
  return { ...result, originalUrl: original };
}
