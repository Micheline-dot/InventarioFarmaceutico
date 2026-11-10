import React, { useEffect, useState } from "react";
import { gql, COMPROBANTE } from "../api";
import { dinero } from "../estilos";

// Al imprimir solo sale el comprobante (formato de rollo de 80 mm).
const ESTILOS_IMPRESION = `
@media print {
  body * { visibility: hidden !important; }
  .pos-comprobante, .pos-comprobante * { visibility: visible !important; }
  .pos-comprobante { position: fixed; left: 0; top: 0; width: 80mm; box-shadow: none !important; }
  .pos-no-imprimir { display: none !important; }
}
.pos-comprobante { font-family: "Courier New", monospace; font-size: 12.5px; background: #fff; max-width: 360px; margin: 0 auto;
  padding: 16px; border: 1px dashed #9ca3af; }
.pos-comprobante h4 { margin: 0; text-align: center; font-size: 14px; }
.pos-comprobante .c { text-align: center; }
.pos-comprobante hr { border: none; border-top: 1px dashed #9ca3af; margin: 8px 0; }
.pos-comprobante table { width: 100%; border-collapse: collapse; }
.pos-comprobante td { padding: 2px 0; vertical-align: top; }
.pos-comprobante .r { text-align: right; }
`;

/** Comprobante académico de una venta CONFIRMADA, generado por el servicio de Ventas. */
export default function Comprobante({ ventaId, onVolver }) {
  const [c, setC] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    gql(COMPROBANTE, { id: ventaId })
      .then((r) => setC(r.comprobanteVenta))
      .catch((e) => setError(e.message));
  }, [ventaId]);

  return (
    <div>
      <style>{ESTILOS_IMPRESION}</style>
      <div className="pos-no-imprimir" style={{ display: "flex", justifyContent: "space-between", marginBottom: 12 }}>
        <button type="button" className="pos-boton" style={{ background: "#6b7280" }} onClick={onVolver}>‹ Volver al detalle</button>
        {c && <button type="button" className="pos-boton" style={{ background: "var(--azul)" }} onClick={() => window.print()}>🖨 Imprimir</button>}
      </div>

      {error && <p className="pos-aviso" style={{ background: "#ffebee" }}>{error}</p>}
      {!c && !error && <p className="pos-sub">Generando comprobante…</p>}

      {c && (
        <div className="pos-comprobante">
          <h4>{c.emisor.razonSocial}</h4>
          <div className="c">NIT {c.emisor.nit}</div>
          <div className="c">{c.emisor.direccion}</div>
          <hr />
          <div className="c"><strong>COMPROBANTE DE VENTA</strong></div>
          <div className="c">N° {c.numero}</div>
          <div>Fecha: {new Date(c.fechaEmision).toLocaleString("es-BO")}</div>
          <div>Ticket: {c.numeroTicket}</div>
          {c.medicoMatricula && <div>Receta: matrícula {c.medicoMatricula}</div>}
          <hr />
          <table>
            <tbody>
              {c.items.map((it) => (
                <tr key={it.productoId}>
                  <td>{it.cantidad} × {it.producto?.nombreComercial ?? it.descripcion}<br /><small>@ {dinero(it.precioUnitario)}</small></td>
                  <td className="r">{dinero(it.subtotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <hr />
          <table>
            <tbody>
              <tr><td>Subtotal sin IVA</td><td className="r">{dinero(c.subtotalSinIva)}</td></tr>
              <tr><td>IVA (13 %) incluido</td><td className="r">{dinero(c.iva)}</td></tr>
              <tr><td><strong>TOTAL</strong></td><td className="r"><strong>{dinero(c.total)}</strong></td></tr>
            </tbody>
          </table>
          <div style={{ marginTop: 6 }}>{c.totalLiteral}</div>
          <hr />
          <div>Forma de pago: <strong>{{ EFECTIVO: "EFECTIVO", QR: "QR", MIXTO: "MIXTO (EFECTIVO + QR)", NO_REGISTRADO: "NO REGISTRADA" }[c.formaPago]}</strong></div>
          <table>
            <tbody>
              {c.pagos.map((p, i) => (
                <tr key={i}>
                  <td>{p.medio === "QR" ? `QR ref. ${p.referencia}` : `Efectivo (recibido ${dinero(p.montoRecibido)})`}</td>
                  <td className="r">{dinero(p.monto)}</td>
                </tr>
              ))}
              {c.cambio > 0 && <tr><td>Cambio</td><td className="r">{dinero(c.cambio)}</td></tr>}
            </tbody>
          </table>
          <hr />
          <div>Código de control: <strong>{c.codigoControl}</strong></div>
          <div className="c" style={{ marginTop: 8, fontSize: 11 }}>{c.leyenda}</div>
        </div>
      )}
    </div>
  );
}
