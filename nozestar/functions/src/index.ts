import {onRequest} from "firebase-functions/v2/https";
import {initializeApp} from "firebase-admin/app";
import {getAuth} from "firebase-admin/auth";
import {
  DocumentData,
  FieldValue,
  getFirestore,
  Timestamp,
} from "firebase-admin/firestore";
import express, {NextFunction, Request, Response} from "express";

/*
 * Única pieza que habla con Firestore. El servidor Express le reenvía las
 * peticiones del navegador TAL CUAL, con la cabecera Authorization intacta;
 * aquí se valida el token de Firebase, se extrae el `uid` y se
 * lee/escribe en
 * Firestore, siempre aislado por ese usuario y por el proyecto activo.
 * Modelo:
 *   users/{uid}/projects/{projectId}/docs/{kind}
 * El proyecto activo viaja en la cabecera `x-project-id`; si no llega,
 * "default".
 */

initializeApp();
const db = getFirestore();
const auth = getAuth();

const REGION = process.env.FUNCTION_REGION || "europe-west1";

/**
 * Clave compartida servidor ↔ función (defensa en profundidad).
 * INERTE hasta que se defina API_SECRET_KEY: así se activa más adelante sin
 * tocar este archivo. Cuando se ponga, el backend Express debe enviar la
 * cabecera X-Backend-Key con el mismo valor; el navegador NUNCA la tiene.
 */
const BACKEND_KEY = process.env.API_SECRET_KEY || "";

interface AuthedRequest extends Request {
  uid: string;
  userEmail: string | null;
  userName: string | null;
  userPhoto: string | null;
}

interface DocumentKind {
  key: string;
  fileName: string;
  format: string;
  label: string;
}

const DOCUMENT_KINDS: Record<string, {format: string; label: string}> = {
  site: {format: "dom-css-studio.site", label: "Pages"},
  body: {format: "dom-css-studio.body-project", label: "Appearance"},
  header: {format: "dom-css-studio.header", label: "Header"},
  custom: {format: "dom-css-studio.custom-html", label: "Custom HTML"},
};

const PLUGIN_KIND = /^plugin-[a-z0-9][a-z0-9-]{0,39}$/;

/**
 * Normaliza un parámetro de ruta a string simple.
 * @param {string | string[] | undefined} value Valor de req.params.
 * @return {string} Cadena resultante.
 */
const paramString = (value: string | string[] | undefined): string =>
  Array.isArray(value) ? value[0] || "" : value || "";

const kindOf = (rawKind: string): DocumentKind | null => {
  const key = String(rawKind || "").toLowerCase();
  if (Object.prototype.hasOwnProperty.call(DOCUMENT_KINDS, key)) {
    return {key, fileName: `${key}.json`, ...DOCUMENT_KINDS[key]};
  }
  if (PLUGIN_KIND.test(key)) {
    return {
      key,
      fileName: `${key}.json`,
      format: "dom-css-studio.plugin",
      label: `Plugin ${key.slice(7)}`,
    };
  }
  return null;
};

/**
 * Id de proyecto admitido en la cabecera; cualquier cosa rara -> "default".
 * @param {Request} req Petición HTTP entrante.
 * @return {string} Identificador de proyecto válido.
 */
const projectIdOf = (req: Request): string => {
  const raw = String(req.get("x-project-id") || "default").trim();
  return /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(raw) ? raw : "default";
};

const userRef = (uid: string) => db.collection("users").doc(uid);
const projectsRef = (uid: string) => userRef(uid).collection("projects");
const docsRef = (uid: string, projectId: string) =>
  projectsRef(uid).doc(projectId).collection("docs");

const tsToIso = (ts: unknown): string | null => {
  if (!ts) return null;
  if (ts instanceof Timestamp) return ts.toDate().toISOString();
  if (typeof ts === "string") return ts;
  return null;
};

/**
 * Datos de cabecera de un documento, para el panel Home (igual que en local).
 * @param {DocumentData | undefined} doc Documento de Firestore.
 * @return {object} Resumen del documento con metadatos y estadísticas.
 */
const summarize = (doc: DocumentData | undefined) => {
  const stats: Record<string, unknown> = {...(doc?.project?.stats || {})};
  if (Array.isArray(doc?.pages) && stats.pages === undefined) {
    stats.pages = doc?.pages.length;
  }
  if (Array.isArray(doc?.sections) && stats.sections === undefined) {
    stats.sections = doc?.sections.length;
  }
  if (doc?.classes && stats.classes === undefined) {
    stats.classes = Object.keys(doc.classes).length;
  }
  return {
    format: doc?.format || null,
    schemaVersion: doc?.schemaVersion || null,
    generator: doc?.generator?.version || null,
    project: doc?.project?.name || null,
    savedAt: doc?.project?.savedAt || doc?.project?.exportedAt || null,
    stats,
  };
};

