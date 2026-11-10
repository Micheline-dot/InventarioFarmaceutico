import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { AprobarOrdenCompraHandler, OrdenNoAprobableError } from "../src/application/commands/AprobarOrdenCompraHandler";
import { crearBorradorReposicion } from "../src/application/orchestrator/SagaOrchestrator";
import { EstadoOrden } from "../src/domain/value-objects/EstadoOrden";
import { OrdenesEnMemoria, ProveedorFalso, PublisherEspia } from "./fakes";

describe("Aprobación de una orden (fuera de la saga)", () => {
  let ordenes: OrdenesEnMemoria;
  let proveedor: ProveedorFalso;
  let bus: PublisherEspia;
  let handler: AprobarOrdenCompraHandler;
  const ID = "ORD-V-venta-1";

  beforeEach(async () => {
    ordenes = new OrdenesEnMemoria();
    proveedor = new ProveedorFalso();
    bus = new PublisherEspia();
    handler = new AprobarOrdenCompraHandler(ordenes, proveedor, bus);
    await ordenes.save(crearBorradorReposicion(ID, [{ productoId: "p1", cantidadSugeridaReposicion: 5 }], new Date(), "venta-1"));
  });

  test("proveedor OK: la orden pasa a APROBADA y se anuncia orden.generada", async () => {
    const r = await handler.execute(ID);
    assert.equal(r.aprobada, true);
    assert.equal((await ordenes.findById(ID))?.getEstado(), EstadoOrden.APROBADA);
    assert.deepEqual(bus.claves(), ["orden.generada"]);
    assert.equal(bus.mensajes[0].payload.ventaId, "venta-1");
  });

  test("proveedor falla: la orden SIGUE en BORRADOR con su error (la venta no se toca) y se puede reintentar", async () => {
    proveedor.falla = true;
    const r = await handler.execute(ID);
    assert.equal(r.aprobada, false);
    assert.match(r.error ?? "", /Proveedor no disponible \(HTTP_503\)/);
    const orden = await ordenes.findById(ID);
    assert.equal(orden?.getEstado(), EstadoOrden.BORRADOR);
    assert.match(orden?.getUltimoError() ?? "", /HTTP_503/);
    assert.deepEqual(bus.claves(), ["orden.fallida"]);
    // Ningún comando de compensación: un proveedor caído no anula ventas.
    assert.equal(bus.mensajes.some(m => m.routingKey.startsWith("saga.")), false);

    proveedor.falla = false;
    assert.equal((await handler.execute(ID)).aprobada, true);
    assert.equal((await ordenes.findById(ID))?.getUltimoError(), undefined);
  });

  test("aprobar dos veces es idempotente: el proveedor se llama una sola vez", async () => {
    await handler.execute(ID);
    await handler.execute(ID);
    assert.equal(proveedor.llamadas, 1);
  });

  test("una orden ANULADA o inexistente no se aprueba", async () => {
    const orden = (await ordenes.findById(ID))!;
    orden.anular("compensación");
    await ordenes.save(orden);
    await assert.rejects(handler.execute(ID), OrdenNoAprobableError);
    await assert.rejects(handler.execute("no-existe"), /no existe/);
  });
});
