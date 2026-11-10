/**
 * Utilidades para las pruebas end-to-end contra el stack real (docker compose).
 *
 * A diferencia de los antiguos scripts de spikes, aquí nada está simulado: cada
 * prueba habla con el gateway, los servicios y el broker de verdad, y FALLA si
 * algo no responde o no llega al estado esperado.
 */
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

const URL = {
  gateway: process.env.GATEWAY_URL || "http://localhost:4000/graphql",
  compras: process.env.COMPRAS_URL || "http://localhost:3000",
  inventario: process.env.INVENTARIO_URL || "http://localhost:8081",
  ventas: process.env.VENTAS_URL || "http://localhost:8082",
  rabbitmq: process.env.RABBITMQ_MGMT_URL || "http://localhost:15672",
  mcp: process.env.MCP_URL || "http://localhost:3333",
  modelos: process.env.MODELS_URL || "http://localhost:8085"
};

const TIMEOUT_SAGA_MS = Number(process.env.E2E_TIMEOUT_MS || 30000);

/** Ejecuta una operación contra el gateway federado y falla si hay errores GraphQL. */
async function gql(query, variables = {}) {
  const res = await fetch(URL.gateway, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables })
  });
  const cuerpo = await res.json();
  if (cuerpo.errors) {
    const err = new Error(`GraphQL: ${cuerpo.errors.map(e => e.message).join("; ")}`);
    err.errors = cuerpo.errors;
    throw err;
  }
  return cuerpo.data;
}

/** Como gql, pero devuelve los errores en lugar de lanzar (para probar rechazos). */
async function gqlCrudo(query, variables = {}) {
  const res = await fetch(URL.gateway, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables })
  });
  return res.json();
}

/** Reintenta `fn` hasta que `condicion(resultado)` sea verdadera o venza el plazo. */
async function esperar(descripcion, fn, condicion, timeoutMs = TIMEOUT_SAGA_MS) {
  const limite = Date.now() + timeoutMs;
  let ultimo;
  while (Date.now() < limite) {
    ultimo = await fn();
    if (condicion(ultimo)) return ultimo;
    await new Promise(r => setTimeout(r, 400));
  }
  assert.fail(`Tiempo agotado (${timeoutMs} ms) esperando: ${descripcion}. Último valor: ${JSON.stringify(ultimo)}`);
}

async function json(url, opciones = {}) {
  const res = await fetch(url, {
    ...opciones,
    headers: { "Content-Type": "application/json", ...(opciones.headers || {}) }
  });
  const texto = await res.text();
  return { status: res.status, body: texto ? JSON.parse(texto) : null };
}

