import React, { useState } from "react";

const MCP_URL = window.FARMA_MCP_URL || "http://localhost:3333";

const EJEMPLOS = [
  "Dame el reporte de ventas de la semana",
  "¿Cuánto stock queda de amoxicilina?",
  "¿Qué lotes vencen en los próximos 30 días?",
  "¿Qué productos están bajo el mínimo?",
  "Pronóstico de demanda de paracetamol"
];

const tarjeta = { background: "#f5f5f5", padding: 12, borderRadius: 8 };
const celda = { padding: "6px 10px", borderBottom: "1px solid #eee", textAlign: "left" };

function Tabla({ filas, columnas }) {
  if (!filas?.length) return <p style={{ color: "#777" }}>Sin resultados.</p>;
  return (
    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
      <thead><tr>{columnas.map(([, t]) => <th key={t} style={{ ...celda, background: "#fafafa" }}>{t}</th>)}</tr></thead>
      <tbody>{filas.map((f, i) => <tr key={i}>{columnas.map(([k, t]) => <td key={t} style={celda}>{typeof k === "function" ? k(f) : f[k]}</td>)}</tr>)}</tbody>
    </table>
  );
}

/** Presenta el resultado según la herramienta MCP que el agente usó. */
function Resultado({ herramienta, datos }) {
  if (!datos) return null;
  switch (herramienta) {
    case "reporte_ventas_semanales":
      return (
        <>
          <h3>Reporte: {datos.periodo}</h3>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12, marginBottom: 12 }}>
            <div style={tarjeta}><small>Total facturado</small><div style={{ fontSize: 22, fontWeight: "bold", color: "#2e7d32" }}>${datos.totalVentas.toFixed(2)}</div></div>
            <div style={tarjeta}><small>Transacciones</small><div style={{ fontSize: 22, fontWeight: "bold" }}>{datos.transacciones}</div></div>
            <div style={tarjeta}><small>Ticket promedio</small><div style={{ fontSize: 22, fontWeight: "bold" }}>${datos.ticketPromedio.toFixed(2)}</div></div>
          </div>
          <h4>Más vendidos</h4>
          <Tabla filas={datos.productosTop} columnas={[["nombre", "Producto"], ["unidades", "Unidades"], [(f) => `$${f.monto.toFixed(2)}`, "Monto"]]} />
          {datos.alertasStock.length > 0 && (
            <><h4 style={{ color: "#c62828" }}>Alertas de stock</h4>
              <Tabla filas={datos.alertasStock} columnas={[["producto", "Producto"], ["stockActual", "Stock"], ["stockMinimo", "Mínimo"]]} /></>
          )}
        </>
      );
    case "caja_del_dia":
      return (
        <>
          <h3>Caja del día {datos.fecha}</h3>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12, marginBottom: 12 }}>
            <div style={tarjeta}><small>Ventas</small><div style={{ fontSize: 22, fontWeight: "bold" }}>{datos.ventas}</div></div>
            <div style={tarjeta}><small>Total cobrado</small><div style={{ fontSize: 22, fontWeight: "bold", color: "#2e7d32" }}>Bs {datos.totalCobrado.toFixed(2)}</div></div>
            <div style={tarjeta}><small>💵 Efectivo</small><div style={{ fontSize: 22, fontWeight: "bold" }}>Bs {datos.efectivo.toFixed(2)}</div></div>
            <div style={tarjeta}><small>📱 QR</small><div style={{ fontSize: 22, fontWeight: "bold" }}>Bs {datos.qr.toFixed(2)}</div></div>
            <div style={tarjeta}><small>Debe haber en caja</small><div style={{ fontSize: 22, fontWeight: "bold" }}>Bs {datos.efectivoEnCaja.toFixed(2)}</div></div>
          </div>
          <h4>Por forma de pago</h4>
          <Tabla filas={datos.porFormaPago} columnas={[["forma", "Forma"], ["cantidad", "Ventas"], [(f) => `Bs ${f.total.toFixed(2)}`, "Total"]]} />
          {datos.productosTop.length > 0 && (
            <><h4>Más vendidos</h4>
              <Tabla filas={datos.productosTop} columnas={[["nombre", "Producto"], ["unidades", "Unidades"], [(f) => `Bs ${f.monto.toFixed(2)}`, "Monto"]]} /></>
          )}
        </>
      );
    case "consultar_stock_medicamento":
      if (!datos.encontrado) return <p>No se encontró «{datos.consulta}». ¿Quiso decir: {datos.sugerencias.join(", ")}?</p>;
      return datos.resultados.map((p) => (
        <div key={p.productoId} style={{ marginBottom: 16 }}>
          <h3>{p.producto} <small style={{ color: "#777" }}>{p.codigoBarras}</small></h3>
          <p>Stock total <strong>{p.stockTotal}</strong> · vendible <strong>{p.stockVendible}</strong> · mínimo {p.stockMinimo} · <strong>{p.estado}</strong></p>
          <Tabla filas={[...p.lotesVigentes.map((l) => ({ ...l, estado: "vigente" })), ...p.lotesVencidos.map((l) => ({ ...l, vence: l.vencio, estado: "VENCIDO" }))]}
            columnas={[["numero", "Lote"], ["vence", "Vencimiento"], ["stock", "Stock"], ["estado", "Estado"]]} />
        </div>
      ));
    case "productos_bajo_stock_minimo":
      return <><h3>{datos.total} producto(s) bajo el mínimo</h3>
        <Tabla filas={datos.productos} columnas={[["producto", "Producto"], ["stockTotal", "Stock"], ["stockVendible", "Vendible"], ["stockMinimo", "Mínimo"]]} /></>;
    case "lotes_por_vencer":
      return <><h3>{datos.total} lote(s) vencen en {datos.dias} días</h3>
        <Tabla filas={datos.lotes} columnas={[["producto", "Producto"], ["lote", "Lote"], ["vence", "Vencimiento"], ["stock", "Stock"]]} /></>;
    case "listar_ordenes_compra_recientes":
      return <><h3>{datos.totalOrdenes} orden(es) en {datos.dias} días</h3>
        <Tabla filas={datos.ordenes} columnas={[["ordenId", "Orden"], ["estado", "Estado"], [(o) => `$${o.montoTotal.toFixed(2)}`, "Monto"], [(o) => o.productos.join(", "), "Productos"]]} /></>;
    case "pronosticar_demanda":
      return (
        <>
          <h3>Pronóstico: {datos.producto}</h3>
          <p>Modelo <code>{datos.modelo}</code> · error medio {datos.error_medio_absoluto} u./día · stock actual {datos.stockActual}</p>
          <p>Demanda estimada ({datos.dias_proyeccion} días): <strong>{datos.demanda_total_estimada}</strong> u. · stock de seguridad {datos.stock_seguridad_recomendado} · punto de reorden <strong>{datos.punto_de_reorden_sugerido}</strong></p>
          <p style={{ fontWeight: "bold" }}>{datos.recomendacion}</p>
        </>
      );
    default:
      return <pre style={{ background: "#fafafa", padding: 10, overflow: "auto" }}>{JSON.stringify(datos, null, 2)}</pre>;
  }
}

