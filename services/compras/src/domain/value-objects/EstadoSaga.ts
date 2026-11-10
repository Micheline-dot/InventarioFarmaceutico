/**
 * Estados de la saga de venta, tal como los define
 * docs/04-arquitectura/sagas/SAGA-venta.md.
 *
 *   INICIADA ──stock.reservado──▶ STOCK_RESERVADO ──borrador OK (o no hace falta)──▶ CONFIRMADA
 *      │                                 │
 *      │                                 └──borrador falla──▶ COMPENSANDO ──stock.liberado──▶ COMPENSADA
 *      └──stock.reserva_fallida──▶ RECHAZADA
 */
export enum EstadoSaga {
  INICIADA = "INICIADA",
  STOCK_RESERVADO = "STOCK_RESERVADO",
  CONFIRMADA = "CONFIRMADA",
  COMPENSANDO = "COMPENSANDO",
  COMPENSADA = "COMPENSADA",
  RECHAZADA = "RECHAZADA"
}

export const ESTADOS_FINALES: ReadonlySet<EstadoSaga> = new Set([
  EstadoSaga.CONFIRMADA,
  EstadoSaga.COMPENSADA,
  EstadoSaga.RECHAZADA
]);
