package com.farmacia.inventario.domain.port.in;

import java.util.UUID;

/**
 * Compensación de la saga: devuelve al lote el stock reservado.
 */
public interface LiberarReservaUseCase {

    /**
     * Libera todas las reservas pendientes de la venta.
     *
     * @return cantidad de reservas que cambiaron de estado (0 si ya estaban liberadas).
     */
    int liberarReservaPorVenta(UUID ventaId, String motivo);

    /** Libera una única reserva por su identificador. */
    boolean liberarReserva(UUID reservaId, String motivo);
}