export function VoiceReporter() {
  const [escuchando, setEscuchando] = useState(false);
  const [texto, setTexto] = useState("");
  const [cargando, setCargando] = useState(false);
  const [resultado, setResultado] = useState(null);
  const [error, setError] = useState(null);

  const consultar = async (consulta) => {
    setTexto(consulta);
    setCargando(true);
    setError(null);
    setResultado(null);
    try {
      const res = await fetch(`${MCP_URL}/agente/consulta`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ texto: consulta })
      });
      const cuerpo = await res.json();
      if (!res.ok) throw new Error(cuerpo.error || `HTTP ${res.status}`);
      setResultado(cuerpo);
    } catch (e) {
      // Sin datos inventados: si el agente no responde, se muestra el error real.
      setError(e.message === "Failed to fetch" ? `El servidor MCP no responde en ${MCP_URL}` : e.message);
    } finally {
      setCargando(false);
    }
  };

  const escuchar = () => {
    const Reconocimiento = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Reconocimiento) {
      setError("Este navegador no soporta reconocimiento de voz (Web Speech API). Escriba la consulta.");
      return;
    }
    const r = new Reconocimiento();
    r.lang = "es-ES";
    r.interimResults = false;
    r.onstart = () => setEscuchando(true);
    r.onresult = (e) => consultar(e.results[0][0].transcript);
    r.onerror = (e) => { setEscuchando(false); setError(`Reconocimiento de voz: ${e.error}`); };
    r.onend = () => setEscuchando(false);
    r.start();
  };

  const ultimaHerramienta = resultado?.herramientas?.at(-1)?.nombre;

  return (
    <div>
      <h2 style={{ marginTop: 0 }}>🎙️ Consultas en lenguaje natural (Agente IA + MCP)</h2>
      <form onSubmit={(e) => { e.preventDefault(); if (texto.trim()) consultar(texto); }} style={{ display: "flex", gap: 8, marginBottom: 10 }}>
        <button type="button" onClick={escuchar}
          style={{ padding: "10px 16px", color: "white", border: "none", borderRadius: 6, cursor: "pointer", background: escuchando ? "#e53935" : "#1976d2" }}>
          {escuchando ? "Escuchando…" : "🎤 Hablar"}
        </button>
        <input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="…o escriba su consulta" style={{ flex: 1, padding: 8 }} />
        <button type="submit" style={{ padding: "10px 16px" }}>Consultar</button>
      </form>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 16 }}>
        {EJEMPLOS.map((e) => <button key={e} onClick={() => consultar(e)} style={{ fontSize: 12, padding: "4px 8px", borderRadius: 12, border: "1px solid #ccc", background: "white", cursor: "pointer" }}>{e}</button>)}
      </div>

      {cargando && <p>Consultando herramientas MCP y el supergrafo…</p>}
      {error && <p style={{ padding: 10, background: "#ffebee", borderRadius: 6 }}>{error}</p>}

      {resultado && (
        <div style={{ borderTop: "2px solid #eee", paddingTop: 12 }}>
          <p style={{ fontSize: 12, color: "#777" }}>
            Intérprete: <strong>{resultado.origen === "claude" ? `Claude (${resultado.modelo})` : "reglas locales"}</strong>
            {resultado.herramientas?.length > 0 && <> · herramientas: {resultado.herramientas.map((h) => h.nombre).join(", ")}</>}
          </p>
          {resultado.aviso && <p style={{ fontSize: 12, color: "#ef6c00" }}>{resultado.aviso}</p>}
          {resultado.respuesta && <p style={{ whiteSpace: "pre-wrap", fontSize: 15 }}>{resultado.respuesta}</p>}
          <Resultado herramienta={ultimaHerramienta} datos={resultado.datos} />
        </div>
      )}
    </div>
  );
}
