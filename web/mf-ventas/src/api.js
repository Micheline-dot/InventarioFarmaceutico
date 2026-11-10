// Acceso al supergrafo federado. El POS solo habla con el gateway.
export const GATEWAY_URL = (typeof window !== "undefined" && window.FARMA_GATEWAY_URL) || "http://localhost:4000/graphql";

export class ErrorDeRed extends Error {}

export async function gql(query, variables = {}) {
  let res;
  try {
    res = await fetch(GATEWAY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables })
    });
  } catch (e) {
    throw new ErrorDeRed(`Sin conexión con el gateway (${GATEWAY_URL})`);
  }
  if (res.status >= 500) throw new ErrorDeRed(`Gateway respondió HTTP ${res.status}`);
  const cuerpo = await res.json();
  if (cuerpo.errors) throw new Error(cuerpo.errors.map((e) => e.message).join("; "));
  return cuerpo.data;
}

export const CATALOGO = `{ productos { id codigoBarras nombreComercial principioActivo concentracion requiereReceta stockTotal stockMinimo
  lotes { numeroLote fechaVencimiento stockDisponible } } }`;

export const COMPROBANTE = `query($id: ID!) {
  comprobanteVenta(ventaId: $id) {
    numero numeroTicket fechaEmision subtotalSinIva iva total totalLiteral codigoControl medicoMatricula leyenda
    formaPago cambio pagos { medio monto montoRecibido referencia }
    emisor { razonSocial nit direccion }
    items { productoId descripcion cantidad precioUnitario subtotal producto { nombreComercial } }
  }
}`;

export const VENTAS_RECIENTES = `{ ventas { id numeroTicket fechaEmision estado total formaPago items { cantidad } } }`;

export const DETALLE_VENTA = `query($id: ID!) {
  venta(id: $id) {
    id numeroTicket fechaEmision estado motivo total
    items { productoId descripcion cantidad precioUnitario subtotal producto { nombreComercial concentracion } }
    recetaMedica { requerida medicoMatricula }
    formaPago cambio pagos { medio monto montoRecibido cambio referencia }
  }
  sagaVenta(ventaId: $id) { estado historial { paso resultado detalle fecha } ordenReposicion { id estado } }
}`;

export const REGISTRAR_VENTA = `mutation($k: String!, $items: [ItemVentaInput!]!, $total: Float!, $m: String, $p: [PagoInput!]) {
  registrarVentaOffline(idempotencyKey: $k, items: $items, total: $total, medicoMatricula: $m, pagos: $p) { id numeroTicket estado formaPago cambio }
}`;

export const RESUMEN_DIA = `query($f: String) {
  resumenDelDia(fecha: $f) {
    fecha ventasConfirmadas totalRecaudado ticketPromedio totalEfectivo totalQr totalSinFormaPago
    efectivoRecibido cambioEntregado efectivoEnCaja
    porFormaPago { forma cantidad total }
    movimientosQr { numeroTicket referencia monto }
    rechazadas { cantidad total } compensadas { cantidad total } enProceso { cantidad total }
    productosMasVendidos { productoId descripcion cantidad total producto { nombreComercial } }
    ventasPorHora { hora cantidad total }
  }
}`;

export const ESTADO_SAGA = `query($id: ID!) {
  venta(id: $id) { estado motivo }
  sagaVenta(ventaId: $id) { estado historial { paso resultado detalle } }
}`;

// Inventario no gestiona precios: el POS usa una lista de precios de referencia
// por código de barras, editable en el carrito.
export const PRECIOS_REFERENCIA = {
  "7800012345678": 4.5,
  "7800012345679": 3.8,
  "7800012345680": 2.5,
  "7800012345681": 6.2,
  "7800012345682": 5.1
};
