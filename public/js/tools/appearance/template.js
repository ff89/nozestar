/**
 * Marcado de la herramienta Appearance.
 *
 * Se inyecta al montarla, así que el armazón no arrastra el editor en su HTML.
 * Ya no incluye la barra superior del editor: el nombre del proyecto y el
 * guardado viven en el armazón, y la gestión de páginas en la herramienta Pages.
 */
export const APPEARANCE_TEMPLATE = `
<div class="app-layout">
  <!-- Columna Izquierda: Árbol de Nodos -->
  <aside id="panel-left" class="panel panel-left">
    <div class="panel-header">
      <h2>Structure</h2>
      <button id="btn-toggle-left" class="btn-collapse" type="button" aria-expanded="true">Hide</button>
    </div>

    <!-- Selector de páginas (solo conmuta: crear y borrar está en Pages) -->
    <div id="pages-bar" class="pages-bar"></div>

    <!-- Añadir elementos (se genera desde el catálogo de nodeFactory.js) -->
    <details class="add-node-toolbar" open>
      <summary class="toolbar-label">Add elements</summary>
      <div id="add-node-groups" class="add-node-groups"></div>
      <p id="add-node-hint" class="add-node-hint" role="status" aria-live="polite"></p>
    </details>

    <!-- Contenedor donde se renderizará el árbol jerárquico -->
    <div id="dom-tree-container" class="panel-content tree-container"></div>
  </aside>

  <!-- Columna Central: Lienzo (Canvas) -->
  <main class="canvas-area">
    <div class="canvas-toolbar">
      <span id="selected-breadcrumb">Nothing selected</span>
      <div class="canvas-panel-toggles">
        <div class="settings-dropdown">
          <button id="btn-settings" class="btn-mini" type="button" aria-expanded="false" aria-controls="settings-menu">
            View width
          </button>
          <div id="settings-menu" class="settings-menu" hidden>
            <div class="settings-section">
              <span class="settings-label">Width presets</span>
              <div class="preset-buttons">
                <button class="btn-preset is-active" type="button" data-width="full">Fluid</button>
                <button class="btn-preset" type="button" data-width="1440">1440px</button>
                <button class="btn-preset" type="button" data-width="1280">1280px</button>
                <button class="btn-preset" type="button" data-width="768">Tablet (768)</button>
                <button class="btn-preset" type="button" data-width="375">Mobile (375)</button>
              </div>
            </div>

            <div class="settings-section">
              <label for="max-width-input" class="settings-label">
                Maximum width (px, 0 = no limit)
              </label>
              <div class="max-width-row">
                <input id="max-width-input" type="number" min="0" max="3840" step="10" value="0">
                <button id="btn-reset-width" class="btn-mini" type="button">Fluid</button>
              </div>
            </div>

            <p class="settings-note">Each width edits its own media query. On mobile, columns and rows stack unless you change that width.</p>
          </div>
        </div>
        <button id="quick-toggle-left" class="btn-mini" type="button">Tree: Hide</button>
        <button id="quick-toggle-right" class="btn-mini" type="button">Inspector: Hide</button>
      </div>
    </div>
    <div class="canvas-wrapper">
      <div id="canvas-root" class="canvas-viewport"></div>
    </div>
  </main>

  <!-- Columna Derecha: Inspector (lo construye styleInspector.js) -->
  <aside id="panel-right" class="panel panel-right">
    <div class="panel-header">
      <h2>Inspector</h2>
      <button id="btn-toggle-right" class="btn-collapse" type="button" aria-expanded="true">Hide</button>
    </div>
    <div id="inspector-container" class="panel-content inspector-content"></div>
  </aside>
</div>
`;
