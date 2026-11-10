import { test } from "node:test";
import assert from "node:assert/strict";
import { SagaVenta } from "../src/domain/aggregates/SagaVenta";
import { EstadoSaga } from "../src/domain/value-objects/EstadoSaga";

const items = [{ productoId: "p1", cantidad: 2 }];

test("una saga nace INICIADA y registra el paso de inicio", () => {
  const saga = SagaVenta.iniciar("v1", items);
  assert.equal(saga.getEstado(), EstadoSaga.INICIADA);
  assert.equal(saga.getHistorial()[0].paso, "INICIO");
});

test("no se puede iniciar una saga sin items ni con cantidades no positivas", () => {
  assert.throws(() => SagaVenta.iniciar("v1", []));
  assert.throws(() => SagaVenta.iniciar("v1", [{ productoId: "p", cantidad: 0 }]));
});

test("camino feliz: INICIADA → STOCK_RESERVADO → CONFIRMADA", () => {
  const saga = SagaVenta.iniciar("v1", items);
  assert.equal(saga.registrarStockReservado([]), true);
  assert.equal(saga.confirmar("ok"), true);
  assert.equal(saga.getEstado(), EstadoSaga.CONFIRMADA);
  assert.equal(saga.estaFinalizada(), true);
});

test("compensación: STOCK_RESERVADO → COMPENSANDO → COMPENSADA", () => {
  const saga = SagaVenta.iniciar("v1", items);
  saga.registrarStockReservado([]);
  assert.equal(saga.iniciarCompensacion("HTTP_503"), true);
  assert.equal(saga.getEstado(), EstadoSaga.COMPENSANDO);
  assert.equal(saga.estaFinalizada(), false);
  assert.equal(saga.marcarCompensada(1), true);
  assert.equal(saga.getEstado(), EstadoSaga.COMPENSADA);
  assert.equal(saga.getMotivo(), "HTTP_503");
});

test("rechazo: solo desde INICIADA, nada que compensar", () => {
  const saga = SagaVenta.iniciar("v1", items);
  assert.equal(saga.rechazar("STOCK_INSUFICIENTE"), true);
  assert.equal(saga.getEstado(), EstadoSaga.RECHAZADA);

  const reservada = SagaVenta.iniciar("v2", items);
  reservada.registrarStockReservado([]);
  assert.throws(() => reservada.rechazar("tarde"), /No se puede rechazar/);
});

test("las transiciones repetidas son idempotentes (entrega al menos una vez)", () => {
  const saga = SagaVenta.iniciar("v1", items);
  assert.equal(saga.registrarStockReservado([]), true);
  assert.equal(saga.registrarStockReservado([]), false);
  saga.confirmar("ok");
  assert.equal(saga.confirmar("ok"), false);
  assert.equal(saga.getHistorial().filter(p => p.paso === "CONFIRMACION").length, 1);
});

test("una saga confirmada no puede compensarse", () => {
  const saga = SagaVenta.iniciar("v1", items);
  saga.registrarStockReservado([]);
  saga.confirmar("ok");
  assert.throws(() => saga.iniciarCompensacion("tarde"));
});

test("borrador de reposición: se registra una sola vez y su anulación solo durante la compensación", () => {
  const saga = SagaVenta.iniciar("v1", items);
  saga.registrarStockReservado([]);
  assert.equal(saga.registrarBorradorReposicion("ORD-V-v1"), true);
  assert.equal(saga.registrarBorradorReposicion("ORD-V-v1"), false);
  assert.throws(() => saga.registrarBorradorAnulado("ORD-V-v1"), /No se puede anular/);
});
