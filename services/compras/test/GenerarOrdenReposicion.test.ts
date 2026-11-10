import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { GenerarOrdenReposicionHandler } from "../src/application/commands/GenerarOrdenReposicionHandler";
import { EstadoOrden } from "../src/domain/value-objects/EstadoOrden";
import { IdempotenciaEnMemoria, OrdenesEnMemoria, PublisherEspia } from "./fakes";

describe("CU-02 — reposición fuera de una venta", () => {
  let ordenes: OrdenesEnMemoria;
  let idem: IdempotenciaEnMemoria;
  let bus: PublisherEspia;
  let handler: GenerarOrdenReposicionHandler;

  const evento = { eventId: "evt-1", productoId: "omeprazol", nombreComercial: "Omeprazol", cantidadSugeridaReposicion: 28 };

  beforeEach(() => {
    ordenes = new OrdenesEnMemoria();
    idem = new IdempotenciaEnMemoria();
    bus = new PublisherEspia();
    handler = new GenerarOrdenReposicionHandler(ordenes, idem, bus);
  });

  test("crea un BORRADOR pendiente de aprobación y anuncia orden.borrador_creada", async () => {
    const orden = await handler.execute(evento);
    assert.equal(orden?.getEstado(), EstadoOrden.BORRADOR);
    assert.equal(orden?.getDetalles()[0].cantidad, 28);
    assert.deepEqual(bus.claves(), ["orden.borrador_creada"]);
  });

  test("ignora el evento si pertenece a una venta: el borrador lo crea la saga", async () => {
    assert.equal(await handler.execute({ ...evento, ventaId: "v1" }), null);
    assert.equal(ordenes.filas.size, 0);
  });

  test("es idempotente por eventId: una reentrega no genera un segundo borrador", async () => {
    await handler.execute(evento);
    await handler.execute(evento);
    assert.equal(ordenes.filas.size, 1);
  });
});
