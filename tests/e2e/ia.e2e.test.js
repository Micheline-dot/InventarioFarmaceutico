/**
 * Requisito 11 / SPIKE-05 — Agente IA: las herramientas MCP devuelven los datos
 * reales del sistema (los mismos que el gateway) y el pronóstico usa models-service.
 */
const { before, describe, test } = require("node:test");
const assert = require("node:assert/strict");
const { exigirStack, gql, json, URL, crearProductoConLote } = require("./lib");

async function rpc(method, params) {
  const r = await json(`${URL.mcp}/mcp`, { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  assert.equal(r.status, 200);
  return r.body;
}

describe("Agente IA y MCP (e2e)", () => {
  before(exigirStack);

  test("tools/call consultar_stock devuelve el mismo stock que el gateway", async () => {
    const p = await crearProductoConLote({ stockMinimo: 2, stockLote: 17 });
    const { result } = await rpc("tools/call", { name: "consultar_stock_medicamento", arguments: { producto: p.codigoBarras } });
    assert.equal(result.isError, false);
    const datos = result.structuredContent.resultados[0];

    const { producto } = await gql(`query($id: ID!) { producto(id: $id) { stockTotal } }`, { id: p.id });
    assert.equal(datos.stockTotal, producto.stockTotal);
    assert.equal(datos.stockVendible, 17);
  });

  test("el agente interpreta una consulta en español y responde con datos reales", async () => {
    const r = await json(`${URL.mcp}/agente/consulta`, { method: "POST", body: JSON.stringify({ texto: "¿Qué productos están bajo el mínimo?" }) });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(r.body.herramientas.some(h => h.nombre === "productos_bajo_stock_minimo"), JSON.stringify(r.body));
  });

  test("models-service pronostica con estacionalidad semanal", async () => {
    const r = await json(`${URL.modelos}/demanda/predict`, {
      method: "POST",
      body: JSON.stringify({ producto_id: "x", historico_ventas_dias: [10, 10, 10, 10, 10, 20, 20, 10, 10, 10, 10, 10, 20, 20], dias_proyeccion: 7 })
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.modelo, "holt_winters_aditivo");
    assert.ok(r.body.proyeccion_diaria[5] > r.body.proyeccion_diaria[0]);
  });

  test("pronosticar_demanda une ventas reales (gateway) con models-service", async () => {
    const { result } = await rpc("tools/call", { name: "pronosticar_demanda", arguments: { producto: "Paracetamol", dias: 7 } });
    assert.equal(result.isError, false, result.content?.[0]?.text);
    assert.equal(result.structuredContent.proyeccion_diaria.length, 7);
    assert.ok(result.structuredContent.recomendacion);
  });
});
