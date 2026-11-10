import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { CircuitBreaker, CircuitoAbiertoError, TimeoutError } from "../src/infrastructure/resiliencia/CircuitBreaker";
import { ProveedorConCircuitBreaker } from "../src/infrastructure/proveedor/ProveedorConCircuitBreaker";
import { ProveedorNoDisponibleError } from "../src/application/ports/IProveedorGateway";
import { crearBorradorReposicion } from "../src/application/orchestrator/SagaOrchestrator";
import { ProveedorFalso } from "./fakes";

describe("Circuit Breaker", () => {
  let ahora: number;
  let cb: CircuitBreaker;
  const ok = async () => "ok";
  const falla = async () => { throw new Error("HTTP 503"); };

  beforeEach(() => {
    ahora = 0;
    cb = new CircuitBreaker({ nombre: "proveedor", umbralFallos: 3, esperaMs: 10_000, timeoutMs: 50, reloj: () => ahora });
  });

  test("CERRADO: deja pasar llamadas y un éxito reinicia la cuenta de fallos", async () => {
    await assert.rejects(cb.ejecutar(falla));
    await assert.rejects(cb.ejecutar(falla));
    assert.equal(await cb.ejecutar(ok), "ok");
    assert.equal(cb.instantanea().fallosConsecutivos, 0);
    assert.equal(cb.instantanea().estado, "CERRADO");
  });

  test("se ABRE tras N fallos seguidos y entonces falla al instante sin llamar al servicio", async () => {
    for (let i = 0; i < 3; i++) await assert.rejects(cb.ejecutar(falla));
    assert.equal(cb.instantanea().estado, "ABIERTO");
    assert.equal(cb.instantanea().aperturas, 1);

    let llamado = false;
    await assert.rejects(cb.ejecutar(async () => { llamado = true; return "x"; }), CircuitoAbiertoError);
    assert.equal(llamado, false);
  });

  test("pasada la espera queda SEMIABIERTO: una prueba exitosa lo CIERRA", async () => {
    for (let i = 0; i < 3; i++) await assert.rejects(cb.ejecutar(falla));
    ahora += 10_000;
    assert.equal(cb.instantanea().estado, "SEMIABIERTO");
    assert.equal(await cb.ejecutar(ok), "ok");
    assert.equal(cb.instantanea().estado, "CERRADO");
  });

  test("si la prueba en SEMIABIERTO falla, vuelve a ABRIRSE de inmediato", async () => {
    for (let i = 0; i < 3; i++) await assert.rejects(cb.ejecutar(falla));
    ahora += 10_000;
    await assert.rejects(cb.ejecutar(falla));
    assert.equal(cb.instantanea().estado, "ABIERTO");
    assert.equal(cb.instantanea().aperturas, 2);
  });

  test("un timeout cuenta como fallo", async () => {
    await assert.rejects(cb.ejecutar(() => new Promise(r => setTimeout(() => r("tarde"), 200))), TimeoutError);
    assert.equal(cb.instantanea().fallosConsecutivos, 1);
  });

  test("decorador del proveedor: traduce el circuito abierto a ProveedorNoDisponibleError(CIRCUITO_ABIERTO)", async () => {
    const proveedor = new ProveedorFalso();
    proveedor.falla = true;
    const decorado = new ProveedorConCircuitBreaker(proveedor, cb);
    const orden = crearBorradorReposicion("ORD-1", [{ productoId: "p", cantidadSugeridaReposicion: 1 }], new Date());

    for (let i = 0; i < 3; i++) await assert.rejects(decorado.solicitarReposicion(orden), /servicio no disponible/);
    await assert.rejects(decorado.solicitarReposicion(orden),
      (e: unknown) => e instanceof ProveedorNoDisponibleError && e.codigo === "CIRCUITO_ABIERTO");
    assert.equal(proveedor.llamadas, 3, "con el circuito abierto el proveedor no debe recibir llamadas");
  });
});
