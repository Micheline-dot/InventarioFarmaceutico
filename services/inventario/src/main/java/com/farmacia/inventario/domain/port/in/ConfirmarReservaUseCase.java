package com.farmacia.inventario.domain.port.in;

import java.util.UUID;

/**
 * Cierre exitoso de la saga: las reservas de la venta pasan a CONFIRMADA y
 * ya no pueden compensarse.
 */
public interface ConfirmarReservaUseCase {

    /** @return cantidad de reservas que cambiaron de estado. */
    int confirmarReservasDeVenta(UUID ventaId);
}