/** Verifica que el stack esté arriba. Si no, la suite falla con un mensaje claro (no "pasa"). */
async function exigirStack() {
  const comprobaciones = [
    ["gateway", () => fetch(URL.gateway, { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"query":"{__typename}"}' })],
    ["inventario", () => fetch(`${URL.inventario}/actuator/health`)],
    ["ventas", () => fetch(`${URL.ventas}/health`)],
    ["compras", () => fetch(`${URL.compras}/health`)]
  ];
  const caidos = [];
  for (const [nombre, probar] of comprobaciones) {
    try {
      const res = await probar();
      if (!res.ok) caidos.push(`${nombre} (HTTP ${res.status})`);
    } catch (e) {
      caidos.push(`${nombre} (${e.cause?.code || e.message})`);
    }
  }
  if (caidos.length > 0) {
    assert.fail(`El stack no está levantado: ${caidos.join(", ")}. Ejecuta 'npm run infra:up' y espera a que los healthchecks pasen.`);
  }
}

/** Crea un producto nuevo con un lote, aislado de los datos semilla y de otras pruebas. */
async function crearProductoConLote({ stockMinimo, stockLote, diasVencimiento = 365, requiereReceta = false }) {
  const sufijo = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const { crearProducto } = await gql(`
    mutation($input: CrearProductoInput!) { crearProducto(input: $input) { id codigoBarras } }`, {
    input: {
      codigoBarras: `E2E${sufijo}`,
      nombreComercial: `Producto E2E ${sufijo}`,
      principioActivo: "Principio de prueba",
      concentracion: "10 mg",
      stockMinimo,
      requiereReceta
    }
  });
  if (stockLote > 0) {
    const vence = new Date(Date.now() + diasVencimiento * 86400000).toISOString().slice(0, 10);
    await gql(`mutation($input: RegistrarLoteInput!) { registrarLote(input: $input) { id } }`, {
      input: { productoId: crearProducto.id, numeroLote: `LT-E2E-${sufijo}`, fechaVencimiento: vence, stockInicial: stockLote }
    });
  }
  return crearProducto;
}

async function stockDe(productoId) {
  const { producto } = await gql(`query($id: ID!) { producto(id: $id) { stockTotal lotes { stockDisponible } } }`, { id: productoId });
  return producto.stockTotal;
}

/** Registra una venta como lo hace el cliente offline al sincronizar. */
/** Por defecto se cobra en efectivo exacto; `pagos` permite probar QR y mixto. */
async function registrarVenta(items, idempotencyKey = randomUUID(), pagos = null) {
  const total = Math.round(items.reduce((s, i) => s + i.cantidad * i.precioUnitario, 0) * 100) / 100;
  const { registrarVentaOffline } = await gql(`
    mutation($k: String!, $items: [ItemVentaInput!]!, $total: Float!, $p: [PagoInput!]) {
      registrarVentaOffline(idempotencyKey: $k, items: $items, total: $total, pagos: $p) { id estado numeroTicket formaPago cambio }
    }`, { k: idempotencyKey, items, total, p: pagos ?? [{ medio: "EFECTIVO", monto: total }] });
  return registrarVentaOffline;
}

async function esperarSaga(ventaId, estadosFinales) {
  return esperar(
    `saga ${ventaId} en ${estadosFinales.join("|")}`,
    async () => (await gql(`query($id: ID!) {
      sagaVenta(ventaId: $id) { estado motivo historial { paso resultado detalle } ordenReposicion { id estado ventaOrigenId motivoAnulacion } }
    }`, { id: ventaId })).sagaVenta,
    saga => saga && estadosFinales.includes(saga.estado)
  );
}

async function estadoVenta(ventaId) {
  return (await gql(`query($id: ID!) { venta(id: $id) { estado motivo } }`, { id: ventaId })).venta;
}

/**
 * Inyección de fallos en Compras. Puntos:
 *  - "borrador":  la escritura del BORRADOR en el paso 3 de la saga (compensación).
 *  - "proveedor": la llamada al proveedor al aprobar una orden (Circuit Breaker).
 */
async function configurarFallos(punto, fallos) {
  const r = await json(`${URL.compras}/admin/fallos/${punto}`, { method: "PUT", body: JSON.stringify({ fallos }) });
  assert.equal(r.status, 200, `No se pudo configurar la inyección de fallos: ${JSON.stringify(r.body)}. ¿FAULT_INJECTION_ENABLED=true?`);
}

async function reiniciarCircuitoProveedor() {
  const r = await json(`${URL.compras}/admin/circuito/proveedor`, { method: "DELETE" });
  assert.equal(r.status, 200, `No se pudo reiniciar el circuito: ${JSON.stringify(r.body)}`);
}

const CAMPOS_ORDEN = "id estado ventaOrigenId ultimoError motivoAnulacion confirmacionProveedor";

async function aprobarOrden(id) {
  return (await gql(`mutation($id: ID!) { aprobarOrdenCompra(id: $id) { aprobada error orden { ${CAMPOS_ORDEN} } } }`, { id }))
    .aprobarOrdenCompra;
}

async function crearOrdenManual(productoId, cantidad = 5) {
  return (await gql(`mutation($d: [DetalleOrdenInput!]!) {
    crearOrdenCompra(proveedorId: "PROV-DROGUERIA-CENTRAL", proveedorNombre: "Droguería Central Farmacéutica", detalles: $d) { ${CAMPOS_ORDEN} }
  }`, { d: [{ productoId, cantidad, costoUnitario: 3.5 }] })).crearOrdenCompra;
}

async function estadoProveedor() {
  return (await gql("{ estadoProveedor { estado fallosConsecutivos umbralFallos esperaMs reabreEn ultimoError aperturas } }"))
    .estadoProveedor;
}

module.exports = {
  URL, gql, gqlCrudo, esperar, json, exigirStack, crearProductoConLote, stockDe,
  registrarVenta, esperarSaga, estadoVenta, configurarFallos, reiniciarCircuitoProveedor,
  aprobarOrden, crearOrdenManual, estadoProveedor, randomUUID
};
