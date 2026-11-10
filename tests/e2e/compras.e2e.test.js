/**
 * Nivel 1 del plan de acción contra el stack real: proveedores, ciclo completo
 * de la orden de reposición (borrador → aprobada → recibida → lotes en
 * Inventario) y comprobante de venta.
 */
const { before, describe, test } = require("node:test");
const assert = require("node:assert/strict");
const {
  exigirStack, gql, gqlCrudo, esperar, crearProductoConLote, stockDe, registrarVenta, esperarSaga,
  configurarFallos, reiniciarCircuitoProveedor, aprobarOrden
} = require("./lib");

const enDias = (d) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);

describe("Compras: proveedores y recepción de mercadería (e2e)", () => {
  before(async () => {
    await exigirStack();
    await configurarFallos("proveedor", 0);
    await reiniciarCircuitoProveedor();
  });

  test("hay proveedores semilla y se puede registrar, editar y desactivar uno", async () => {
    const { proveedores } = await gql("{ proveedores { id activo } }");
    assert.ok(proveedores.some((p) => p.id === "PROV-DROGUERIA-CENTRAL"), "falta el proveedor semilla");

    const nombre = `Droguería E2E ${Date.now()}`;
    const { registrarProveedor: p } = await gql(`mutation($i: ProveedorInput!) { registrarProveedor(input: $i) { id nombre activo } }`,
      { i: { nombre, nit: "777000111", diasEntrega: 5, email: "e2e@drogueria.test" } });
    assert.equal(p.activo, true);

    const { actualizarProveedor: editado } = await gql(`mutation($id: ID!, $i: ProveedorInput!) { actualizarProveedor(id: $id, input: $i) { diasEntrega } }`,
      { id: p.id, i: { nombre, nit: "777000111", diasEntrega: 9 } });
    assert.equal(editado.diasEntrega, 9);

    const { cambiarEstadoProveedor: inactivo } = await gql(`mutation($id: ID!) { cambiarEstadoProveedor(id: $id, activo: false) { activo } }`, { id: p.id });
    assert.equal(inactivo.activo, false);

    const invalido = await gqlCrudo(`mutation { registrarProveedor(input: { nombre: "X", nit: "1", diasEntrega: 1 }) { id } }`);
    assert.match(invalido.errors[0].message, /NIT/);
  });

  test("ciclo completo: la venta deja un borrador → otro proveedor → aprobada → recibida → el stock sube en Inventario", async () => {
    const p = await crearProductoConLote({ stockMinimo: 5, stockLote: 10 });
    const venta = await registrarVenta([{ productoId: p.id, descripcion: "E2E", cantidad: 6, precioUnitario: 1 }]);
    const saga = await esperarSaga(venta.id, ["CONFIRMADA", "COMPENSADA", "RECHAZADA"]);
    assert.equal(saga.estado, "CONFIRMADA");
    const ordenId = saga.ordenReposicion.id;
    assert.equal(await stockDe(p.id), 4);

    const { asignarProveedorOrden: reasignada } = await gql(`mutation($o: ID!) {
      asignarProveedorOrden(ordenId: $o, proveedorId: "PROV-DISTRIBUIDORA-ANDINA") { proveedorId proveedorNombre } }`, { o: ordenId });
    assert.equal(reasignada.proveedorId, "PROV-DISTRIBUIDORA-ANDINA");

    const aprobada = await aprobarOrden(ordenId);
    assert.equal(aprobada.aprobada, true, aprobada.error);

    const { ordenCompra } = await gql(`query($id: ID!) { ordenCompra(id: $id) { detalles { productoId cantidad } } }`, { id: ordenId });
    const pedido = ordenCompra.detalles[0];
    const numeroLote = `LT-E2E-REC-${Date.now()}`;
    const { recibirOrdenCompra: recibida } = await gql(`mutation($id: ID!, $l: [LoteRecibidoInput!]!) {
      recibirOrdenCompra(id: $id, lotes: $l) { estado fechaRecepcion lotesRecibidos { numeroLote cantidad producto { id } } } }`, {
      id: ordenId, l: [{ productoId: pedido.productoId, numeroLote, fechaVencimiento: enDias(400), cantidad: pedido.cantidad }]
    });
    assert.equal(recibida.estado, "ENTREGADA");
    assert.ok(recibida.fechaRecepcion);

    // Inventario consume orden.recibida y crea el lote: el stock sube solo.
    const stock = await esperar(`stock de ${p.id} tras la recepción`, () => stockDe(p.id), (s) => s === 4 + pedido.cantidad);
    assert.equal(stock, 4 + pedido.cantidad);
    const { producto } = await gql(`query($id: ID!) { producto(id: $id) { lotes { numeroLote stockDisponible } } }`, { id: p.id });
    assert.ok(producto.lotes.some((l) => l.numeroLote === numeroLote && l.stockDisponible === pedido.cantidad));

    // Repetir la recepción no vuelve a sumar stock (Inventario es idempotente por lote).
    await gql(`mutation($id: ID!, $l: [LoteRecibidoInput!]!) { recibirOrdenCompra(id: $id, lotes: $l) { estado } }`, {
      id: ordenId, l: [{ productoId: pedido.productoId, numeroLote, fechaVencimiento: enDias(400), cantidad: pedido.cantidad }]
    });
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal(await stockDe(p.id), 4 + pedido.cantidad);
  });

  test("no se recibe mercadería de un borrador ni lotes vencidos", async () => {
    const p = await crearProductoConLote({ stockMinimo: 1, stockLote: 0 });
    const { crearOrdenCompra: o } = await gql(`mutation($d: [DetalleOrdenInput!]!) {
      crearOrdenCompra(proveedorId: "PROV-DROGUERIA-CENTRAL", proveedorNombre: "Droguería Central Farmacéutica", detalles: $d) { id } }`,
      { d: [{ productoId: p.id, cantidad: 5, costoUnitario: 3 }] });
    const lote = { productoId: p.id, numeroLote: "LT-X", fechaVencimiento: enDias(300), cantidad: 5 };

    const deBorrador = await gqlCrudo(`mutation($id: ID!, $l: [LoteRecibidoInput!]!) { recibirOrdenCompra(id: $id, lotes: $l) { id } }`, { id: o.id, l: [lote] });
    assert.match(deBorrador.errors[0].message, /se requiere APROBADA/);

    await aprobarOrden(o.id);
    const vencido = await gqlCrudo(`mutation($id: ID!, $l: [LoteRecibidoInput!]!) { recibirOrdenCompra(id: $id, lotes: $l) { id } }`,
      { id: o.id, l: [{ ...lote, fechaVencimiento: enDias(-1) }] });
    assert.match(vencido.errors[0].message, /vencido/);
  });
});

