/**
 * SPIKE-03 / Requisito 7 — Saga de venta orquestada con compensación, contra el
 * stack real: Ventas (Mongo) → RabbitMQ → Compras (DynamoDB) → Inventario (PostgreSQL).
 */
const { before, describe, test } = require("node:test");
const assert = require("node:assert/strict");
const {
  exigirStack, crearProductoConLote, stockDe, registrarVenta, esperarSaga, estadoVenta,
  configurarFallos, reiniciarCircuitoProveedor, aprobarOrden, gql, esperar
} = require("./lib");

describe("Saga de venta (e2e)", () => {
  before(exigirStack);

  test("camino feliz: la venta queda CONFIRMADA y el stock descontado una sola vez", async () => {
    const p = await crearProductoConLote({ stockMinimo: 2, stockLote: 20 });

    const venta = await registrarVenta([{ productoId: p.id, descripcion: "E2E", cantidad: 3, precioUnitario: 2.5 }]);
    assert.equal(venta.estado, "SINCRONIZANDO");

    const saga = await esperarSaga(venta.id, ["CONFIRMADA", "COMPENSADA", "RECHAZADA"]);
    assert.equal(saga.estado, "CONFIRMADA", `saga terminó en ${saga.estado}: ${saga.motivo}`);
    assert.deepEqual(saga.historial.map(h => h.paso), ["INICIO", "RESERVA_STOCK", "CONFIRMACION"]);

    assert.equal(await stockDe(p.id), 17);
    assert.equal((await estadoVenta(venta.id)).estado, "CONFIRMADA");

    // Las reservas de Inventario también se cierran como definitivas. Inventario
    // consume saga.confirmar.venta por su cuenta, así que se espera (consistencia eventual).
    const reservas = await esperar(
      `reservas de ${venta.id} CONFIRMADA`,
      async () => (await gql(`query($v: ID!) { reservasPorVenta(ventaId: $v) { estado cantidad } }`, { v: venta.id })).reservasPorVenta,
      rs => rs.length > 0 && rs.every(r => r.estado === "CONFIRMADA")
    );
    assert.equal(reservas.reduce((s, r) => s + r.cantidad, 0), 3);
  });

  test("producto bajo el mínimo: el paso 3 deja la orden en BORRADOR y la venta se confirma", async () => {
    await configurarFallos("borrador", 0);
    const p = await crearProductoConLote({ stockMinimo: 5, stockLote: 10 });

    const venta = await registrarVenta([{ productoId: p.id, descripcion: "E2E", cantidad: 6, precioUnitario: 1 }]);
    const saga = await esperarSaga(venta.id, ["CONFIRMADA", "COMPENSADA", "RECHAZADA"]);

    assert.equal(saga.estado, "CONFIRMADA", saga.motivo);
    assert.deepEqual(saga.historial.map(h => h.paso), ["INICIO", "RESERVA_STOCK", "BORRADOR_REPOSICION", "CONFIRMACION"]);
    assert.equal(saga.ordenReposicion?.estado, "BORRADOR");
    assert.equal(saga.ordenReposicion?.ventaOrigenId, venta.id);
    assert.equal(await stockDe(p.id), 4);
  });

  test("COMPENSACIÓN en los tres servicios: si falla el borrador, se libera el stock, se compensa la venta y se anula el borrador", async () => {
    const p = await crearProductoConLote({ stockMinimo: 5, stockLote: 10 });
    const stockOriginal = await stockDe(p.id);
    await configurarFallos("borrador", 1);

    try {
      const venta = await registrarVenta([{ productoId: p.id, descripcion: "E2E", cantidad: 6, precioUnitario: 1 }]);
      const saga = await esperarSaga(venta.id, ["COMPENSADA", "CONFIRMADA", "RECHAZADA"]);

      assert.equal(saga.estado, "COMPENSADA", `esperaba COMPENSADA, terminó ${saga.estado}`);
      assert.match(saga.motivo, /No se pudo registrar el borrador/);
      assert.deepEqual(saga.historial.map(h => h.paso),
        ["INICIO", "RESERVA_STOCK", "BORRADOR_REPOSICION", "COMPENSACION", "BORRADOR_ANULADO", "STOCK_LIBERADO"]);

      // Compras: el borrador quedó escrito pese al error y su compensación lo anuló.
      assert.equal(saga.ordenReposicion?.estado, "ANULADA");
      // Inventario: el stock vuelve exactamente a su valor y las reservas quedan LIBERADAS.
      assert.equal(await stockDe(p.id), stockOriginal, "el stock no volvió a su valor original");
      const { reservasPorVenta } = await gql(`query($v: ID!) { reservasPorVenta(ventaId: $v) { estado } }`, { v: venta.id });
      assert.ok(reservasPorVenta.every(r => r.estado === "LIBERADA"), JSON.stringify(reservasPorVenta));
      // Ventas: el ticket queda COMPENSADO con su motivo.
      const v = await estadoVenta(venta.id);
      assert.equal(v.estado, "COMPENSADA");
      assert.match(v.motivo, /No se pudo registrar el borrador/);
    } finally {
      await configurarFallos("borrador", 0);
    }
  });

  test("UNA COMPRA FALLIDA NUNCA TUMBA UNA VENTA: si el proveedor falla al aprobar, la venta sigue CONFIRMADA", async () => {
    await reiniciarCircuitoProveedor();
    const p = await crearProductoConLote({ stockMinimo: 5, stockLote: 10 });
    const venta = await registrarVenta([{ productoId: p.id, descripcion: "E2E", cantidad: 6, precioUnitario: 1 }]);
    const saga = await esperarSaga(venta.id, ["CONFIRMADA", "COMPENSADA", "RECHAZADA"]);
    assert.equal(saga.estado, "CONFIRMADA");
    const ordenId = saga.ordenReposicion.id;

    await configurarFallos("proveedor", 1);
    try {
      const fallida = await aprobarOrden(ordenId);
      assert.equal(fallida.aprobada, false);
      assert.match(fallida.error, /Proveedor no disponible \(HTTP_503\)/);
      assert.equal(fallida.orden.estado, "BORRADOR");
      assert.match(fallida.orden.ultimoError, /HTTP_503/);

      // La venta y el stock no se tocan.
      assert.equal((await estadoVenta(venta.id)).estado, "CONFIRMADA");
      assert.equal((await esperarSaga(venta.id, ["CONFIRMADA"])).estado, "CONFIRMADA");
      assert.equal(await stockDe(p.id), 4);

      // El responsable reintenta y la orden se aprueba.
      const ok = await aprobarOrden(ordenId);
      assert.equal(ok.aprobada, true);
      assert.equal(ok.orden.estado, "APROBADA");
      assert.equal(ok.orden.ultimoError, null);
    } finally {
      await configurarFallos("proveedor", 0);
      await reiniciarCircuitoProveedor();
    }
  });

  test("RECHAZO: sin stock vigente suficiente la venta se rechaza y nada se descuenta", async () => {
    const p = await crearProductoConLote({ stockMinimo: 1, stockLote: 3 });

    const venta = await registrarVenta([{ productoId: p.id, descripcion: "E2E", cantidad: 5, precioUnitario: 1 }]);
    const saga = await esperarSaga(venta.id, ["RECHAZADA", "CONFIRMADA", "COMPENSADA"]);

    assert.equal(saga.estado, "RECHAZADA");
    assert.match(saga.motivo, /STOCK_INSUFICIENTE.*solicitadas 5.*disponibles 3/);
    assert.equal(await stockDe(p.id), 3);
    assert.equal((await estadoVenta(venta.id)).estado, "RECHAZADA");
  });

  test("RECHAZO por caducidad: un lote vencido no se vende aunque haya unidades (FEFO)", async () => {
    // Omeprazol del seed: 8 unidades en stock_total, pero su único lote está vencido.
    const venta = await registrarVenta([{
      productoId: "e4eebc99-9c0b-4ef8-bb6d-6bb9bd380a55", descripcion: "Omeprazol 20mg", cantidad: 1, precioUnitario: 1.2
    }]);
    const saga = await esperarSaga(venta.id, ["RECHAZADA", "CONFIRMADA", "COMPENSADA"]);
    assert.equal(saga.estado, "RECHAZADA");
    assert.match(saga.motivo, /disponibles 0/);
  });

  test("atomicidad multi-ítem: si un ítem falla, tampoco se descuenta el que sí tenía stock", async () => {
    const conStock = await crearProductoConLote({ stockMinimo: 1, stockLote: 50 });
    const sinStock = await crearProductoConLote({ stockMinimo: 1, stockLote: 1 });

    const venta = await registrarVenta([
      { productoId: conStock.id, descripcion: "con stock", cantidad: 2, precioUnitario: 1 },
      { productoId: sinStock.id, descripcion: "sin stock", cantidad: 4, precioUnitario: 1 }
    ]);
    const saga = await esperarSaga(venta.id, ["RECHAZADA", "CONFIRMADA", "COMPENSADA"]);

    assert.equal(saga.estado, "RECHAZADA");
    assert.equal(await stockDe(conStock.id), 50, "se descontó parcialmente una venta rechazada");
  });
});
