import express from 'express';

/**
 * Sesión para ver los archivos subidos.
 *
 * Las imágenes se muestran con <img src="/api/uploads/<nombre>/content">, y una
 * etiqueta <img> no puede mandar la cabecera Authorization. Por eso, al entrar,
 * el navegador deja aquí su token de Firebase y este servidor lo guarda en una
 * cookie:
 *   · HttpOnly          JavaScript no puede leerla
 *   · SameSite=Strict   no viaja en peticiones que empiezan en otro sitio
 *   · Path=/api/uploads solo se envía a las rutas de archivos
 *   · Secure            en https
 *   · Max-Age           lo que le queda al token (como mucho una hora)
 *
 * Este servidor NO valida el token (como en el resto de rutas): solo comprueba
 * que tiene forma de token y lo pasa como Authorization a la Cloud Function al
 * pedir el contenido de un archivo. Quien lo valida es la función.
 *
 *   POST   /api/session   Authorization: Bearer <idToken>  -> { ok, expiresIn }
 *   DELETE /api/session   borra la cookie (al cerrar sesión)
 */
export const MEDIA_COOKIE = 'dcs_media';
export const MEDIA_COOKIE_PATH = '/api/uploads';

/**
 * Tres partes base64url separadas por puntos: la forma de un JWT. La firma
 * puede ir vacía (los tokens del emulador de Auth no la llevan); la validez la
 * decide la función.
 */
const JWT_SHAPE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$/;
const MAX_TOKEN_LENGTH = 3500; // por debajo del límite de 4 kB de una cookie
const MAX_AGE_SECONDS = 3600;

/** Segundos que le quedan al token según su campo exp (sin validar la firma). */
function secondsLeft(token) {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    const left = Math.floor(Number(payload.exp) - Date.now() / 1000);
    return Number.isFinite(left) ? Math.min(Math.max(left, 0), MAX_AGE_SECONDS) : 0;
  } catch {
    return 0;
  }
}

function isHttps(req) {
  const forwarded = String(req.get('x-forwarded-proto') || '').split(',')[0].trim();
  return req.secure || forwarded === 'https';
}

function cookieOptions(req) {
  return { httpOnly: true, sameSite: 'strict', path: MEDIA_COOKIE_PATH, secure: isHttps(req) };
}

/** Lee una cookie de la cabecera Cookie (sin dependencias). */
export function readCookie(req, name) {
  const header = req.get('cookie') || '';
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    if (part.slice(0, index).trim() !== name) continue;
    const value = part.slice(index + 1).trim();
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return '';
}

/** Token de la cookie, solo si tiene forma de token. */
export function mediaToken(req) {
  const token = readCookie(req, MEDIA_COOKIE);
  return token && token.length <= MAX_TOKEN_LENGTH && JWT_SHAPE.test(token) ? token : '';
}

export function sessionRouter() {
  const router = express.Router();

  router.post('/', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const match = String(req.get('authorization') || '').match(/^Bearer (.+)$/i);
    const token = match ? match[1].trim() : '';
    if (!token || token.length > MAX_TOKEN_LENGTH || !JWT_SHAPE.test(token)) {
      return res.status(401).json({ ok: false, error: 'Sign in again: the request carried no credentials.', code: 'missing-auth' });
    }
    const expiresIn = secondsLeft(token);
    if (!expiresIn) {
      return res.status(401).json({ ok: false, error: 'Your session has expired. Sign in again.', code: 'expired' });
    }
    res.cookie(MEDIA_COOKIE, token, { ...cookieOptions(req), maxAge: expiresIn * 1000 });
    return res.json({ ok: true, expiresIn });
  });

  router.delete('/', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.clearCookie(MEDIA_COOKIE, cookieOptions(req));
    res.json({ ok: true });
  });

  return router;
}