describe("Ventas: comprobante de venta (e2e)", () => {
  before(exigirStack);

  test("una venta confirmada tiene comprobante con IVA incluido, total en letras y producto federado", async () => {
    const p = await crearProductoConLote({ stockMinimo: 1, stockLote: 20 });
    const venta = await registrarVenta([{ productoId: p.id, descripcion: "E2E", cantidad: 3, precioUnitario: 12.5 }]);
    await esperar(`venta ${venta.id} confirmada`,
      async () => (await gql(`query($id: ID!) { venta(id: $id) { estado } }`, { id: venta.id })).venta.estado,
      (e) => e === "CONFIRMADA");

    const { comprobanteVenta: c } = await gql(`query($id: ID!) {
      comprobanteVenta(ventaId: $id) { numero total iva subtotalSinIva totalLiteral codigoControl items { cantidad producto { nombreComercial } } }
    }`, { id: venta.id });
    assert.match(c.numero, /^CV-/);
    assert.equal(c.total, 37.5);
    assert.equal(c.iva, 4.31);
    assert.equal(c.subtotalSinIva, 33.19);
    assert.equal(c.totalLiteral, "SON: TREINTA Y SIETE 50/100 BOLIVIANOS");
    assert.match(c.codigoControl, /^[0-9A-F]{2}(-[0-9A-F]{2}){4}$/);
    assert.match(c.items[0].producto.nombreComercial, /Producto E2E/);
  });

  test("una venta rechazada no tiene comprobante y el motivo es legible", async () => {
    const p = await crearProductoConLote({ stockMinimo: 1, stockLote: 1 });
    const venta = await registrarVenta([{ productoId: p.id, descripcion: "E2E", cantidad: 5, precioUnitario: 1 }]);
    await esperarSaga(venta.id, ["RECHAZADA"]);
    await esperar(`venta ${venta.id} rechazada`,
      async () => (await gql(`query($id: ID!) { venta(id: $id) { estado } }`, { id: venta.id })).venta.estado,
      (e) => e === "RECHAZADA");
    const r = await gqlCrudo(`query($id: ID!) { comprobanteVenta(ventaId: $id) { numero } }`, { id: venta.id });
    assert.match(r.errors[0].message, /RECHAZADA: solo una venta CONFIRMADA tiene comprobante/);
  });
});
