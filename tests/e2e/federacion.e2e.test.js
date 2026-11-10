/**
 * SPIKE-02 — Una sola query al gateway resuelve entidades de los tres
 * subgrafos (Spring Boot, PHP y Node) unidas por federación.
 */
const { before, describe, test } = require("node:test");
const assert = require("node:assert/strict");
const { exigirStack, gql, crearProductoConLote, registrarVenta, esperarSaga } = require("./lib");

describe("GraphQL Federation (e2e)", () => {
  before(exigirStack);

  test("una query une Venta (PHP/Mongo) → Producto (Java/PostgreSQL) y SagaVenta (Node/DynamoDB)", async () => {
    const p = await crearProductoConLote({ stockMinimo: 1, stockLote: 10 });
    const venta = await registrarVenta([{ productoId: p.id, descripcion: "E2E", cantidad: 1, precioUnitario: 4 }]);
    await esperarSaga(venta.id, ["CONFIRMADA"]);

    const inicio = performance.now();
    const data = await gql(`query($id: ID!) {
      venta(id: $id) {
        numeroTicket estado
        items { cantidad producto { codigoBarras nombreComercial stockTotal lotes { numeroLote } } }
      }
      sagaVenta(ventaId: $id) {
        estado
        items { producto { nombreComercial bajoStockMinimo } }
      }
    }`, { id: venta.id });
    const ms = performance.now() - inicio;

    // El nombre comercial y el stock NO están en Mongo ni en DynamoDB: los aporta Inventario vía _entities.
    assert.equal(data.venta.items[0].producto.codigoBarras, p.codigoBarras);
    assert.equal(data.venta.items[0].producto.stockTotal, 9);
    assert.equal(data.sagaVenta.items[0].producto.nombreComercial, data.venta.items[0].producto.nombreComercial);
    console.log(`  query federada sobre 3 subgrafos: ${ms.toFixed(1)} ms`);
  });

  test("las órdenes de compra muestran el producto resuelto desde Inventario", async () => {
    const { ordenesCompra } = await gql(`{ ordenesCompra { id detalles { productoId producto { id } } } }`);
    for (const o of ordenesCompra) {
      for (const d of o.detalles) assert.equal(d.producto.id, d.productoId);
    }
  });

  test("el gateway rechaza campos que ningún subgrafo declara (el supergrafo no promete de más)", async () => {
    await assert.rejects(gql("{ productos { campoInexistente } }"), /Cannot query field|no field `campoInexistente`/);
  });
});
