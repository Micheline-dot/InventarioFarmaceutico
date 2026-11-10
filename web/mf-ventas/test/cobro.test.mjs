import { test } from "node:test";
import assert from "node:assert/strict";
import { armarCobro, formaDePago, montosSugeridos } from "../src/cobro.mjs";

test("efectivo: calcula el cambio y exige que alcance", () => {
  assert.deepEqual(armarCobro({ modo: "EFECTIVO", total: 37.5, recibido: 50 }),
    { pagos: [{ medio: "EFECTIVO", monto: 37.5, montoRecibido: 50 }], cambio: 12.5, error: null });
  assert.match(armarCobro({ modo: "EFECTIVO", total: 37.5, recibido: 20 }).error, /Faltan Bs 17.50/);
  // Sin monto recibido se asume el pago exacto.
  assert.equal(armarCobro({ modo: "EFECTIVO", total: 10, recibido: "" }).cambio, 0);
});

test("QR: exige la referencia y no tiene cambio", () => {
  assert.match(armarCobro({ modo: "QR", total: 20, referencia: "ab" }).error, /referencia/);
  assert.deepEqual(armarCobro({ modo: "QR", total: 20, referencia: " TRX-77 " }).pagos, [{ medio: "QR", monto: 20, referencia: "TRX-77" }]);
});

test("mixto: QR + efectivo suman el total, con cambio sobre la parte en efectivo", () => {
  const r = armarCobro({ modo: "MIXTO", total: 37.5, montoQr: 20, referencia: "QR-0001", recibido: 20 });
  assert.equal(r.error, null);
  assert.deepEqual(r.pagos, [{ medio: "QR", monto: 20, referencia: "QR-0001" }, { medio: "EFECTIVO", monto: 17.5, montoRecibido: 20 }]);
  assert.equal(r.cambio, 2.5);
  assert.match(armarCobro({ modo: "MIXTO", total: 37.5, montoQr: 37.5, referencia: "QR-1" }).error, /menor que el total/);
  assert.match(armarCobro({ modo: "MIXTO", total: 37.5, montoQr: 10, referencia: "QR-1", recibido: 5 }).error, /no cubre su parte/);
});

test("forma de pago y montos sugeridos", () => {
  assert.equal(formaDePago([{ medio: "QR" }]), "QR");
  assert.equal(formaDePago([{ medio: "QR" }, { medio: "EFECTIVO" }]), "MIXTO");
  assert.equal(formaDePago([]), "NO_REGISTRADO");
  assert.deepEqual(montosSugeridos(37.5), [37.5, 40, 50, 100, 200]);
});
