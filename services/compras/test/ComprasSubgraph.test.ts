import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { createComprasSubgraphServer } from "../src/infrastructure/graphql/ComprasSubgraph";
import { SagaVenta } from "../src/domain/aggregates/SagaVenta";
import { IdempotenciaEnMemoria, OrdenesEnMemoria, SagasEnMemoria } from "./fakes";

async function ejecutar(server: ReturnType<typeof createComprasSubgraphServer>, query: string, variables?: Record<string, unknown>) {
  const res = await server.executeOperation({ query, variables });
  assert.equal(res.body.kind, "single");
  if (res.body.kind !== "single") throw new Error("respuesta incremental inesperada");
  assert.equal(res.body.singleResult.errors, undefined, JSON.stringify(res.body.singleResult.errors));
  // graphql-js devuelve objetos con prototipo null; se normalizan para comparar.
  return JSON.parse(JSON.stringify(res.body.singleResult.data));
}

describe("Subgrafo GraphQL de Compras", () => {
  test("publica su SDL federado con SagaVenta y la referencia a Producto", async () => {
    const server = createComprasSubgraphServer(new OrdenesEnMemoria(), new IdempotenciaEnMemoria(), new SagasEnMemoria());
    const data = await ejecutar(server, "{ _service { sdl } }");
    assert.match(data._service.sdl, /type SagaVenta/);
    assert.match(data._service.sdl, /type Producto\s+@key\(fields: "id", resolvable: false\)/);
  });

  test("sagaVenta devuelve el historial y referencia los productos por id para el gateway", async () => {
    const sagas = new SagasEnMemoria();
    const saga = SagaVenta.iniciar("v-42", [{ productoId: "p-9", cantidad: 1 }]);
    saga.registrarStockReservado([]);
    saga.confirmar("ok");
    await sagas.save(saga);

    const server = createComprasSubgraphServer(new OrdenesEnMemoria(), new IdempotenciaEnMemoria(), sagas);
    const data = await ejecutar(server, `query($id: ID!) {
      sagaVenta(ventaId: $id) { estado historial { paso } items { producto { id } cantidad } }
    }`, { id: "v-42" });

    assert.equal(data.sagaVenta.estado, "CONFIRMADA");
    assert.deepEqual(data.sagaVenta.historial.map((p: any) => p.paso), ["INICIO", "RESERVA_STOCK", "CONFIRMACION"]);
    assert.deepEqual(data.sagaVenta.items, [{ producto: { id: "p-9" }, cantidad: 1 }]);
  });
});
