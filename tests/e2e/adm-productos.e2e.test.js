/**
 * CU-05 — Administración del catálogo de productos a través del gateway.
 */
const { before, describe, test } = require("node:test");
const assert = require("node:assert/strict");
const { exigirStack, gql, gqlCrudo, crearProductoConLote, stockDe } = require("./lib");

describe("Módulo ADM de productos (e2e)", () => {
  before(exigirStack);

  test("crear → registrar lote → actualizar: el stock lo suman los lotes, no el formulario", async () => {
    const p = await crearProductoConLote({ stockMinimo: 15, stockLote: 0 });
    assert.equal(await stockDe(p.id), 0);

    await gql(`mutation($input: RegistrarLoteInput!) { registrarLote(input: $input) { id } }`, {
      input: { productoId: p.id, numeroLote: `LT-${Date.now()}`, fechaVencimiento: "2030-01-31", stockInicial: 40 }
    });
    assert.equal(await stockDe(p.id), 40);

    const { actualizarProducto } = await gql(`mutation($input: ActualizarProductoInput!) {
      actualizarProducto(input: $input) { stockMinimo requiereReceta }
    }`, { input: { id: p.id, nombreComercial: "Renombrado E2E", principioActivo: "X", concentracion: "1 mg", stockMinimo: 20, requiereReceta: true } });
    assert.deepEqual(actualizarProducto, { stockMinimo: 20, requiereReceta: true });
  });

  test("regla de negocio: no se puede registrar un código de barras duplicado", async () => {
    const p = await crearProductoConLote({ stockMinimo: 1, stockLote: 0 });
    const r = await gqlCrudo(`mutation($input: CrearProductoInput!) { crearProducto(input: $input) { id } }`, {
      input: { codigoBarras: p.codigoBarras, nombreComercial: "Duplicado", principioActivo: "X", concentracion: "1 mg" }
    });
    assert.ok(r.errors, "debió rechazarse el código duplicado");
  });

  test("regla de negocio: no se puede eliminar un producto con stock físico", async () => {
    const p = await crearProductoConLote({ stockMinimo: 1, stockLote: 5 });
    const r = await gqlCrudo(`mutation($id: ID!) { eliminarProducto(id: $id) }`, { id: p.id });
    assert.ok(r.errors, "debió rechazarse la eliminación");
    assert.equal(await stockDe(p.id), 5);
  });

  test("regla de negocio: no se admiten lotes ya vencidos", async () => {
    const p = await crearProductoConLote({ stockMinimo: 1, stockLote: 0 });
    const r = await gqlCrudo(`mutation($input: RegistrarLoteInput!) { registrarLote(input: $input) { id } }`, {
      input: { productoId: p.id, numeroLote: "LT-VIEJO", fechaVencimiento: "2020-01-01", stockInicial: 10 }
    });
    assert.ok(r.errors);
  });

  test("lotesPorVencer incluye el lote de Amoxicilina que el seed hace vencer en 5 días", async () => {
    const { lotesPorVencer } = await gql(`{ lotesPorVencer(dias: 30) { numeroLote } }`);
    assert.ok(lotesPorVencer.some(l => l.numeroLote === "LT-AMX-2025-09"), JSON.stringify(lotesPorVencer));
  });

  test("productosBajoStockMinimo incluye Omeprazol (8 ≤ 12) del seed", async () => {
    const { productosBajoStockMinimo } = await gql(`{ productosBajoStockMinimo { codigoBarras } }`);
    assert.ok(productosBajoStockMinimo.some(p => p.codigoBarras === "7800012345682"));
  });
});