const slugId = (text: string): string => {
  const slug = String(text || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return slug || "project";
};

/**
 * Crea/actualiza el documento del usuario. createdAt solo la primera vez.
 * @param {AuthedRequest} req Petición autenticada con datos del usuario.
 * @return {Promise<void>}
 */
const ensureUser = async (req: AuthedRequest): Promise<void> => {
  const ref = userRef(req.uid);
  const snap = await ref.get();
  const data: DocumentData = {
    email: req.userEmail,
    displayName: req.userName,
    photoURL: req.userPhoto,
    updatedAt: FieldValue.serverTimestamp(),
  };
  if (!snap.exists) data.createdAt = FieldValue.serverTimestamp();
  await ref.set(data, {merge: true});
};

/**
 * Garantiza que el proyecto existe antes de escribir dentro.
 * @param {string} uid Identificador del usuario.
 * @param {string} projectId Identificador del proyecto.
 * @param {string=} nameHint Nombre sugerido si se crea el proyecto.
 * @return {Promise<void>}
 */
const ensureProject = async (
  uid: string,
  projectId: string,
  nameHint?: string,
): Promise<void> => {
  const ref = projectsRef(uid).doc(projectId);
  const snap = await ref.get();
  if (!snap.exists) {
    await ref.set({
      name: nameHint || (projectId === "default" ? "My project" : projectId),
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
};

/* ---------- middlewares ---------- */

/**
 * Comprueba la clave del backend si está configurada; si no, no hace nada.
 * @param {Request} req Petición HTTP entrante.
 * @param {Response} res Respuesta HTTP.
 * @param {NextFunction} next Siguiente middleware de Express.
 * @return {void}
 */
const requireBackendKey = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  if (!BACKEND_KEY || req.get("x-backend-key") === BACKEND_KEY) {
    next();
    return;
  }
  res.status(403).json({ok: false, error: "Forbidden.", code: "backend-key"});
};

/**
 * Valida el idToken de Firebase y deja el usuario en la petición.
 * @param {Request} req Petición HTTP entrante.
 * @param {Response} res Respuesta HTTP.
 * @param {NextFunction} next Siguiente middleware de Express.
 * @return {Promise<void>}
 */
const authenticate = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const header = req.get("authorization") || "";
  const match = header.match(/^Bearer (.+)$/i);
  if (!match) {
    res.status(401).json({
      ok: false,
      error: "Sign in again: the request carried no credentials.",
      code: "missing-auth",
    });
    return;
  }
  try {
    const decoded = await auth.verifyIdToken(match[1]);
    const authed = req as AuthedRequest;
    authed.uid = decoded.uid;
    authed.userEmail = decoded.email || null;
    authed.userName = (decoded.name as string) || null;
    authed.userPhoto = (decoded.picture as string) || null;
    next();
  } catch (error) {
    console.warn("[functions] Token verification failed:", error);
    res.status(401).json({
      ok: false,
      error: "Your session is no longer valid: sign in again.",
      code: "invalid-token",
    });
  }
};

/* ---------- app ---------- */

const app = express();
app.use(express.json({limit: "25mb"}));
app.use(requireBackendKey);
app.use(authenticate);

/* ===== Documentos del proyecto ===== */

app.get("/documents", async (req: Request, res: Response) => {
  const authed = req as AuthedRequest;
  await ensureUser(authed);
  const projectId = projectIdOf(req);
  const snap = await docsRef(authed.uid, projectId).get();

  const files: unknown[] = [];
  snap.forEach((doc) => {
    const kind = kindOf(doc.id);
    if (!kind) return;
    const data = doc.data();
    files.push({
      kind: kind.key,
      label: kind.label,
      fileName: kind.fileName,
      bytes: data.bytes || 0,
      modifiedAt: tsToIso(data.savedAt),
      summary: data.summary || summarize(data.document),
    });
  });

  // No se devuelve uid ni projectId: la respuesta no filtra rutas internas.
  res.json({ok: true, folder: "projects", files});
});

app.get("/documents/:kind", async (req: Request, res: Response) => {
  const rawKind = paramString(req.params.kind);
  const kind = kindOf(rawKind);
  if (!kind) {
    res.status(404).json({
      ok: false,
      error: `Unknown document "${rawKind}".`,
    });
    return;
  }

  const authed = req as AuthedRequest;
  await ensureUser(authed);
  const projectId = projectIdOf(req);
  const snap = await docsRef(authed.uid, projectId).doc(kind.key).get();

  if (!snap.exists) {
    res.json({ok: true, kind: kind.key, found: false, fileName: kind.fileName});
    return;
  }
  const data = snap.data() as DocumentData;
  res.json({
    ok: true,
    kind: kind.key,
    found: true,
    fileName: kind.fileName,
    bytes: data.bytes || 0,
    modifiedAt: tsToIso(data.savedAt),
    document: data.document,
  });
});

app.post("/documents/:kind", async (req: Request, res: Response) => {
  const rawKind = paramString(req.params.kind);
  const kind = kindOf(rawKind);
  if (!kind) {
    res.status(404).json({
      ok: false,
      error: `Unknown document "${rawKind}".`,
    });
    return;
  }

  const content = (req.body as {content?: unknown})?.content;
  if (typeof content !== "string" || !content.trim()) {
    res.status(400).json({
      ok: false,
      error: "The request carried no document content.",
    });
    return;
  }

  let parsed: DocumentData;
  try {
    parsed = JSON.parse(content) as DocumentData;
  } catch {
    res.status(400).json({ok: false, error: "The document is not valid JSON."});
    return;
  }
  if (!parsed || typeof parsed.format !== "string") {
    res.status(400).json({
      ok: false,
      error: "The document has no \"format\" field.",
    });
    return;
  }
  if (kind.format && parsed.format !== kind.format) {
    res.status(400).json({
      ok: false,
      error: `Unexpected format for ${kind.fileName} ` +
        `(expected "${kind.format}").`,
    });
    return;
  }

  const authed = req as AuthedRequest;
  await ensureUser(authed);
  const projectId = projectIdOf(req);
  await ensureProject(authed.uid, projectId);

  const bytes = Buffer.byteLength(content, "utf8");
  await docsRef(authed.uid, projectId).doc(kind.key).set({
    kind: kind.key,
    format: parsed.format,
    document: parsed,
    summary: summarize(parsed),
    bytes,
    savedAt: FieldValue.serverTimestamp(),
  });
  await projectsRef(authed.uid).doc(projectId).set(
    {updatedAt: FieldValue.serverTimestamp()},
    {merge: true},
  );

  res.json({
    ok: true,
    kind: kind.key,
    // Ruta genérica, sin uid ni projectId
    file: `projects/${kind.fileName}`,
    fileName: kind.fileName,
    bytes,
    savedAt: new Date().toISOString(),
  });
});

/* ===== Proyectos (paneles administrativos) ===== */

app.get("/projects", async (req: Request, res: Response) => {
  const authed = req as AuthedRequest;
  await ensureUser(authed);
  let snap = await projectsRef(authed.uid).get();

  if (snap.empty) {
    await ensureProject(authed.uid, "default", "My project");
    snap = await projectsRef(authed.uid).get();
  }

  const projects = snap.docs.map((d) => ({
    id: d.id,
    name: d.data().name || d.id,
    createdAt: tsToIso(d.data().createdAt),
    updatedAt: tsToIso(d.data().updatedAt),
  }));
  projects.sort((a, b) =>
    String(a.createdAt || "").localeCompare(String(b.createdAt || "")),
  );

  res.json({ok: true, projects});
});

app.post("/projects", async (req: Request, res: Response) => {
  const authed = req as AuthedRequest;
  await ensureUser(authed);
  const name = String((req.body as {name?: unknown})?.name || "").trim() ||
    "Untitled project";
  const id = `${slugId(name)}-${Date.now().toString(36).slice(-5)}`;

  await projectsRef(authed.uid).doc(id).set({
    name,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  res.json({ok: true, project: {id, name}});
});

app.patch("/projects/:projectId", async (req: Request, res: Response) => {
  const name = String((req.body as {name?: unknown})?.name || "").trim();
  if (!name) {
    res.status(400).json({ok: false, error: "A project name is required."});
    return;
  }

  const projectId = paramString(req.params.projectId);
  const authed = req as AuthedRequest;
  const ref = projectsRef(authed.uid).doc(projectId);
  if (!(await ref.get()).exists) {
    res.status(404).json({ok: false, error: "Project not found."});
    return;
  }

  await ref.set({name, updatedAt: FieldValue.serverTimestamp()}, {merge: true});
  res.json({ok: true, project: {id: projectId, name}});
});

app.delete("/projects/:projectId", async (req: Request, res: Response) => {
  const projectId = paramString(req.params.projectId);
  const authed = req as AuthedRequest;
  const ref = projectsRef(authed.uid).doc(projectId);
  if (!(await ref.get()).exists) {
    res.status(404).json({ok: false, error: "Project not found."});
    return;
  }

  const docs = await ref.collection("docs").get();
  const batch = db.batch();
  docs.forEach((doc) => batch.delete(doc.ref));
  batch.delete(ref);
  await batch.commit();

  res.json({ok: true, id: projectId});
});

/* ---------- errores ---------- */

// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error("[functions]", err);
  res.status(500).json({
    ok: false,
    error: "Unexpected server error in the function.",
  });
});

export const EditorCSSAdmin436fgbrhx = onRequest({region: REGION}, app);
