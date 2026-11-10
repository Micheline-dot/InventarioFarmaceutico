package com.farmacia.inventario.domain.model;

import java.time.LocalDateTime;
import java.util.UUID;

/**
 * Reserva de unidades de un lote para una venta en curso.
 *
 * Ciclo de vida dentro de la saga:
 * <pre>
 *   PENDIENTE ──confirmar()──▶ CONFIRMADA   (la saga terminó bien)
 *       │
 *       └──liberar()─────────▶ LIBERADA     (compensación: el stock vuelve al lote)
 * </pre>
 * Ambas transiciones son idempotentes, porque RabbitMQ entrega "al menos una
 * vez" y el mismo comando puede llegar dos veces (ADR-003).
 */
public class ReservaStock {
    private final UUID id;
    private final UUID ventaId;
    private final UUID productoId;
    private final UUID loteId;
    private final int cantidad;
    private EstadoReserva estado;
    private final LocalDateTime fechaCreacion;

    public ReservaStock(UUID id, UUID ventaId, UUID productoId, UUID loteId, int cantidad, EstadoReserva estado, LocalDateTime fechaCreacion) {
        if (cantidad <= 0) {
            throw new IllegalArgumentException("La cantidad reservada debe ser mayor a cero");
        }
        this.id = id != null ? id : UUID.randomUUID();
        this.ventaId = ventaId;
        this.productoId = productoId;
        this.loteId = loteId;
        this.cantidad = cantidad;
        this.estado = estado != null ? estado : EstadoReserva.PENDIENTE;
        this.fechaCreacion = fechaCreacion != null ? fechaCreacion : LocalDateTime.now();
    }

    /** @return {@code true} si hubo transición; {@code false} si ya estaba confirmada. */
    public boolean confirmar() {
        if (this.estado == EstadoReserva.CONFIRMADA) {
            return false;
        }
        if (this.estado == EstadoReserva.LIBERADA) {
            throw new IllegalStateException("No se puede confirmar la reserva " + id + ": ya fue liberada por compensación");
        }
        this.estado = EstadoReserva.CONFIRMADA;
        return true;
    }

    /**
     * Libera la reserva por compensación.
     *
     * @return {@code true} si hubo transición y el llamador debe devolver el
     *         stock al lote; {@code false} si ya estaba liberada (reentrega).
     */
    public boolean liberar() {
        if (this.estado == EstadoReserva.LIBERADA) {
            return false;
        }
        if (this.estado == EstadoReserva.CONFIRMADA) {
            throw new IllegalStateException("No se puede liberar la reserva " + id + ": la venta ya fue confirmada");
        }
        this.estado = EstadoReserva.LIBERADA;
        return true;
    }

    public boolean estaPendiente() {
        return this.estado == EstadoReserva.PENDIENTE;
    }

    public UUID getId() { return id; }
    public UUID getVentaId() { return ventaId; }
    public UUID getProductoId() { return productoId; }
    public UUID getLoteId() { return loteId; }
    public int getCantidad() { return cantidad; }
    public EstadoReserva getEstado() { return estado; }
    public LocalDateTime getFechaCreacion() { return fechaCreacion; }
}
