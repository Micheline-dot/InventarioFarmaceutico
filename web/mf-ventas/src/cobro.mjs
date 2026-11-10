// Lógica del cobro en el POS: arma los pagos que viajan con la venta y valida
// antes de enviar. El servidor (Ventas) vuelve a validar lo mismo.
// No hay integración bancaria: el QR solo registra la referencia de la transacción.

export const MODOS = ["EFECTIVO", "QR", "MIXTO"];

const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;

/** Billetes y monedas sugeridos para "monto recibido", a partir del total. */
export function montosSugeridos(total) {
  const t = r2(total);
  const sugeridos = new Set([t]);
  for (const b of [10, 20, 50, 100, 200]) {
    const redondeado = Math.ceil(t / b) * b;
    if (redondeado > t) sugeridos.add(redondeado);
  }
  return [...sugeridos].sort((a, b) => a - b).slice(0, 5);
}

/**
 * @param {{ modo: "EFECTIVO"|"QR"|"MIXTO", total: number, recibido?: number|string,
 *           montoQr?: number|string, referencia?: string }} datos
 * @returns {{ pagos: object[], cambio: number, error: string|null }}
 */
export function armarCobro({ modo, total, recibido, montoQr, referencia }) {
  const t = r2(total);
  const ref = String(referencia ?? "").trim();
  const errorQr = ref.length < 4 ? "Ingrese la referencia o N° de transacción del QR (mínimo 4 caracteres)." : null;

  if (t <= 0) return { pagos: [], cambio: 0, error: "El ticket está vacío." };

  if (modo === "EFECTIVO") {
    const rec = r2(recibido === "" || recibido == null ? t : recibido);
    if (rec < t) return { pagos: [], cambio: 0, error: `Faltan Bs ${(t - rec).toFixed(2)}: el efectivo recibido no cubre el total.` };
    return { pagos: [{ medio: "EFECTIVO", monto: t, montoRecibido: rec }], cambio: r2(rec - t), error: null };
  }

  if (modo === "QR") {
    if (errorQr) return { pagos: [], cambio: 0, error: errorQr };
    return { pagos: [{ medio: "QR", monto: t, referencia: ref }], cambio: 0, error: null };
  }

  if (modo === "MIXTO") {
    const qr = r2(montoQr);
    if (qr <= 0 || qr >= t) return { pagos: [], cambio: 0, error: "En un pago mixto, el monto por QR debe ser mayor a 0 y menor que el total." };
    if (errorQr) return { pagos: [], cambio: 0, error: errorQr };
    const efectivo = r2(t - qr);
    const rec = r2(recibido === "" || recibido == null ? efectivo : recibido);
    if (rec < efectivo) return { pagos: [], cambio: 0, error: `El efectivo recibido no cubre su parte (Bs ${efectivo.toFixed(2)}).` };
    return {
      pagos: [{ medio: "QR", monto: qr, referencia: ref }, { medio: "EFECTIVO", monto: efectivo, montoRecibido: rec }],
      cambio: r2(rec - efectivo),
      error: null
    };
  }

  return { pagos: [], cambio: 0, error: "Elija cómo paga el cliente." };
}

/** Forma de pago a partir de los pagos (igual que el servidor). */
export function formaDePago(pagos) {
  if (!pagos || pagos.length === 0) return "NO_REGISTRADO";
  if (pagos.length > 1) return "MIXTO";
  return pagos[0].medio;
}

export const ICONO_FORMA = { EFECTIVO: "💵", QR: "📱", MIXTO: "💵📱", NO_REGISTRADO: "❔" };
export const NOMBRE_FORMA = { EFECTIVO: "Efectivo", QR: "QR", MIXTO: "Mixto", NO_REGISTRADO: "Sin registrar" };
