import React, { useEffect, useState } from "react";
import { VoiceReporter } from "./components/VoiceReporter";

const GATEWAY_URL = window.FARMA_GATEWAY_URL || "http://localhost:4000/graphql";

// Remotos React cargados por Module Federation.
const PosApp = React.lazy(() => import("mf_ventas/PosApp"));
const AdminProductosApp = React.lazy(() => import("mf_productos/AdminProductosApp"));
const ComprasApp = React.lazy(() => import("mf_productos/ComprasApp"));

/**
 * Si un remoto no está levantado, se dice claramente cuál y cómo arrancarlo.
 * La versión anterior caía en silencio a componentes y tablas de ejemplo, de
 * modo que la demo "funcionaba" aunque ningún microfrontend estuviera corriendo.
 */
class LimiteRemoto extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div style={{ padding: 16, background: "#fff3e0", border: "1px solid #ffb74d", borderRadius: 8 }}>
          <strong>No se pudo cargar el microfrontend «{this.props.nombre}».</strong>
          <p style={{ margin: "8px 0" }}>Verifique que esté corriendo: <code>{this.props.comando}</code></p>
          <small style={{ color: "#777" }}>{String(this.state.error.message || this.state.error)}</small>
        </div>
      );
    }
    return this.props.children;
  }
}

/**
 * El remoto Angular expone un Custom Element. Importar el módulo federado lo
 * registra; recién entonces se pinta la etiqueta. Antes el shell escribía
 * <mf-inventario-element> sin importar nunca el remoto: el elemento jamás se
 * registraba y lo visible era una tabla fija.
 */
function InventarioAngular() {
  const [estado, setEstado] = useState("cargando");
  const [error, setError] = useState(null);

  useEffect(() => {
    import("mf_inventario/web-component")
      .then(() => setEstado("listo"))
      .catch((e) => { setError(e); setEstado("error"); });
  }, []);

  if (estado === "error") throw error;
  if (estado === "cargando") return <p>Cargando módulo Angular…</p>;
  return <mf-inventario-element gateway-url={GATEWAY_URL}></mf-inventario-element>;
}

const PESTANAS = [
  { id: "ventas", titulo: "🛒 Punto de Venta", tecnologia: "React · IndexedDB" },
  { id: "inventario", titulo: "📦 Lotes y Stock", tecnologia: "Angular · Web Component" },
  { id: "productos", titulo: "📋 Adm. Productos", tecnologia: "React" },
  { id: "compras", titulo: "🛒 Compras", tecnologia: "React" },
  { id: "voz", titulo: "🎙️ Reportes por Voz", tecnologia: "Agente IA · MCP" }
];

export default function App() {
  const [activa, setActiva] = useState("ventas");
  const [online, setOnline] = useState(navigator.onLine);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);

  return (
    <div>
      <header style={{ background: "#0d47a1", color: "white", padding: "12px 24px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h1 style={{ margin: 0, fontSize: 20 }}>💊 Sistema Integral de Farmacia</h1>
        <span style={{ padding: "6px 14px", borderRadius: 20, fontWeight: "bold", fontSize: 14, background: online ? "#4caf50" : "#d32f2f" }}>
          {online ? "Conectado" : "Sin conexión · las ventas se guardan localmente"}
        </span>
      </header>

      <nav style={{ background: "#1565c0", padding: "0 24px", display: "flex", gap: 6, flexWrap: "wrap" }}>
        {PESTANAS.map((p) => (
          <button key={p.id} onClick={() => setActiva(p.id)} title={p.tecnologia}
            style={{ padding: "12px 18px", border: "none", fontWeight: "bold", cursor: "pointer", borderRadius: "6px 6px 0 0",
              background: activa === p.id ? "white" : "transparent", color: activa === p.id ? "#0d47a1" : "white" }}>
            {p.titulo} <small style={{ fontWeight: "normal", opacity: 0.75 }}>({p.tecnologia})</small>
          </button>
        ))}
      </nav>

      <main style={{ padding: 24, maxWidth: 1440, margin: "0 auto" }}>
        <div style={{ background: "white", padding: 20, borderRadius: 8 }}>
          {activa === "ventas" && (
            <LimiteRemoto key="ventas" nombre="Punto de Venta (mf-ventas)" comando="cd web/mf-ventas && npm start   # puerto 3002">
              <React.Suspense fallback={<p>Cargando Punto de Venta…</p>}><PosApp /></React.Suspense>
            </LimiteRemoto>
          )}
          {activa === "inventario" && (
            <LimiteRemoto key="inventario" nombre="Inventario (mf-inventario, Angular)" comando="cd web/mf-inventario && npm start   # puerto 4200">
              <InventarioAngular />
            </LimiteRemoto>
          )}
          {activa === "productos" && (
            <LimiteRemoto key="productos" nombre="Administración de productos (mf-admin-productos)" comando="cd web/mf-admin-productos && npm start   # puerto 3003">
              <React.Suspense fallback={<p>Cargando módulo de productos…</p>}><AdminProductosApp /></React.Suspense>
            </LimiteRemoto>
          )}
          {activa === "compras" && (
            <LimiteRemoto key="compras" nombre="Compras y proveedores (mf-admin-productos)" comando="cd web/mf-admin-productos && npm start   # puerto 3003">
              <React.Suspense fallback={<p>Cargando Compras…</p>}><ComprasApp /></React.Suspense>
            </LimiteRemoto>
          )}
          {activa === "voz" && <VoiceReporter />}
        </div>
      </main>
    </div>
  );
}
