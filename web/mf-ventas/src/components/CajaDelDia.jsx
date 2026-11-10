import React, { useCallback, useEffect, useState } from "react";
import { gql, RESUMEN_DIA } from "../api";
import { dinero } from "../estilos";
import { ICONO_FORMA, NOMBRE_FORMA } from "../cobro.mjs";

const hoyBolivia = () => new Date(Date.now() - 4 * 3600 * 1000).toISOString().slice(0, 10);

/** Cierre de caja del día: cuántas ventas, cuánto por efectivo y por QR, y qué debe haber en el cajón. */
export default function CajaDelDia({ refrescar }) {
  const [fecha, setFecha] = useState(hoyBolivia());
  const [r, setR] = useState(null);
  const [error, setError] = useState(null);

  const cargar = useCallback(async () => {
    try {
      setR((await gql(RESUMEN_DIA, { f: fecha })).resumenDelDia);
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  }, [fecha]);

  useEffect(() => { cargar(); }, [cargar, refrescar]);

  const maxHora = Math.max(1, ...(r?.ventasPorHora ?? []).map((h) => h.total));

  return (
    <div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 10 }}>
        <input type="date" value={fecha} max={hoyBolivia()} onChange={(e) => setFecha(e.target.value)} aria-label="Fecha del cierre"
          style={{ padding: 6, border: "1px solid #cbd5e1", borderRadius: 8, flex: 1 }} />
        <button type="button" className="pos-boton" style={{ background: "var(--azul)", padding: "7px 10px" }} onClick={cargar} title="Actualizar">⟳</button>
      </div>

      {error && <p className="pos-aviso" style={{ background: "#ffebee" }}>No se pudo cargar el resumen: {error}</p>}
      {!r && !error && <p className="pos-sub">Cargando…</p>}

      {r && (
        <>
          <div className="pos-kpis">
            <div><small>Ventas</small><strong>{r.ventasConfirmadas}</strong></div>
            <div><small>Recaudado</small><strong style={{ color: "var(--verde)" }}>{dinero(r.totalRecaudado)}</strong></div>
            <div><small>💵 Efectivo</small><strong>{dinero(r.totalEfectivo)}</strong></div>
            <div><small>📱 QR</small><strong>{dinero(r.totalQr)}</strong></div>
          </div>

          <div className="pos-caja">
            <div><span>Efectivo recibido</span><span>{dinero(r.efectivoRecibido)}</span></div>
            <div><span>Cambio entregado</span><span>− {dinero(r.cambioEntregado)}</span></div>
            <div className="total"><span>Debe haber en caja</span><span>{dinero(r.efectivoEnCaja)}</span></div>
          </div>

          <h4 className="pos-titulo">Por forma de pago</h4>
          {r.porFormaPago.filter((f) => f.cantidad > 0 || f.forma !== "NO_REGISTRADO").map((f) => (
            <div key={f.forma} className="pos-renglon">
              <span>{ICONO_FORMA[f.forma]} {NOMBRE_FORMA[f.forma]}</span>
              <span>{f.cantidad} venta(s)</span>
              <strong>{dinero(f.total)}</strong>
            </div>
          ))}
          <div className="pos-renglon pos-sub"><span>Ticket promedio</span><span /><span>{dinero(r.ticketPromedio)}</span></div>

          {(r.rechazadas.cantidad + r.compensadas.cantidad + r.enProceso.cantidad) > 0 && (
            <>
              <h4 className="pos-titulo">No cobradas</h4>
              {r.enProceso.cantidad > 0 && <div className="pos-renglon"><span style={{ color: "var(--azul)" }}>En proceso</span><span>{r.enProceso.cantidad}</span><span>{dinero(r.enProceso.total)}</span></div>}
              {r.rechazadas.cantidad > 0 && <div className="pos-renglon"><span style={{ color: "var(--rojo)" }}>Rechazadas</span><span>{r.rechazadas.cantidad}</span><span>{dinero(r.rechazadas.total)}</span></div>}
              {r.compensadas.cantidad > 0 && <div className="pos-renglon"><span style={{ color: "var(--naranja)" }}>Compensadas</span><span>{r.compensadas.cantidad}</span><span>{dinero(r.compensadas.total)}</span></div>}
            </>
          )}

          {r.ventasPorHora.length > 0 && (
            <>
              <h4 className="pos-titulo">Ventas por hora</h4>
              <div className="pos-horas" role="img" aria-label="Ventas por hora">
                {r.ventasPorHora.map((h) => (
                  <div key={h.hora} title={`${h.hora}:00 · ${h.cantidad} venta(s) · ${dinero(h.total)}`}>
                    <div className="barra" style={{ height: `${Math.max(6, (h.total / maxHora) * 100)}%` }} />
                    <small>{h.hora}h</small>
                  </div>
                ))}
              </div>
            </>
          )}

          {r.productosMasVendidos.length > 0 && (
            <>
              <h4 className="pos-titulo">Más vendidos</h4>
              {r.productosMasVendidos.slice(0, 5).map((p) => (
                <div key={p.productoId} className="pos-renglon">
                  <span>{p.producto?.nombreComercial ?? p.descripcion}</span><span>{p.cantidad} u.</span><span>{dinero(p.total)}</span>
                </div>
              ))}
            </>
          )}

          {r.movimientosQr.length > 0 && (
            <details style={{ marginTop: 10 }}>
              <summary className="pos-sub" style={{ cursor: "pointer" }}>Referencias QR para conciliar ({r.movimientosQr.length})</summary>
              {r.movimientosQr.map((m, i) => (
                <div key={i} className="pos-renglon" style={{ fontSize: 12 }}><span>{m.numeroTicket}</span><span>{m.referencia}</span><span>{dinero(m.monto)}</span></div>
              ))}
            </details>
          )}

          {r.totalSinFormaPago > 0 && (
            <p className="pos-sub" style={{ marginTop: 8 }}>
              {dinero(r.totalSinFormaPago)} corresponden a ventas registradas sin forma de pago (anteriores a esta función).
            </p>
          )}
        </>
      )}
    </div>
  );
}
