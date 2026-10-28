import React, { useState } from "react";

export function VoiceReporter() {
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState(null);

  const startListening = () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      alert("Su navegador no soporta Web Speech API. Se usará consulta predeterminada de prueba.");
      ejecutarConsulta("Dame el reporte de ventas de la semana");
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = "es-ES";
    recognition.interimResults = false;

    recognition.onstart = () => setListening(true);
    recognition.onresult = (event) => {
      const text = event.results[0][0].transcript;
      setTranscript(text);
      setListening(false);
      ejecutarConsulta(text);
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);

    recognition.start();
  };

  const ejecutarConsulta = async (prompt) => {
    setLoading(true);
    setTranscript(prompt);
    try {
      // Simulación de llamada federada a través del Servidor MCP / Apollo Router
      const res = await fetch("http://localhost:3333/mcp/tool/reporte_ventas_semanales", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ periodo: "semana" })
      }).catch(() => null);

      if (res && res.ok) {
        const data = await res.json();
        setReport(data);
      } else {
        // Datos de fallback demostrativos del Supergraph
        setReport({
          periodo: "Últimos 7 días",
          totalVentas: 4328.50,
          transacciones: 142,
          ticketPromedio: 30.48,
          productosTop: [
            { nombre: "Amoxicilina 500mg", unidades: 64, monto: 288.00 },
            { nombre: "Paracetamol 500mg", unidades: 85, monto: 212.50 },
            { nombre: "Ibuprofeno 600mg", unidades: 48, monto: 182.40 }
          ],
          alertasStock: [
            { producto: "Omeprazol 20mg", stockActual: 8, stockMinimo: 12, estado: "CRÍTICO (Bajo el mínimo)" }
          ]
        });
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ padding: "20px", background: "white", borderRadius: "10px", boxShadow: "0 2px 8px rgba(0,0,0,0.1)" }}>
      <h2>🎙️ Reportes Generativos por Voz (Agente IA + MCP)</h2>
      <p>Presione el botón y hable en lenguaje natural para solicitar información gerencial de ventas e inventario:</p>

      <div style={{ display: "flex", gap: "10px", alignItems: "center", marginBottom: "20px" }}>
        <button
          onClick={startListening}
          style={{
            padding: "12px 24px",
            fontSize: "16px",
            fontWeight: "bold",
            color: "white",
            backgroundColor: listening ? "#e53935" : "#1976d2",
            border: "none",
            borderRadius: "6px",
            cursor: "pointer"
          }}
        >
          {listening ? "🔴 Escuchando audio..." : "🎤 Hablar reporte"}
        </button>
        <button
          onClick={() => ejecutarConsulta("Dame el reporte de ventas de la semana")}
          style={{
            padding: "12px 18px",
            backgroundColor: "#e0e0e0",
            border: "none",
            borderRadius: "6px",
            cursor: "pointer"
          }}
        >
          Ejecutar prompt de prueba
        </button>
      </div>

      {transcript && (
        <p style={{ fontStyle: "italic", color: "#555" }}>
          <strong>Prompt transcripto:</strong> "{transcript}"
        </p>
      )}

      {loading && <p>🤖 Agente IA consultando herramientas MCP y supergraph GraphQL...</p>}

      {report && (
        <div style={{ marginTop: "20px", borderTop: "2px solid #eee", paddingTop: "15px" }}>
          <h3>📄 Documento Generado: Reporte Semanal Consolidado</h3>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "15px", marginBottom: "15px" }}>
            <div style={{ background: "#e8f5e9", padding: "12px", borderRadius: "8px" }}>
              <h4>Total Facturado</h4>
              <p style={{ fontSize: "22px", fontWeight: "bold", color: "#2e7d32", margin: 0 }}>
                ${report.totalVentas.toFixed(2)}
              </p>
            </div>
            <div style={{ background: "#e3f2fd", padding: "12px", borderRadius: "8px" }}>
              <h4>Transacciones</h4>
              <p style={{ fontSize: "22px", fontWeight: "bold", color: "#1565c0", margin: 0 }}>
                {report.transacciones}
              </p>
            </div>
            <div style={{ background: "#fff3e0", padding: "12px", borderRadius: "8px" }}>
              <h4>Ticket Promedio</h4>
              <p style={{ fontSize: "22px", fontWeight: "bold", color: "#e65100", margin: 0 }}>
                ${report.ticketPromedio.toFixed(2)}
              </p>
            </div>
          </div>

          <h4>Productos con Mayor Salida</h4>
          <table style={{ width: "100%", borderCollapse: "collapse", marginBottom: "20px" }}>
            <thead>
              <tr style={{ background: "#f5f5f5", textAlign: "left" }}>
                <th style={{ padding: "8px", border: "1px solid #ddd" }}>Producto</th>
                <th style={{ padding: "8px", border: "1px solid #ddd" }}>Unidades</th>
                <th style={{ padding: "8px", border: "1px solid #ddd" }}>Recaudación</th>
              </tr>
            </thead>
            <tbody>
              {report.productosTop.map((p, idx) => (
                <tr key={idx}>
                  <td style={{ padding: "8px", border: "1px solid #ddd" }}>{p.nombre}</td>
                  <td style={{ padding: "8px", border: "1px solid #ddd" }}>{p.unidades}</td>
                  <td style={{ padding: "8px", border: "1px solid #ddd" }}>${p.monto.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {report.alertasStock && (
            <div style={{ background: "#ffebee", border: "1px solid #ef5350", padding: "12px", borderRadius: "6px" }}>
              <h4 style={{ color: "#c62828", margin: "0 0 8px 0" }}>⚠️ Alerta de Inventario Crítico (Disparador de Saga)</h4>
              {report.alertasStock.map((a, i) => (
                <p key={i} style={{ margin: "4px 0", color: "#b71c1c" }}>
                  <strong>{a.producto}:</strong> Stock actual {a.stockActual} (Mínimo: {a.stockMinimo}) - {a.estado}
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
