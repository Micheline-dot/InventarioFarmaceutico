import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { GenerarOrdenReposicionHandler } from "../src/application/commands/GenerarOrdenReposicionHandler";
import { EstadoOrden } from "../src/domain/value-objects/EstadoOrden";
import { IdempotenciaEnMemoria, OrdenesEnMemoria, ProveedorFalso, PublisherEspia } from "./fakes";

describe("CU-02 — reposición automática fuera de una venta", () => {
  let ordenes: OrdenesEnMemoria;
  let idem: IdempotenciaEnMemoria;
  let proveedor: ProveedorFalso;
  let bus: PublisherEspia;
  let handler: GenerarOrdenReposicionHandler;

  const evento = { eventId: "evt-1", productoId: "omeprazol", nombreComercial: "Omeprazol", cantidadSugeridaReposicion: 28 };

  beforeEach(() => {
    ordenes = new OrdenesEnMemoria();
    idem = new IdempotenciaEnMemoria();
    proveedor = new ProveedorFalso();
    bus = new PublisherEspia();
    handler = new GenerarOrdenReposicionHandler(ordenes, idem, proveedor, bus);
  });

  test("genera y aprueba la orden, y anuncia orden.generada", async () => {
    const orden = await handler.execute(evento);
    assert.equal(orden?.getEstado(), EstadoOrden.APROBADA);
    assert.equal(orden?.getDetalles()[0].cantidad, 28);
    assert.deepEqual(bus.claves(), ["orden.generada"]);
  });

  test("ignora el evento si pertenece a una venta: la saga ya decide la reposición", async () => {
    assert.equal(await handler.execute({ ...evento, ventaId: "v1" }), null);
    assert.equal(ordenes.filas.size, 0);
  });

  test("es idempotente por eventId: una reentrega no genera una segunda orden", async () => {
    await handler.execute(evento);
    await handler.execute(evento);
    assert.equal(ordenes.filas.size, 1);
    assert.equal(proveedor.llamadas, 1);
  });

  test("si el proveedor falla, cancela la orden y anuncia orden.fallida (sin compensar inventario)", async () => {
    proveedor.falla = true;
    const orden = await handler.execute(evento);
    assert.equal(orden?.getEstado(), EstadoOrden.CANCELADA);
    assert.deepEqual(bus.claves(), ["orden.fallida"]);
  });
});
