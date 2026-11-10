import React, { useEffect, useState } from "react";
import { gql, DETALLE_VENTA } from "../api";
import { COLOR_ESTADO, dinero } from "../estilos";
import { FotoProducto } from "./TarjetaProducto";
import Comprobante from "./Comprobante";
import { ICONO_FORMA, NOMBRE_FORMA } from "../cobro.mjs";

const NOMBRE_PASO = {
  INICIO: "Venta recibida",
  RESERVA_STOCK: "Reserva de stock (Inventario)",
  BORRADOR_REPOSICION: "Borrador de reposición (Compras)",
  CONFIRMACION: "Venta confirmada",
  COMPENSACION: "Compensación iniciada",
  BORRADOR_ANULADO: "Borrador anulado (Compras)",
  STOCK_LIBERADO: "Stock devuelto (Inventario)"
};

const FINALES = ["CONFIRMADA", "COMPENSADA", "RECHAZADA"];
const fecha = (iso) => (iso ? new Date(iso).toLocaleString("es-BO", { dateStyle: "medium", timeStyle: "short" }) : "");

/** Ventana con el detalle de una venta: productos, totales y pasos de la saga. */
export default function DetalleVenta({ ventaId, imagenes, onCerrar }) {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);
  const [verComprobante, setVerComprobante] = useState(false);

  useEffect(() => {
    let vigente = true;
    let t = null;
    const cargar = async () => {
      try {
        const r = await gql(DETALLE_VENTA, { id: ventaId });
        if (!vigente) return;
        setDatos(r);
        setError(null);
        // Mientras la saga no termina se refresca para ver avanzar los pasos.
        if (FINALES.includes(r.sagaVenta?.estado) && FINALES.includes(r.venta?.estado)) clearInterval(t);
      } catch (e) {
        if (vigente) setError(e.message);
      }
    };
    t = setInterval(cargar, 1500);
    cargar();
    return () => { vigente = false; clearInterval(t); };
  }, [ventaId]);

  useEffect(() => {
    const alTeclear = (e) => { if (e.key === "Escape") onCerrar(); };
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, [onCerrar]);

  const venta = datos?.venta;
  const saga = datos?.sagaVenta;

  return (
    <div className="pos-modal-fondo" onClick={onCerrar}>
      <div className="pos-modal" role="dialog" aria-modal="true" aria-label="Detalle de la venta" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
          <div>
            <h3 style={{ margin: 0 }}>🧾 {venta?.numeroTicket ?? "Cargando…"}</h3>
            {venta && <div className="pos-sub">{fecha(venta.fechaEmision)}</div>}
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            {venta && <span className="pos-estado" style={{ background: COLOR_ESTADO[venta.estado] || "#6b7280" }}>{venta.estado}</span>}
            <button type="button" onClick={onCerrar} aria-label="Cerrar" style={{ border: "none", background: "none", fontSize: 22, cursor: "pointer" }}>×</button>
          </div>
        </div>

        {error && <p className="pos-aviso" style={{ background: "#ffebee" }}>No se pudo cargar la venta: {error}</p>}

        {verComprobante && <div style={{ marginTop: 14 }}><Comprobante ventaId={ventaId} onVolver={() => setVerComprobante(false)} /></div>}

        {venta && !verComprobante && venta.estado === "CONFIRMADA" && (
          <div style={{ textAlign: "right", marginTop: 10 }}>
            <button type="button" className="pos-boton" style={{ background: "var(--verde)" }} onClick={() => setVerComprobante(true)}>🧾 Comprobante</button>
          </div>
        )}

        {venta && !verComprobante && (
          <>
            {venta.motivo && <p className="pos-aviso" style={{ background: "#fff3e0" }}>{venta.motivo}</p>}

            <table style={{ marginTop: 14 }}>
              <thead>
                <tr><th style={{ width: 44 }} /><th>Producto</th><th style={{ textAlign: "right" }}>Cant.</th>
                  <th style={{ textAlign: "right" }}>Precio</th><th style={{ textAlign: "right" }}>Subtotal</th></tr>
              </thead>
              <tbody>
                {venta.items.map((it) => {
                  const nombre = it.producto?.nombreComercial ?? it.descripcion;
                  return (
                    <tr key={it.productoId}>
                      <td><FotoProducto mini producto={{ id: it.productoId, nombreComercial: nombre }} imagen={imagenes[it.productoId]} /></td>
                      <td>{nombre}<div className="pos-sub">{it.producto?.concentracion}</div></td>
                      <td style={{ textAlign: "right" }}>{it.cantidad}</td>
                      <td style={{ textAlign: "right" }}>{dinero(it.precioUnitario)}</td>
                      <td style={{ textAlign: "right" }}>{dinero(it.subtotal)}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr><td colSpan={4} style={{ textAlign: "right", fontWeight: 700, paddingTop: 10 }}>Total</td>
                  <td style={{ textAlign: "right", fontWeight: 700, fontSize: 18, paddingTop: 10 }}>{dinero(venta.total)}</td></tr>
              </tfoot>
            </table>

            <div className="pos-caja" style={{ marginTop: 12 }}>
              <div><strong>Forma de pago</strong><strong>{ICONO_FORMA[venta.formaPago]} {NOMBRE_FORMA[venta.formaPago]}</strong></div>
              {venta.pagos.map((p, i) => (
                <div key={i}>
                  <span>{p.medio === "QR" ? `QR · ref. ${p.referencia}` : `Efectivo · recibido ${dinero(p.montoRecibido)}`}</span>
                  <span>{dinero(p.monto)}</span>
                </div>
              ))}
              {venta.cambio > 0 && <div><span>Cambio entregado</span><span>{dinero(venta.cambio)}</span></div>}
            </div>

            {venta.recetaMedica?.requerida && (
              <p className="pos-sub">Receta médica · matrícula {venta.recetaMedica.medicoMatricula ?? "—"}</p>
            )}

            {saga && (
              <>
                <h4 style={{ marginBottom: 8 }}>Recorrido de la venta (saga)</h4>
                <ol className="pos-pasos">
                  {saga.historial.map((p, i) => (
                    <li key={i} style={{ "--color": p.resultado === "FALLO" ? "var(--rojo)" : p.resultado === "INFO" ? "var(--naranja)" : "var(--verde)" }}>
                      <strong>{NOMBRE_PASO[p.paso] ?? p.paso}</strong>
                      <span className="pos-sub"> · {fecha(p.fecha)}</span>
                      <div className="pos-sub">{p.detalle}</div>
                    </li>
                  ))}
                </ol>
                {saga.ordenReposicion && (
                  <p className="pos-sub">Orden de reposición {saga.ordenReposicion.id}: <strong>{saga.ordenReposicion.estado}</strong></p>
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
