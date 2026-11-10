import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { createComprasSubgraphServer } from "../src/infrastructure/graphql/ComprasSubgraph";
import { AprobarOrdenCompraHandler } from "../src/application/commands/AprobarOrdenCompraHandler";
import { SagaVenta } from "../src/domain/aggregates/SagaVenta";
import { CircuitBreaker } from "../src/infrastructure/resiliencia/CircuitBreaker";
import { IdempotenciaEnMemoria, OrdenesEnMemoria, ProveedorFalso, ProveedoresEnMemoria, PublisherEspia, SagasEnMemoria } from "./fakes";
import { ProveedoresHandler } from "../src/application/commands/ProveedoresHandler";
import { RecibirOrdenCompraHandler } from "../src/application/commands/RecibirOrdenCompraHandler";

function crearServidor(opciones: { sagas?: SagasEnMemoria; ordenes?: OrdenesEnMemoria; proveedor?: ProveedorFalso } = {}) {
  const ordenRepo = opciones.ordenes ?? new OrdenesEnMemoria();
  const circuito = new CircuitBreaker({ nombre: "proveedor", umbralFallos: 3, esperaMs: 1000, timeoutMs: 500 });
  const proveedorRepo = new ProveedoresEnMemoria();
  return createComprasSubgraphServer({
    proveedorRepo,
    proveedores: new ProveedoresHandler(proveedorRepo, ordenRepo),
    recibirOrden: new RecibirOrdenCompraHandler(ordenRepo, new PublisherEspia()),
    ordenRepo,
    idempotenciaRepo: new IdempotenciaEnMemoria(),
    sagaRepo: opciones.sagas ?? new SagasEnMemoria(),
    aprobarOrden: new AprobarOrdenCompraHandler(ordenRepo, opciones.proveedor ?? new ProveedorFalso(), new PublisherEspia()),
    circuitoProveedor: () => circuito.instantanea()
  });
}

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
    const data = await ejecutar(crearServidor(), "{ _service { sdl } }");
    assert.match(data._service.sdl, /type SagaVenta/);
    assert.match(data._service.sdl, /type Producto\s+@key\(fields: "id", resolvable: false\)/);
  });

  test("sagaVenta devuelve el historial y referencia los productos por id para el gateway", async () => {
    const sagas = new SagasEnMemoria();
    const saga = SagaVenta.iniciar("v-42", [{ productoId: "p-9", cantidad: 1 }]);
    saga.registrarStockReservado([]);
    saga.confirmar("ok");
    await sagas.save(saga);

    const data = await ejecutar(crearServidor({ sagas }), `query($id: ID!) {
      sagaVenta(ventaId: $id) { estado historial { paso } items { producto { id } cantidad } }
    }`, { id: "v-42" });

    assert.equal(data.sagaVenta.estado, "CONFIRMADA");
    assert.deepEqual(data.sagaVenta.historial.map((p: any) => p.paso), ["INICIO", "RESERVA_STOCK", "CONFIRMACION"]);
    assert.deepEqual(data.sagaVenta.items, [{ producto: { id: "p-9" }, cantidad: 1 }]);
  });

  test("crearOrdenCompra deja un BORRADOR y aprobarOrdenCompra lo aprueba con el proveedor", async () => {
    const server = crearServidor();
    const { crearOrdenCompra: o } = await ejecutar(server, `mutation {
      crearOrdenCompra(proveedorId: "P1", proveedorNombre: "Droguería", detalles: [{ productoId: "p1", cantidad: 2, costoUnitario: 3 }]) { id estado }
    }`);
    assert.equal(o.estado, "BORRADOR");

    const { ordenesCompra } = await ejecutar(server, `{ ordenesCompra(estado: "BORRADOR") { id } }`);
    assert.deepEqual(ordenesCompra, [{ id: o.id }]);

    const { aprobarOrdenCompra: r } = await ejecutar(server, `mutation($id: ID!) {
      aprobarOrdenCompra(id: $id) { aprobada error orden { estado confirmacionProveedor } }
    }`, { id: o.id });
    assert.equal(r.aprobada, true);
    assert.equal(r.orden.estado, "APROBADA");
    assert.match(r.orden.confirmacionProveedor, /^CONF-/);
  });

  test("estadoProveedor expone el Circuit Breaker", async () => {
    const data = await ejecutar(crearServidor(), "{ estadoProveedor { nombre estado fallosConsecutivos umbralFallos } }");
    assert.deepEqual(data.estadoProveedor, { nombre: "proveedor", estado: "CERRADO", fallosConsecutivos: 0, umbralFallos: 3 });
  });

  test("proveedores: alta, listado y errores de negocio legibles", async () => {
    const server = crearServidor();
    const { registrarProveedor: p } = await ejecutar(server, `mutation {
      registrarProveedor(input: { nombre: "Droguería Norte", nit: "123456789", diasEntrega: 3 }) { id nombre activo }
    }`);
    assert.deepEqual(p, { id: "PROV-DROGUERIA-NORTE", nombre: "Droguería Norte", activo: true });

    const res = await server.executeOperation({ query: `mutation {
      registrarProveedor(input: { nombre: "Sin NIT", nit: "12", diasEntrega: 3 }) { id } }` });
    assert.equal(res.body.kind, "single");
    if (res.body.kind === "single") {
      assert.match(String(res.body.singleResult.errors?.[0].message), /NIT/);
      assert.equal(res.body.singleResult.errors?.[0].extensions?.code, "BAD_USER_INPUT");
    }
  });
});
