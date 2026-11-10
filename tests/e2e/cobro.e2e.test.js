/**
 * Cobro en efectivo, QR o mixto (sin integración bancaria) y cierre de caja
 * del día, contra el stack real.
 */
const { before, describe, test } = require("node:test");
const assert = require("node:assert/strict");
const { exigirStack, gql, gqlCrudo, esperar, crearProductoConLote, registrarVenta, randomUUID } = require("./lib");

const RESUMEN = `{ resumenDelDia { fecha ventasConfirmadas totalRecaudado totalEfectivo totalQr efectivoRecibido cambioEntregado efectivoEnCaja
  porFormaPago { forma cantidad total } movimientosQr { referencia monto } } }`;

async function confirmada(ventaId) {
  return esperar(`venta ${ventaId} confirmada`,
    async () => (await gql(`query($id: ID!) { venta(id: $id) { estado formaPago cambio pagos { medio monto montoRecibido cambio referencia } } }`, { id: ventaId })).venta,
    (v) => v.estado === "CONFIRMADA");
}

describe("Cobro en efectivo, QR o mixto (e2e)", () => {
  let producto;
  before(async () => {
    await exigirStack();
    producto = await crearProductoConLote({ stockMinimo: 1, stockLote: 200 });
  });
  const items = () => [{ productoId: producto.id, descripcion: "E2E", cantidad: 3, precioUnitario: 12.5 }]; // 37.50

  test("efectivo: guarda lo recibido y el cambio", async () => {
    const v = await registrarVenta(items(), randomUUID(), [{ medio: "EFECTIVO", monto: 37.5, montoRecibido: 50 }]);
    assert.equal(v.formaPago, "EFECTIVO");
    assert.equal(v.cambio, 12.5);
    const guardada = await confirmada(v.id);
    assert.deepEqual(guardada.pagos, [{ medio: "EFECTIVO", monto: 37.5, montoRecibido: 50, cambio: 12.5, referencia: null }]);
  });

  test("QR y mixto: guardan la referencia y el reparto; el comprobante lo muestra", async () => {
    const qr = await registrarVenta(items(), randomUUID(), [{ medio: "QR", monto: 37.5, referencia: "TRX-E2E-1" }]);
    assert.equal(qr.formaPago, "QR");

    const mixta = await registrarVenta(items(), randomUUID(), [
      { medio: "QR", monto: 20, referencia: "TRX-E2E-2" },
      { medio: "EFECTIVO", monto: 17.5, montoRecibido: 20 }
    ]);
    assert.equal(mixta.formaPago, "MIXTO");
    assert.equal(mixta.cambio, 2.5);

    await confirmada(mixta.id);
    const { comprobanteVenta: c } = await gql(`query($id: ID!) { comprobanteVenta(ventaId: $id) { formaPago cambio pagos { medio monto referencia } } }`, { id: mixta.id });
    assert.equal(c.formaPago, "MIXTO");
    assert.equal(c.cambio, 2.5);
    assert.deepEqual(c.pagos.map((p) => p.medio), ["QR", "EFECTIVO"]);
  });

  test("el servidor rechaza cobros que no cuadran, QR sin referencia o efectivo insuficiente", async () => {
    const intentar = (pagos) => gqlCrudo(`mutation($k: String!, $i: [ItemVentaInput!]!, $p: [PagoInput!]) {
      registrarVentaOffline(idempotencyKey: $k, items: $i, total: 37.5, pagos: $p) { id } }`, { k: randomUUID(), i: items(), p: pagos });

    assert.match((await intentar([{ medio: "EFECTIVO", monto: 30 }])).errors[0].message, /Los pagos suman Bs 30.00 pero el total de la venta es Bs 37.50/);
    assert.match((await intentar([{ medio: "QR", monto: 37.5 }])).errors[0].message, /referencia/);
    assert.match((await intentar([{ medio: "EFECTIVO", monto: 37.5, montoRecibido: 10 }])).errors[0].message, /no cubre/);
    assert.match((await intentar([{ medio: "TARJETA", monto: 37.5 }])).errors[0].message, /desconocido/);
  });

  test("la caja del día suma por forma de pago y cuadra el efectivo en caja", async () => {
    const antes = (await gql(RESUMEN)).resumenDelDia;

    const efectivo = await registrarVenta(items(), randomUUID(), [{ medio: "EFECTIVO", monto: 37.5, montoRecibido: 40 }]);
    const qr = await registrarVenta(items(), randomUUID(), [{ medio: "QR", monto: 37.5, referencia: `TRX-CAJA-${Date.now()}` }]);
    await confirmada(efectivo.id);
    await confirmada(qr.id);

    const despues = (await gql(RESUMEN)).resumenDelDia;
    const forma = (r, f) => r.porFormaPago.find((x) => x.forma === f).cantidad;
    const r2 = (n) => Math.round(n * 100) / 100;

    assert.equal(despues.ventasConfirmadas - antes.ventasConfirmadas, 2);
    assert.equal(r2(despues.totalRecaudado - antes.totalRecaudado), 75);
    assert.equal(r2(despues.totalEfectivo - antes.totalEfectivo), 37.5);
    assert.equal(r2(despues.totalQr - antes.totalQr), 37.5);
    assert.equal(r2(despues.efectivoRecibido - antes.efectivoRecibido), 40);
    assert.equal(r2(despues.cambioEntregado - antes.cambioEntregado), 2.5);
    assert.equal(r2(despues.efectivoEnCaja - antes.efectivoEnCaja), 37.5);
    assert.equal(forma(despues, "EFECTIVO") - forma(antes, "EFECTIVO"), 1);
    assert.equal(forma(despues, "QR") - forma(antes, "QR"), 1);
    assert.ok(despues.movimientosQr.some((m) => m.referencia.startsWith("TRX-CAJA-")));
  });

  test("el resumen es por día calendario: un día pasado no incluye las ventas de hoy", async () => {
    const { resumenDelDia } = await gql(`{ resumenDelDia(fecha: "2020-01-01") { ventasConfirmadas totalRecaudado } }`);
    assert.deepEqual(resumenDelDia, { ventasConfirmadas: 0, totalRecaudado: 0 });
    assert.match((await gqlCrudo(`{ resumenDelDia(fecha: "2026-13-01") { fecha } }`)).errors[0].message, /Fecha inválida/);
  });
});
