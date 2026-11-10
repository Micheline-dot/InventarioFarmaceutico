/**
 * SPIKE-04 / SPIKE-06 — Cola offline e idempotencia: los reintentos del cliente
 * y las reentregas del broker no duplican ventas ni descuentan stock dos veces.
 */
const { before, describe, test } = require("node:test");
const assert = require("node:assert/strict");
const { exigirStack, crearProductoConLote, stockDe, registrarVenta, esperarSaga, json, URL, randomUUID } = require("./lib");

describe("Idempotencia (e2e)", () => {
  before(exigirStack);

  test("5 reintentos simultáneos con la misma Idempotency-Key producen UNA venta y UN descuento", async () => {
    const p = await crearProductoConLote({ stockMinimo: 1, stockLote: 30 });
    const clave = randomUUID();
    const items = [{ productoId: p.id, descripcion: "E2E", cantidad: 2, precioUnitario: 1 }];

    // Los que llegan a la vez chocan con el índice único de Mongo; el caso de
    // uso resuelve la carrera devolviendo la venta ganadora, así que TODOS
    // los reintentos deben responder bien y con la misma venta.
    const ok = await Promise.all(Array.from({ length: 5 }, () => registrarVenta(items, clave)));
    const ids = new Set(ok.map(v => v.id));
    assert.equal(ids.size, 1, `se crearon ventas distintas: ${[...ids].join(", ")}`);

    // Un reintento posterior (la cola offline reconecta) devuelve la misma venta.
    const tardio = await registrarVenta(items, clave);
    assert.equal(tardio.id, [...ids][0]);

    await esperarSaga(tardio.id, ["CONFIRMADA"]);
    assert.equal(await stockDe(p.id), 28, "el stock se descontó más de una vez");
  });

  test("DynamoDB: la clave se acepta la primera vez y se detecta duplicada después (escritura condicional)", async () => {
    const key = randomUUID();
    const primera = await json(`${URL.compras}/api/idempotency/check`, {
      method: "POST", body: JSON.stringify({ key, payload: { ventaLocal: 42 } })
    });
    const segunda = await json(`${URL.compras}/api/idempotency/check`, {
      method: "POST", body: JSON.stringify({ key, payload: { ventaLocal: 42 } })
    });

    assert.equal(primera.status, 201);
    assert.equal(primera.body.status, "ACCEPTED");
    assert.equal(segunda.body.status, "DUPLICATED");
    assert.deepEqual(segunda.body.cached, { ventaLocal: 42 }, "debe devolver la respuesta original cacheada");
  });
});
