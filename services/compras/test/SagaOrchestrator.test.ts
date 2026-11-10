import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { Comandos, SagaOrchestrator } from "../src/application/orchestrator/SagaOrchestrator";
import { EstadoOrden } from "../src/domain/value-objects/EstadoOrden";
import { EstadoSaga } from "../src/domain/value-objects/EstadoSaga";
import { OrdenesEnMemoria, ProveedorFalso, PublisherEspia, SagasEnMemoria } from "./fakes";

const VENTA = "11111111-2222-3333-4444-555555555555";
const ventaIniciada = {
  ventaId: VENTA,
  items: [{ productoId: "ibuprofeno", cantidad: 3, precioUnitario: 3.8 }]
};
const bajoMinimo = [{ productoId: "ibuprofeno", nombreComercial: "Ibuprofeno", stockActual: 2, stockMinimo: 3, cantidadSugeridaReposicion: 7 }];

describe("SagaOrchestrator — saga de venta", () => {
  let sagas: SagasEnMemoria;
  let ordenes: OrdenesEnMemoria;
  let proveedor: ProveedorFalso;
  let bus: PublisherEspia;
  let orq: SagaOrchestrator;

  beforeEach(() => {
    sagas = new SagasEnMemoria();
    ordenes = new OrdenesEnMemoria();
    proveedor = new ProveedorFalso();
    bus = new PublisherEspia();
    orq = new SagaOrchestrator(sagas, ordenes, proveedor, bus);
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

  test("sin productos bajo el mínimo, la venta se confirma sin llamar al proveedor", async () => {
    await orq.onVentaIniciada(ventaIniciada);
    await orq.onStockReservado({ ventaId: VENTA, productosBajoMinimo: [] });

    assert.equal((await sagas.findById(VENTA))?.getEstado(), EstadoSaga.CONFIRMADA);
    assert.equal(proveedor.llamadas, 0);
    assert.deepEqual(bus.claves(), [Comandos.RESERVAR_STOCK, Comandos.CONFIRMAR_VENTA]);
  });

  test("paso 2 OK: genera la orden de reposición, la aprueba y confirma la venta", async () => {
    await orq.onVentaIniciada(ventaIniciada);
    await orq.onStockReservado({ ventaId: VENTA, productosBajoMinimo: bajoMinimo });

    const saga = await sagas.findById(VENTA);
    assert.equal(saga?.getEstado(), EstadoSaga.CONFIRMADA);
    const orden = ordenes.filas.get(`ORD-V-${VENTA}`);
    assert.equal(orden?.getEstado(), EstadoOrden.APROBADA);
    assert.equal(orden?.getDetalles()[0].cantidad, 7);
    assert.deepEqual(bus.claves(), [Comandos.RESERVAR_STOCK, Comandos.ORDEN_GENERADA, Comandos.CONFIRMAR_VENTA]);
  });

  test("paso 2 falla: cancela la orden y ordena compensar Inventario y Ventas", async () => {
    proveedor.falla = true;
    await orq.onVentaIniciada(ventaIniciada);
    await orq.onStockReservado({ ventaId: VENTA, productosBajoMinimo: bajoMinimo });

    const saga = await sagas.findById(VENTA);
    assert.equal(saga?.getEstado(), EstadoSaga.COMPENSANDO);
    assert.match(saga?.getMotivo() ?? "", /Proveedor no disponible/);
    assert.equal(ordenes.filas.get(`ORD-V-${VENTA}`)?.getEstado(), EstadoOrden.CANCELADA);

    const compInv = bus.con(Comandos.COMPENSAR_INVENTARIO);
    assert.equal(compInv.length, 1);
    // A diferencia de la versión anterior, la compensación SÍ lleva ventaId:
    // sin él Inventario no tenía ninguna reserva que liberar.
    assert.equal(compInv[0].payload.ventaId, VENTA);
    assert.equal(bus.con(Comandos.COMPENSAR_VENTA)[0].payload.ventaId, VENTA);
    assert.equal(bus.con(Comandos.CONFIRMAR_VENTA).length, 0);
  });

  test("stock.liberado cierra la compensación", async () => {
    proveedor.falla = true;
    await orq.onVentaIniciada(ventaIniciada);
    await orq.onStockReservado({ ventaId: VENTA, productosBajoMinimo: bajoMinimo });
    await orq.onStockLiberado({ ventaId: VENTA, reservasLiberadas: 1 });

    const saga = await sagas.findById(VENTA);
    assert.equal(saga?.getEstado(), EstadoSaga.COMPENSADA);
    assert.deepEqual(saga?.getHistorial().map(p => p.paso),
      ["INICIO", "RESERVA_STOCK", "REPOSICION", "COMPENSACION", "STOCK_LIBERADO"]);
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

  test("stock.reservado reentregado tras confirmar no vuelve a llamar al proveedor", async () => {
    await orq.onVentaIniciada(ventaIniciada);
    await orq.onStockReservado({ ventaId: VENTA, productosBajoMinimo: bajoMinimo });
    await orq.onStockReservado({ ventaId: VENTA, productosBajoMinimo: bajoMinimo });

    assert.equal(proveedor.llamadas, 1);
    assert.equal(bus.con(Comandos.ORDEN_GENERADA).length, 1);
    // Reenvía la confirmación por si el primer envío se perdió; Ventas es idempotente.
    assert.equal(bus.con(Comandos.CONFIRMAR_VENTA).length, 2);
  });

  test("recuperación tras caída: si la orden ya estaba aprobada, confirma sin repetir la llamada", async () => {
    await orq.onVentaIniciada(ventaIniciada);
    // Simula una caída a mitad del paso 2: la orden quedó APROBADA, pero la saga no llegó a guardarse.
    await orq.onStockReservado({ ventaId: VENTA, productosBajoMinimo: bajoMinimo });
    const fila = sagas.filas.get(VENTA)!;
    fila.estado = EstadoSaga.STOCK_RESERVADO;
    const llamadasAntes = proveedor.llamadas;

    await orq.onStockReservado({ ventaId: VENTA, productosBajoMinimo: bajoMinimo });

    assert.equal(proveedor.llamadas, llamadasAntes);
    assert.equal((await sagas.findById(VENTA))?.getEstado(), EstadoSaga.CONFIRMADA);
  });

  test("eventos de una venta desconocida se ignoran sin romper el consumidor", async () => {
    assert.equal(await orq.onStockReservado({ ventaId: "desconocida" }), null);
    assert.equal(await orq.onReservaFallida({ ventaId: "desconocida" }), null);
    assert.equal(bus.mensajes.length, 0);
  });
});
