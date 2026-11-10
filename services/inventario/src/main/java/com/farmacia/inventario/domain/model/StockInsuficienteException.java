package com.farmacia.inventario.domain.model;

import java.util.UUID;

/**
 * Regla de negocio violada: no hay unidades vigentes suficientes para reservar.
 *
 * Es una excepción de dominio, no técnica: el participante de la saga la
 * traduce en un {@code stock.reserva_fallida} para que el orquestador rechace
 * la venta, en lugar de tratarla como un error a reintentar.
 */
public class StockInsuficienteException extends RuntimeException {

    private final UUID productoId;
    private final int cantidadSolicitada;
    private final int cantidadDisponible;

    public StockInsuficienteException(UUID productoId, int cantidadSolicitada, int cantidadDisponible) {
        super("Stock vigente insuficiente para el producto " + productoId
                + ": solicitadas " + cantidadSolicitada + ", disponibles " + cantidadDisponible);
        this.productoId = productoId;
        this.cantidadSolicitada = cantidadSolicitada;
        this.cantidadDisponible = cantidadDisponible;
    }

    public UUID getProductoId() { return productoId; }
    public int getCantidadSolicitada() { return cantidadSolicitada; }
    public int getCantidadDisponible() { return cantidadDisponible; }
}
