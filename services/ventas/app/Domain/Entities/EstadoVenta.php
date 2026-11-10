<?php

namespace App\Domain\Entities;

/**
 * Estados de la venta en la saga (docs/04-arquitectura/sagas/SAGA-venta.md).
 *
 *   BORRADOR ─sincronizar─▶ SINCRONIZANDO ─┬─ saga.confirmar.venta ─▶ CONFIRMADA
 *                                          ├─ saga.compensar.venta ─▶ COMPENSADA
 *                                          └─ saga.rechazar.venta  ─▶ RECHAZADA
 *
 * BORRADOR vive solo en el cliente offline; el servidor recibe la venta ya en
 * SINCRONIZANDO. PENDIENTE se conserva por compatibilidad con datos antiguos.
 */
enum EstadoVenta: string
{
    case BORRADOR = 'BORRADOR';
    case SINCRONIZANDO = 'SINCRONIZANDO';
    case CONFIRMADA = 'CONFIRMADA';
    case COMPENSADA = 'COMPENSADA';
    case RECHAZADA = 'RECHAZADA';
    case PENDIENTE = 'PENDIENTE';

    public function esFinal(): bool
    {
        return in_array($this, [self::CONFIRMADA, self::COMPENSADA, self::RECHAZADA], true);
    }
}
