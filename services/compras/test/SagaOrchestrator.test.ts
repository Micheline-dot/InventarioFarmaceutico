import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { Comandos, SagaOrchestrator } from "../src/application/orchestrator/SagaOrchestrator";
import { EstadoOrden } from "../src/domain/value-objects/EstadoOrden";
import { EstadoSaga } from "../src/domain/value-objects/EstadoSaga";
import { OrdenesEnMemoria, PublisherEspia, SagasEnMemoria } from "./fakes";

const VENTA = "11111111-2222-3333-4444-555555555555";
const ORDEN = `ORD-V-${VENTA}`;
const ventaIniciada = {
  ventaId: VENTA,
  items: [{ productoId: "ibuprofeno", cantidad: 3, precioUnitario: 3.8 }]
};
const bajoMinimo = [{ productoId: "ibuprofeno", nombreComercial: "Ibuprofeno", stockActual: 2, stockMinimo: 3, cantidadSugeridaReposicion: 7 }];

describe("SagaOrchestrator — saga de venta (venta → reserva → borrador de reposición)", () => {
  let sagas: SagasEnMemoria;
  let ordenes: OrdenesEnMemoria;
  let bus: PublisherEspia;
  let orq: SagaOrchestrator;

  beforeEach(() => {
    sagas = new SagasEnMemoria();
    ordenes = new OrdenesEnMemoria();
    bus = new PublisherEspia();
    orq = new SagaOrchestrator(sagas, ordenes, bus);
  });

  test("venta.iniciada crea la saga y ordena a Inventario reservar el stock", async () => {
    await orq.onVentaIniciada(ventaIniciada);

    assert.equal((await sagas.findById(VENTA))?.getEstado(), EstadoSaga.INICIADA);
    assert.deepEqual(bus.claves(), [Comandos.RESERVAR_STOCK]);
    assert.deepEqual(bus.mensajes[0].payload, { ventaId: VENTA, items: [{ productoId: "ibuprofeno", cantidad: 3 }] });
  });

  test("venta.iniciada repetida no duplica la saga pero reenvía el comando (Inventario es idempotente)", async () => {
    await orq.onVentaIniciada(ventaIniciada);
    await orq.onVentaIniciada(ventaIniciada);

    assert.equal(sagas.filas.size, 1);
    assert.equal((await sagas.findById(VENTA))?.getHistorial().length, 1);
    assert.equal(bus.con(Comandos.RESERVAR_STOCK).length, 2);
  });

  test("sin productos bajo el mínimo, la venta se confirma sin crear borrador", async () => {
    await orq.onVentaIniciada(ventaIniciada);
    await orq.onStockReservado({ ventaId: VENTA, productosBajoMinimo: [] });

    assert.equal((await sagas.findById(VENTA))?.getEstado(), EstadoSaga.CONFIRMADA);
    assert.equal(ordenes.filas.size, 0);
    assert.deepEqual(bus.claves(), [Comandos.RESERVAR_STOCK, Comandos.CONFIRMAR_VENTA]);
  });

  test("paso 3 OK: crea la orden en BORRADOR (sin llamar al proveedor) y confirma la venta", async () => {
    await orq.onVentaIniciada(ventaIniciada);
    await orq.onStockReservado({ ventaId: VENTA, productosBajoMinimo: bajoMinimo });

    const saga = await sagas.findById(VENTA);
    assert.equal(saga?.getEstado(), EstadoSaga.CONFIRMADA);
    assert.deepEqual(saga?.getHistorial().map(p => p.paso), ["INICIO", "RESERVA_STOCK", "BORRADOR_REPOSICION", "CONFIRMACION"]);
    const orden = ordenes.filas.get(ORDEN);
    assert.equal(orden?.getEstado(), EstadoOrden.BORRADOR);
    assert.equal(orden?.getVentaOrigenId(), VENTA);
    assert.equal(orden?.getDetalles()[0].cantidad, 7);
    assert.deepEqual(bus.claves(), [Comandos.RESERVAR_STOCK, Comandos.ORDEN_BORRADOR_CREADA, Comandos.CONFIRMAR_VENTA]);
  });

  test("paso 3 falla: compensa los TRES servicios (stock, venta y borrador anulado)", async () => {
    ordenes.fallarProximoBorrador = true;
    await orq.onVentaIniciada(ventaIniciada);
    await orq.onStockReservado({ ventaId: VENTA, productosBajoMinimo: bajoMinimo });

    const saga = await sagas.findById(VENTA);
    assert.equal(saga?.getEstado(), EstadoSaga.COMPENSANDO);
    assert.match(saga?.getMotivo() ?? "", /No se pudo registrar el borrador.*timeout/);
    // El borrador quedó escrito pese al error: la compensación de Compras lo anula.
    assert.equal(ordenes.filas.get(ORDEN)?.getEstado(), EstadoOrden.ANULADA);

    assert.equal(bus.con(Comandos.COMPENSAR_INVENTARIO)[0].payload.ventaId, VENTA);
    assert.equal(bus.con(Comandos.COMPENSAR_VENTA)[0].payload.ventaId, VENTA);
    assert.equal(bus.con(Comandos.CONFIRMAR_VENTA).length, 0);
    assert.equal(bus.con(Comandos.ORDEN_BORRADOR_CREADA).length, 0);
  });

  test("stock.liberado cierra la compensación con el historial completo", async () => {
    ordenes.fallarProximoBorrador = true;
    await orq.onVentaIniciada(ventaIniciada);
    await orq.onStockReservado({ ventaId: VENTA, productosBajoMinimo: bajoMinimo });
    await orq.onStockLiberado({ ventaId: VENTA, reservasLiberadas: 1 });

    const saga = await sagas.findById(VENTA);
    assert.equal(saga?.getEstado(), EstadoSaga.COMPENSADA);
    assert.deepEqual(saga?.getHistorial().map(p => p.paso),
      ["INICIO", "RESERVA_STOCK", "BORRADOR_REPOSICION", "COMPENSACION", "BORRADOR_ANULADO", "STOCK_LIBERADO"]);
  });

  test("stock.reservado reentregado durante la compensación reenvía las compensaciones sin duplicar la anulación", async () => {
    ordenes.fallarProximoBorrador = true;
    await orq.onVentaIniciada(ventaIniciada);
    await orq.onStockReservado({ ventaId: VENTA, productosBajoMinimo: bajoMinimo });
    await orq.onStockReservado({ ventaId: VENTA, productosBajoMinimo: bajoMinimo });

    const saga = await sagas.findById(VENTA);
    assert.equal(saga?.getHistorial().filter(p => p.paso === "BORRADOR_ANULADO").length, 1);
    assert.equal(bus.con(Comandos.COMPENSAR_INVENTARIO).length, 2);
  });

  test("stock.reserva_fallida rechaza la venta sin compensar nada", async () => {
    await orq.onVentaIniciada(ventaIniciada);
    await orq.onReservaFallida({
      ventaId: VENTA, productoId: "ibuprofeno", cantidadSolicitada: 3, cantidadDisponible: 1, motivo: "STOCK_INSUFICIENTE"
    });

    assert.equal((await sagas.findById(VENTA))?.getEstado(), EstadoSaga.RECHAZADA);
    const rechazo = bus.con(Comandos.RECHAZAR_VENTA);
    assert.equal(rechazo.length, 1);
    assert.match(String(rechazo[0].payload.motivo), /STOCK_INSUFICIENTE.*solicitadas 3.*disponibles 1/);
    assert.equal(bus.con(Comandos.COMPENSAR_INVENTARIO).length, 0);
  });

  test("stock.reservado reentregado tras confirmar no crea un segundo borrador", async () => {
    await orq.onVentaIniciada(ventaIniciada);
    await orq.onStockReservado({ ventaId: VENTA, productosBajoMinimo: bajoMinimo });
    await orq.onStockReservado({ ventaId: VENTA, productosBajoMinimo: bajoMinimo });

    assert.equal(ordenes.filas.size, 1);
    assert.equal(bus.con(Comandos.ORDEN_BORRADOR_CREADA).length, 1);
    // Reenvía la confirmación por si el primer envío se perdió; Ventas es idempotente.
    assert.equal(bus.con(Comandos.CONFIRMAR_VENTA).length, 2);
  });

  test("recuperación tras caída: si el borrador ya existía, lo reutiliza y confirma", async () => {
    await orq.onVentaIniciada(ventaIniciada);
    // Caída a mitad del paso 3: el borrador quedó guardado, pero la saga no.
    await orq.onStockReservado({ ventaId: VENTA, productosBajoMinimo: bajoMinimo });
    const fila = sagas.filas.get(VENTA)!;
    fila.estado = EstadoSaga.STOCK_RESERVADO;
    fila.historial = fila.historial.filter(p => p.paso !== "BORRADOR_REPOSICION" && p.paso !== "CONFIRMACION");

    await orq.onStockReservado({ ventaId: VENTA, productosBajoMinimo: bajoMinimo });

    assert.equal(ordenes.filas.size, 1);
    assert.equal((await sagas.findById(VENTA))?.getEstado(), EstadoSaga.CONFIRMADA);
  });

  test("eventos de una venta desconocida se ignoran sin romper el consumidor", async () => {
    assert.equal(await orq.onStockReservado({ ventaId: "desconocida" }), null);
    assert.equal(await orq.onReservaFallida({ ventaId: "desconocida" }), null);
    assert.equal(bus.mensajes.length, 0);
  });
});
