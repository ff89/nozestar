`PLUGINS.md` cubre nueve secciones: el camino de la petición y sus variables, el sobre del catálogo, las claves de cada utilidad, las tres vistas, los seis tipos de campo, la forma de lo que se guarda, un ejemplo completo listo para servir, cómo probarlo y lo que un plugin **no** puede hacer.

Lo que más conviene retener, por si no lees el resto:

**El `id` no se puede cambiar nunca.** Da nombre a `plugin-<id>.json`, así que cambiarlo equivale a perder las respuestas guardadas. Lo mismo con los `id` de las reglas y las `key` de los campos: si el proveedor los omite, la aplicación los inventa por posición (`rule-1`), y entonces reordenar la lista descoloca lo guardado. El documento insiste en ponerlos siempre explícitos.

**Los errores no se contagian.** Cada utilidad se valida por separado: una mal formada se descarta con un aviso y las demás cargan igual. Un `kind` desconocido descarta la utilidad; un `type` desconocido solo degrada el campo a `text`.

**El shadow DOM de la vista `html` no es un sandbox.** Un `<script>` insertado así no se ejecuta, pero un `onclick="…"` en línea sí. Lo digo en el documento porque es fácil dar por hecho lo contrario.

Dos notas que estaban desfasadas y he corregido de paso: el `note` del catálogo de ejemplo decía `PLUGINS_URL` cuando la variable es `PROVIDER_URL`, y un comentario de `core/providers.js` seguía hablando de la carpeta `external/`, que ahora es `provider/`.

Añadí 45 comprobaciones que extraen los ejemplos JSON del documento y los pasan por las mismas reglas que aplica `core/plugins.js` —patrón del `id`, vistas, tipos, `options` de los `select`— para que el documento no pueda quedarse mintiendo si el código cambia. 154 en total, todas pasando.

---
---

Último tramo. Dejo el código preparado para Firestore/Cloud Functions y S3, con el proveedor simulado en su propio servidor y puerto.

Listo. `dom-css-studio-produccion.zip` lleva el proyecto con la etapa 9 terminada, y `CAMBIOS.md` la sección nueva al final.

Lo esencial de esta etapa:

**Dos servidores.** `server.js` (3000) es la aplicación; `provider-server.js` (4010) es el proveedor externo simulado. `npm run dev` arranca los dos con la salida etiquetada. La aplicación ya no lee los archivos de `provider/`: los pide por HTTP, igual que pedirá los del proveedor real, así que para cambiar al de verdad basta `PROVIDER_URL=…` y se puede borrar el servidor simulado.

**Un solo sitio donde se hacen peticiones.** `public/js/core/requests.js` es el único archivo del navegador que llama a `fetch` —hay una prueba que lo verifica— y está dividido en cuatro bloques comentados: documentos, archivos, proveedor y estado. Cada uno explica qué hace hoy y qué hará en producción.

**El token.** `core/auth.js` espera a la pantalla de acceso que ya tienes; la integración es una línea: `setTokenProvider(({forceRefresh}) => firebase.auth().currentUser?.getIdToken(forceRefresh))`. Al ser una función, el token se pide en cada petición y Firebase lo renueva solo.

**El reenvío.** `server/lib/forward.js` repite la petición contra la Cloud Function tal cual: mismo método, mismos bytes (se reciben con `express.raw` precisamente para no tocarlos) y la cabecera `Authorization` intacta. No se reenvían cookies ni `host`. Quien valida y escribe en Firestore es la función.

**Los backends se eligen solos:** con `CLOUD_FUNCTIONS_URL` van las funciones, con `S3_BUCKET` el bucket, y si no hay nada, archivos locales. `.env.example` documenta cada variable y el contrato exacto que recibirá la función.

Queda pendiente a propósito el adaptador de S3: la interfaz y las llamadas del SDK están escritas paso a paso en comentarios, y mientras responde 501 explicando qué falta, así que se sigue trabajando con `UPLOADS_BACKEND=local`.

Un cambio real en el cliente: las URL de los archivos ahora las decide el servidor (`publicPrefix`), no se da por hecho `/uploads/…`. Eso es lo que hará que funcione igual con la carpeta local, con un CDN delante del bucket o con descargas firmadas.

109 pruebas pasando, 23 nuevas. Lo que sigue sin comprobarse aquí: arrancar los servidores —no hay red para instalar express— y la pasada por el navegador.



---
---

Etapa 10: Firestore a través de Cloud Functions. La guía de puesta en marcha, el contrato y el despliegue están en `FIREBASE.md`; el resumen de cambios, al final de `CAMBIOS.md`.
