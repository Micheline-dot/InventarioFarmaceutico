/**
 * Tolerancia a fallos (plan de acción, Nivel 2) — Circuit Breaker de la llamada
 * al proveedor, contra el stack real. Configuración de docker-compose:
 * se abre tras 3 fallos seguidos y permite una prueba a los 10 s.
 */
const { after, before, describe, test } = require("node:test");
const assert = require("node:assert/strict");
const {
  URL, json, exigirStack, crearProductoConLote, configurarFallos, reiniciarCircuitoProveedor,
  aprobarOrden, crearOrdenManual, estadoProveedor
} = require("./lib");

describe("Tolerancia a fallos: Circuit Breaker del proveedor (e2e)", () => {
  before(async () => {
    await exigirStack();
    await reiniciarCircuitoProveedor();
  });
  after(async () => {
    await configurarFallos("proveedor", 0);
    await reiniciarCircuitoProveedor();
  });

  test("se abre tras 3 fallos, corta al instante sin llamar al proveedor y se cierra solo cuando vuelve", async () => {
    const p = await crearProductoConLote({ stockMinimo: 1, stockLote: 0 });
    const orden = await crearOrdenManual(p.id);
    assert.equal(orden.estado, "BORRADOR");

    // El proveedor fallará en sus próximas 4 llamadas.
    await configurarFallos("proveedor", 4);
    for (let i = 1; i <= 3; i++) {
      const r = await aprobarOrden(orden.id);
      assert.equal(r.aprobada, false);
      assert.match(r.error, /HTTP_503/);
    }
    const abierto = await estadoProveedor();
    assert.equal(abierto.estado, "ABIERTO");
    assert.equal(abierto.fallosConsecutivos, 3);
    assert.ok(abierto.reabreEn);

    // Con el circuito abierto ni se llama al proveedor: falla al instante con
    // CIRCUITO_ABIERTO y el 4.º fallo programado queda SIN consumir.
    const cortada = await aprobarOrden(orden.id);
    assert.equal(cortada.aprobada, false);
    assert.match(cortada.error, /CIRCUITO_ABIERTO/);
    assert.equal(cortada.orden.estado, "BORRADOR");
    const { body: inyector } = await json(`${URL.compras}/admin/fallos/proveedor`);
    assert.equal(inyector.fallosPendientes, 1, "el proveedor no debió recibir la llamada con el circuito abierto");

    // El proveedor se recupera. Pasada la espera, la llamada de prueba funciona y el circuito se cierra.
    await configurarFallos("proveedor", 0);
    const espera = Date.parse(abierto.reabreEn) - Date.now();
    await new Promise(r => setTimeout(r, Math.max(espera, 0) + 300));
    const recuperada = await aprobarOrden(orden.id);
    assert.equal(recuperada.aprobada, true, recuperada.error);
    assert.equal(recuperada.orden.estado, "APROBADA");
    assert.equal((await estadoProveedor()).estado, "CERRADO");
  });
});
