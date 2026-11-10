import { test } from "node:test";
import assert from "node:assert/strict";
import { OrdenDeCompra } from "../src/domain/aggregates/OrdenDeCompra";
import { Cantidad } from "../src/domain/value-objects/Cantidad";
import { EstadoOrden, estadoOrdenDesde } from "../src/domain/value-objects/EstadoOrden";
import { PrecioUnitario } from "../src/domain/value-objects/PrecioUnitario";

function borrador() {
  const o = OrdenDeCompra.crearBorrador({ ordenId: "ORD-1", proveedorId: "P", proveedorNombre: "Droguería" });
  o.agregarDetalle("p1", new Cantidad(2), new PrecioUnitario(3.5));
  return o;
}

test("una orden nace en BORRADOR", () => {
  assert.equal(borrador().getEstado(), EstadoOrden.BORRADOR);
});

test("un borrador se aprueba (idempotente) y una orden aprobada ya no se anula ni se edita", () => {
  const o = borrador();
  assert.equal(o.aprobar("CONF-1"), true);
  assert.equal(o.aprobar("CONF-1"), false);
  assert.throws(() => o.anular("tarde"), /está APROBADA/);
  assert.throws(() => o.agregarDetalle("p2", new Cantidad(1), new PrecioUnitario(1)));
});

test("un borrador se anula (idempotente) y una orden anulada no se aprueba", () => {
  const o = borrador();
  assert.equal(o.anular("compensación"), true);
  assert.equal(o.anular("compensación"), false);
  assert.throws(() => o.aprobar("CONF"), /está ANULADA/);
});

test("un intento fallido deja el borrador con su error; aprobar después lo limpia", () => {
  const o = borrador();
  o.registrarIntentoFallido("HTTP_503");
  assert.equal(o.getEstado(), EstadoOrden.BORRADOR);
  assert.equal(o.getUltimoError(), "HTTP_503");
  o.aprobar("CONF-2");
  assert.equal(o.getUltimoError(), undefined);
});

test("no se aprueba un borrador vacío", () => {
  const o = OrdenDeCompra.crearBorrador({ ordenId: "ORD-2", proveedorId: "P", proveedorNombre: "D" });
  assert.throws(() => o.aprobar("CONF"), /no tiene detalles/);
});

test("los estados de versiones anteriores se leen con su equivalente actual", () => {
  assert.equal(estadoOrdenDesde("SOLICITADA"), EstadoOrden.BORRADOR);
  assert.equal(estadoOrdenDesde("CANCELADA"), EstadoOrden.ANULADA);
  assert.equal(estadoOrdenDesde("APROBADA"), EstadoOrden.APROBADA);
});
