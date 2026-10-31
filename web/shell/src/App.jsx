import React, { useState, useEffect } from "react";
import { VoiceReporter } from "./components/VoiceReporter";

const RemoteAdminProductos = React.lazy(() =>
  import("mf_productos/AdminProductosApp").catch(() =>
    import("../../mf-admin-productos/src/AdminProductosApp")
  )
);

export default function App() {
  const [activeTab, setActiveTab] = useState("ventas");
  const [isOnline, setIsOnline] = useState(navigator.onLine);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  return (
    <div>
      {/* Barra superior del Shell */}
      <header style={{
        background: "#0d47a1",
        color: "white",
        padding: "12px 24px",
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center"
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <span style={{ fontSize: "24px" }}>💊</span>
          <h1 style={{ margin: 0, fontSize: "20px" }}>Sistema Integral de Farmacia</h1>
        </div>

        {/* Indicador de Conexión Offline / Online */}
        <div style={{
          padding: "6px 14px",
          borderRadius: "20px",
          fontWeight: "bold",
          fontSize: "14px",
          backgroundColor: isOnline ? "#4caf50" : "#d32f2f",
          color: "white"
        }}>
          {isOnline ? "🟢 Conectado (Online)" : "🔴 Modo Desconectado (Offline Local)"}
        </div>
      </header>

      {/* Navegación de Microfrontends */}
      <nav style={{
        background: "#1565c0",
        padding: "0 24px",
        display: "flex",
        gap: "10px"
      }}>
        <button
          onClick={() => setActiveTab("ventas")}
          style={{
            padding: "14px 20px",
            background: activeTab === "ventas" ? "white" : "transparent",
            color: activeTab === "ventas" ? "#0d47a1" : "white",
            border: "none",
            fontWeight: "bold",
            cursor: "pointer",
            borderTopLeftRadius: "6px",
            borderTopRightRadius: "6px"
          }}
        >
          🛒 Punto de Venta (MF React)
        </button>

        <button
          onClick={() => setActiveTab("inventario")}
          style={{
            padding: "14px 20px",
            background: activeTab === "inventario" ? "white" : "transparent",
            color: activeTab === "inventario" ? "#0d47a1" : "white",
            border: "none",
            fontWeight: "bold",
            cursor: "pointer",
            borderTopLeftRadius: "6px",
            borderTopRightRadius: "6px"
          }}
        >
          📦 Lotes y Stock (MF Angular WebComponent)
        </button>

        <button
          onClick={() => setActiveTab("productos")}
          style={{
            padding: "14px 20px",
            background: activeTab === "productos" ? "white" : "transparent",
            color: activeTab === "productos" ? "#0d47a1" : "white",
            border: "none",
            fontWeight: "bold",
            cursor: "pointer",
            borderTopLeftRadius: "6px",
            borderTopRightRadius: "6px"
          }}
        >
          📋 Adm. Productos (MF React)
        </button>

        <button
          onClick={() => setActiveTab("voz")}
          style={{
            padding: "14px 20px",
            background: activeTab === "voz" ? "white" : "transparent",
            color: activeTab === "voz" ? "#0d47a1" : "white",
            border: "none",
            fontWeight: "bold",
            cursor: "pointer",
            borderTopLeftRadius: "6px",
            borderTopRightRadius: "6px"
          }}
        >
          🎙️ Reportes por Voz (IA & MCP)
        </button>
      </nav>

      {/* Área de renderizado del Microfrontend activo */}
      <main style={{ padding: "24px", maxWidth: "1200px", margin: "0 auto" }}>
        {activeTab === "ventas" && (
          <div>
            <React.Suspense fallback={<p>Cargando Punto de Venta...</p>}>
              {/* Contenedor del remoto de Ventas */}
              <div id="mf-ventas-container" style={{ background: "white", padding: "20px", borderRadius: "8px" }}>
                <h3>🛒 Módulo Remoto: Punto de Venta (React + IndexedDB)</h3>
                <p>Este módulo corre como microfrontend federado con cola offline e idempotencia.</p>
                <div style={{ display: "flex", gap: "15px", marginTop: "15px" }}>
                  <button
                    onClick={() => {
                      const event = new CustomEvent("SIMULAR_VENTA_OFFLINE", {
                        detail: { producto: "Amoxicilina 500mg", delta: -2 }
                      });
                      window.dispatchEvent(event);
                      alert("Venta guardada en IndexedDB local con UUID idempotente.");
                    }}
                    style={{ padding: "10px 16px", background: "#2e7d32", color: "white", border: "none", borderRadius: "4px", cursor: "pointer" }}
                  >
                    + Registrar Venta (2x Amoxicilina)
                  </button>
                  <button
                    onClick={() => {
                      window.dispatchEvent(new CustomEvent("RECONECTAR_Y_SINCRONIZAR"));
                      alert("Sincronizando con DynamoDB (Idempotencia) y PostgreSQL (Stock)...");
                    }}
                    style={{ padding: "10px 16px", background: "#0288d1", color: "white", border: "none", borderRadius: "4px", cursor: "pointer" }}
                  >
                    🔄 Sincronizar Cola Offline
                  </button>
                </div>
              </div>
            </React.Suspense>
          </div>
        )}

        {activeTab === "inventario" && (
          <div>
            {/* Contenedor del remoto Angular montado como Custom Element */}
            <div style={{ background: "white", padding: "20px", borderRadius: "8px" }}>
              <h3>📦 Módulo Remoto: Inventario y Lotes (Angular Web Component)</h3>
              <p>Renderizado mediante <code>&lt;mf-inventario-element&gt;</code> exportado por Module Federation sin colisión de <code>zone.js</code>.</p>

              {/* Elemento personalizado Angular */}
              <mf-inventario-element></mf-inventario-element>

              {/* Vista fallback embebida de demostración */}
              <div style={{ border: "1px solid #e0e0e0", borderRadius: "6px", overflow: "hidden", marginTop: "15px" }}>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead style={{ background: "#f5f5f5" }}>
                    <tr>
                      <th style={{ padding: "10px", textAlign: "left" }}>Medicamento</th>
                      <th style={{ padding: "10px", textAlign: "left" }}>N° Lote</th>
                      <th style={{ padding: "10px", textAlign: "left" }}>Fecha Vencimiento</th>
                      <th style={{ padding: "10px", textAlign: "left" }}>Stock Físico</th>
                      <th style={{ padding: "10px", textAlign: "left" }}>Semáforo</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td style={{ padding: "10px" }}>Amoxicilina 500mg</td>
                      <td style={{ padding: "10px" }}>LT-AMX-2026-01</td>
                      <td style={{ padding: "10px" }}>2027-06-30</td>
                      <td style={{ padding: "10px" }}>20</td>
                      <td style={{ padding: "10px", color: "green", fontWeight: "bold" }}>🟢 Vigente (&gt;6m)</td>
                    </tr>
                    <tr>
                      <td style={{ padding: "10px" }}>Amoxicilina 500mg</td>
                      <td style={{ padding: "10px" }}>LT-AMX-2025-09</td>
                      <td style={{ padding: "10px" }}>2026-11-15</td>
                      <td style={{ padding: "10px" }}>15</td>
                      <td style={{ padding: "10px", color: "#f57c00", fontWeight: "bold" }}>🟡 Por Vencer (&lt;30d)</td>
                    </tr>
                    <tr>
                      <td style={{ padding: "10px" }}>Omeprazol 20mg</td>
                      <td style={{ padding: "10px" }}>LT-OME-2026-02</td>
                      <td style={{ padding: "10px" }}>2026-11-01</td>
                      <td style={{ padding: "10px" }}>8</td>
                      <td style={{ padding: "10px", color: "#d32f2f", fontWeight: "bold" }}>🔴 Crítico (Bajo Mínimo)</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {activeTab === "productos" && (
          <React.Suspense fallback={<div style={{ padding: "20px", background: "white", borderRadius: "8px" }}>Cargando Módulo ADM de Productos...</div>}>
            <RemoteAdminProductos />
          </React.Suspense>
        )}

        {activeTab === "voz" && (
          <VoiceReporter />
        )}
      </main>
    </div>
  );
}
