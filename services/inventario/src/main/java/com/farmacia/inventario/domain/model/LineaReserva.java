package com.farmacia.inventario.domain.model;

import java.util.Objects;
import java.util.UUID;

/**
 * Una línea de una solicitud de reserva: cuántas unidades de qué producto.
 * Es el equivalente en Inventario a un ítem de la venta.
 */
public record LineaReserva(UUID productoId, int cantidad) {

    public LineaReserva {
        Objects.requireNonNull(productoId, "productoId es obligatorio");
        if (cantidad <= 0) {
            throw new IllegalArgumentException("La cantidad a reservar debe ser mayor a cero");
        }
    }
}
