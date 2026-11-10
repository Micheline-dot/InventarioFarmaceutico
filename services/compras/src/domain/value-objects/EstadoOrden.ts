/**
 * Ciclo de vida de una orden de compra (plan de acción, punto 8.3):
 *
 *   BORRADOR ──aprobación del responsable + proveedor OK──▶ APROBADA ──recepción──▶ ENTREGADA
 *      │  (si el proveedor falla, sigue en BORRADOR con su último error y puede reintentarse)
 *      └──compensación de la saga──▶ ANULADA
 *
 * La orden entra a la saga de venta como BORRADOR: es el paso compensable de
 * Compras. La compra real se confirma después, fuera de la saga, así que un
 * proveedor caído nunca anula una venta ya cobrada.
 */
export enum EstadoOrden {
  BORRADOR = "BORRADOR",
  APROBADA = "APROBADA",
  ANULADA = "ANULADA",
  ENTREGADA = "ENTREGADA"
}

/** Estados escritos por versiones anteriores del servicio. */
const ESTADOS_HEREDADOS: Record<string, EstadoOrden> = {
  SOLICITADA: EstadoOrden.BORRADOR,
  CANCELADA: EstadoOrden.ANULADA
};

export function estadoOrdenDesde(valor: string | undefined): EstadoOrden {
  if (!valor) return EstadoOrden.BORRADOR;
  if ((Object.values(EstadoOrden) as string[]).includes(valor)) return valor as EstadoOrden;
  return ESTADOS_HEREDADOS[valor] ?? EstadoOrden.BORRADOR;
}
