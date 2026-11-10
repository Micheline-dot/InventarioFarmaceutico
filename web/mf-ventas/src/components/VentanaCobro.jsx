import React, { useEffect, useRef, useState } from "react";
import { armarCobro, montosSugeridos } from "../cobro.mjs";
import { dinero } from "../estilos";

const OPCIONES = [
  { modo: "EFECTIVO", icono: "💵", titulo: "Efectivo" },
  { modo: "QR", icono: "📱", titulo: "QR" },
  { modo: "MIXTO", icono: "💵📱", titulo: "Mixto" }
];

/**
 * Cobro del ticket: el cajero elige cómo paga el cliente. No se conecta con
 * ningún banco; solo registra el medio, lo recibido, el cambio y la referencia QR.
 */
export default function VentanaCobro({ total, onConfirmar, onCancelar }) {
  const [modo, setModo] = useState("EFECTIVO");
  const [recibido, setRecibido] = useState("");
  const [montoQr, setMontoQr] = useState("");
  const [referencia, setReferencia] = useState("");
  const primerCampo = useRef(null);

  const cobro = armarCobro({ modo, total, recibido, montoQr, referencia });
  const efectivoMixto = Math.max(0, Math.round((total - Number(montoQr || 0)) * 100) / 100);

  useEffect(() => { primerCampo.current?.focus(); }, [modo]);
  useEffect(() => {
    const tecla = (e) => { if (e.key === "Escape") onCancelar(); };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [onCancelar]);

  const confirmar = (e) => {
    e.preventDefault();
    if (!cobro.error) onConfirmar(cobro);
  };

  return (
    <div className="pos-modal-fondo" onClick={onCancelar}>
      <form className="pos-modal" style={{ width: "min(480px, 100%)" }} role="dialog" aria-modal="true" aria-label="Cobro"
        onClick={(e) => e.stopPropagation()} onSubmit={confirmar}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
          <h3 style={{ margin: 0 }}>Cobrar</h3>
          <span style={{ fontSize: 26, fontWeight: 800 }}>{dinero(total)}</span>
        </div>

        <div className="pos-medios" role="radiogroup" aria-label="Forma de pago">
          {OPCIONES.map((o) => (
            <button type="button" key={o.modo} role="radio" aria-checked={modo === o.modo}
              className={modo === o.modo ? "activo" : ""} onClick={() => setModo(o.modo)}>
              <span style={{ fontSize: 22 }}>{o.icono}</span>{o.titulo}
            </button>
          ))}
        </div>

        {modo === "MIXTO" && (
          <label className="pos-campo">Monto pagado por QR
            <input ref={primerCampo} type="number" min="0" step="0.1" value={montoQr} onChange={(e) => setMontoQr(e.target.value)} placeholder="0.00" />
          </label>
        )}

        {(modo === "QR" || modo === "MIXTO") && (
          <label className="pos-campo">Referencia o N° de transacción del QR
            <input ref={modo === "QR" ? primerCampo : undefined} value={referencia} onChange={(e) => setReferencia(e.target.value)}
              placeholder="Ej.: 0034519987 (lo muestra la app del cliente)" maxLength={40} />
          </label>
        )}

        {(modo === "EFECTIVO" || modo === "MIXTO") && (
          <>
            <label className="pos-campo">
              {modo === "MIXTO" ? `Efectivo recibido (su parte: ${dinero(efectivoMixto)})` : "Efectivo recibido"}
              <input ref={modo === "EFECTIVO" ? primerCampo : undefined} type="number" min="0" step="0.1" value={recibido}
                onChange={(e) => setRecibido(e.target.value)} placeholder={(modo === "MIXTO" ? efectivoMixto : total).toFixed(2)} />
            </label>
            <div className="pos-sugeridos">
              {montosSugeridos(modo === "MIXTO" ? efectivoMixto : total).map((m) => (
                <button type="button" key={m} onClick={() => setRecibido(String(m))}>{m === (modo === "MIXTO" ? efectivoMixto : total) ? "Exacto" : `Bs ${m}`}</button>
              ))}
            </div>
          </>
        )}

        <div className="pos-cambio" style={{ visibility: modo === "QR" ? "hidden" : "visible" }}>
          <span>Cambio</span><strong>{dinero(cobro.error ? 0 : cobro.cambio)}</strong>
        </div>

        {cobro.error && (recibido !== "" || referencia !== "" || montoQr !== "") && (
          <p className="pos-aviso" style={{ background: "#fff3e0", color: "#e65100" }}>{cobro.error}</p>
        )}

        <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
          <button type="button" className="pos-boton" style={{ background: "#6b7280" }} onClick={onCancelar}>Cancelar</button>
          <button type="submit" className="pos-boton" style={{ flex: 1, background: "var(--verde)" }} disabled={Boolean(cobro.error)}>
            Confirmar cobro
          </button>
        </div>
      </form>
    </div>
  );
}
