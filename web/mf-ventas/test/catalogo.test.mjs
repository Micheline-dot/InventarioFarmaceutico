import { test } from "node:test";
import assert from "node:assert/strict";
import { filtrarCatalogo, iniciales, normalizar, paginar, stockVendible } from "../src/catalogo.mjs";

const productos = [
  { id: "1", nombreComercial: "Paracetamol 500mg", principioActivo: "Paracetamol", codigoBarras: "780001",
    lotes: [{ numeroLote: "LT-PAR-2026-05", fechaVencimiento: "2027-01-01", stockDisponible: 80 }] },
  { id: "2", nombreComercial: "Losartán 50mg", principioActivo: "Losartán Potásico", codigoBarras: "780002",
    lotes: [{ numeroLote: "LT-LOS-2026-04", fechaVencimiento: "2026-12-01", stockDisponible: 25 }] },
  { id: "3", nombreComercial: "Amoxicilina 500mg", principioActivo: "Amoxicilina", codigoBarras: "780003",
    lotes: [
      { numeroLote: "LT-AMX-2026-01", fechaVencimiento: "2027-06-01", stockDisponible: 20 },
      { numeroLote: "LT-AMX-2025-09", fechaVencimiento: "2020-01-01", stockDisponible: 15 }
    ] }
];

test("sin búsqueda devuelve todo ordenado por nombre", () => {
  assert.deepEqual(filtrarCatalogo(productos, "").map((r) => r.producto.id), ["3", "2", "1"]);
});

test("busca por nombre sin importar mayúsculas ni tildes", () => {
  assert.deepEqual(filtrarCatalogo(productos, "losartan").map((r) => r.producto.id), ["2"]);
  assert.deepEqual(filtrarCatalogo(productos, "PARACET").map((r) => r.producto.id), ["1"]);
});

test("busca por número de lote e indica qué lote coincidió", () => {
  const [r] = filtrarCatalogo(productos, "amx-2025");
  assert.equal(r.producto.id, "3");
  assert.equal(r.loteCoincidente.numeroLote, "LT-AMX-2025-09");
});

test("busca por principio activo y por código de barras", () => {
  assert.deepEqual(filtrarCatalogo(productos, "potásico").map((r) => r.producto.id), ["2"]);
  assert.deepEqual(filtrarCatalogo(productos, "780003").map((r) => r.producto.id), ["3"]);
});

test("pagina de a 25 (5 × 5) y acota la página al rango válido", () => {
  const lista = Array.from({ length: 60 }, (_, i) => i);
  assert.deepEqual(paginar(lista, 1).elementos.length, 25);
  assert.equal(paginar(lista, 3).elementos.length, 10);
  assert.equal(paginar(lista, 99).pagina, 3);
  assert.equal(paginar([], 1).totalPaginas, 1);
});

test("el stock vendible ignora los lotes vencidos", () => {
  assert.equal(stockVendible(productos[2], "2026-11-10"), 20);
});

test("utilidades de presentación", () => {
  assert.equal(normalizar("  Ácido Fólico "), "acido folico");
  assert.equal(iniciales("Amoxicilina 500mg"), "AM");
  assert.equal(iniciales("Ibuprofeno"), "IB");
});
