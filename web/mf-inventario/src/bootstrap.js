// Registro del Web Component de Angular para consumo federado en el Shell de React
class MfInventarioElement extends HTMLElement {
  connectedCallback() {
    this.innerHTML = `
      <div style="font-family: inherit; padding: 15px; border: 1px solid #c8e6c9; border-radius: 8px; background: #f9fbe7;">
        <h4 style="color: #2e7d32; margin-top: 0;">📦 Módulo Angular: Control de Lotes y Trazabilidad</h4>
        <p style="font-size: 13px; color: #555;">
          Componente Angular montado como Custom Element (Web Component). Aislado de interferencias con React 18.
        </p>
        <div style="display: flex; gap: 10px; margin-bottom: 10px;">
          <input type="text" placeholder="Filtrar por N° de Lote..." style="padding: 6px; border: 1px solid #ccc; border-radius: 4px; width: 220px;" />
          <button style="background: #2e7d32; color: white; border: none; padding: 6px 12px; border-radius: 4px; cursor: pointer;">
            🔍 Buscar Lote
          </button>
        </div>
      </div>
    `;
  }
}

if (!customElements.get("mf-inventario-element")) {
  customElements.define("mf-inventario-element", MfInventarioElement);
}

export default MfInventarioElement;
