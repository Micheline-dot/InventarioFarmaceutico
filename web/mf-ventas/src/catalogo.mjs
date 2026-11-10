// Búsqueda y paginación del catálogo del POS. Sin dependencias del navegador
// para poder probarlo con node:test.

export const POR_PAGINA = 25; // cuadrícula de 5 × 5

/** Minúsculas y sin tildes: "Losartán" coincide con "losartan". */
export function normalizar(texto) {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

const hoy = () => new Date().toISOString().slice(0, 10);

/** Unidades vendibles: solo cuentan los lotes no vencidos (FEFO). */
export function stockVendible(producto, fechaHoy = hoy()) {
  return (producto.lotes ?? [])
    .filter((l) => l.fechaVencimiento >= fechaHoy)
    .reduce((s, l) => s + l.stockDisponible, 0);
}

/**
 * Filtra por nombre comercial, principio activo, código de barras o número de
 * lote. Cada resultado indica qué lote coincidió (si la búsqueda fue por lote),
 * para mostrarlo en la tarjeta.
 *
 * @returns {{ producto: object, loteCoincidente: object | null }[]}
 */
export function filtrarCatalogo(productos, consulta) {
  const q = normalizar(consulta);
  const ordenados = [...productos].sort((a, b) => a.nombreComercial.localeCompare(b.nombreComercial, "es"));
  if (!q) return ordenados.map((producto) => ({ producto, loteCoincidente: null }));

  const resultados = [];
  for (const producto of ordenados) {
    const loteCoincidente = (producto.lotes ?? []).find((l) => normalizar(l.numeroLote).includes(q)) ?? null;
    const coincideProducto = [producto.nombreComercial, producto.principioActivo, producto.codigoBarras]
      .some((campo) => normalizar(campo).includes(q));
    if (coincideProducto || loteCoincidente) resultados.push({ producto, loteCoincidente });
  }
  return resultados;
}

/** Devuelve la página pedida (acotada al rango válido) y el total de páginas. */
export function paginar(lista, pagina, porPagina = POR_PAGINA) {
  const totalPaginas = Math.max(1, Math.ceil(lista.length / porPagina));
  const actual = Math.min(Math.max(1, pagina), totalPaginas);
  const inicio = (actual - 1) * porPagina;
  return { elementos: lista.slice(inicio, inicio + porPagina), pagina: actual, totalPaginas };
}

/** Iniciales para la tarjeta sin foto: "Amoxicilina 500mg" → "AM". */
export function iniciales(nombre) {
  const palabras = String(nombre ?? "").replace(/[^\p{L}\s]/gu, " ").trim().split(/\s+/).filter(Boolean);
  if (palabras.length === 0) return "?";
  if (palabras.length === 1) return palabras[0].slice(0, 2).toUpperCase();
  return (palabras[0][0] + palabras[1][0]).toUpperCase();
}
