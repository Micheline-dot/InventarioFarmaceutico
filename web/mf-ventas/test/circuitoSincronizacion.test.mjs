import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { crearCircuitoSincronizacion } from "../src/circuitoSincronizacion.mjs";

let ahora;
let c;
beforeEach(() => {
  ahora = 0;
  c = crearCircuitoSincronizacion({ umbralFallos: 3, esperaBaseMs: 5000, esperaMaxMs: 20000, reloj: () => ahora });
});

const fallarN = (n) => { for (let i = 0; i < n; i++) { assert.equal(c.puedeIntentar(), true); c.registrarFallo(new Error("Sin conexión")); } };

test("cerrado: permite intentar y un éxito reinicia los fallos", () => {
  fallarN(2);
  c.registrarExito();
  assert.deepEqual(c.instantanea(), { estado: "CERRADO", fallos: 0, aperturas: 0, reintentoEnMs: 0, ultimoError: null });
});

test("se abre tras 3 fallos de red y bloquea los intentos durante la espera", () => {
  fallarN(3);
  assert.equal(c.instantanea().estado, "ABIERTO");
  assert.equal(c.puedeIntentar(), false);
  ahora = 4999;
  assert.equal(c.puedeIntentar(), false);
  assert.equal(c.instantanea().reintentoEnMs, 1);
});

test("vencida la espera permite UN intento (semiabierto); si funciona se cierra", () => {
  fallarN(3);
  ahora = 5000;
  assert.equal(c.puedeIntentar(), true);
  assert.equal(c.instantanea().estado, "SEMIABIERTO");
  c.registrarExito();
  assert.equal(c.instantanea().estado, "CERRADO");
});

test("si la prueba falla vuelve a abrirse con espera exponencial y tope", () => {
  fallarN(3);                                   // espera 5 s
  ahora = 5000; c.puedeIntentar(); c.registrarFallo("x");   // espera 10 s
  assert.equal(c.instantanea().reintentoEnMs, 10000);
  ahora = 15000; c.puedeIntentar(); c.registrarFallo("x");  // espera 20 s
  ahora = 35000; c.puedeIntentar(); c.registrarFallo("x");  // tope 20 s
  assert.equal(c.instantanea().reintentoEnMs, 20000);
  assert.equal(c.instantanea().aperturas, 4);
});
