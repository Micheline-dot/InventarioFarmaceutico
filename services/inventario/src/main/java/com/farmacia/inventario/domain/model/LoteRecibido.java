package com.farmacia.inventario.domain.model;

import java.time.LocalDate;
import java.util.UUID;

/**
 * Una línea de mercadería recibida del proveedor: qué producto, en qué lote,
 * cuándo vence y cuántas unidades llegaron.
 */
public record LoteRecibido(UUID productoId, String numeroLote, LocalDate fechaVencimiento, int cantidad) {

    public LoteRecibido {
        if (productoId == null) throw new IllegalArgumentException("La línea recibida necesita un producto");
        if (numeroLote == null || numeroLote.isBlank()) throw new IllegalArgumentException("La línea recibida necesita un número de lote");
        if (fechaVencimiento == null) throw new IllegalArgumentException("La línea recibida necesita una fecha de vencimiento");
        if (cantidad <= 0) throw new IllegalArgumentException("La cantidad recibida debe ser mayor a 0");
        numeroLote = numeroLote.trim();
    }
}
