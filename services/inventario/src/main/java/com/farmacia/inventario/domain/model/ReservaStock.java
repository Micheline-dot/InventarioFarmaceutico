package com.farmacia.inventario.domain.model;

import java.time.LocalDateTime;
import java.util.UUID;

public class ReservaStock {
    private final UUID id;
    private final UUID ventaId;
    private final UUID productoId;
    private final UUID loteId;
    private final int cantidad;
    private EstadoReserva estado;
    private final LocalDateTime fechaCreacion;

    public ReservaStock(UUID id, UUID ventaId, UUID productoId, UUID loteId, int cantidad, EstadoReserva estado, LocalDateTime fechaCreacion) {
        this.id = id != null ? id : UUID.randomUUID();
        this.ventaId = ventaId;
        this.productoId = productoId;
        this.loteId = loteId;
        this.cantidad = cantidad;
        this.estado = estado != null ? estado : EstadoReserva.PENDIENTE;
        this.fechaCreacion = fechaCreacion != null ? fechaCreacion : LocalDateTime.now();
    }

    public void confirmar() {
        if (this.estado != EstadoReserva.PENDIENTE) {
            throw new IllegalStateException("Solo reservas pendientes pueden confirmarse");
        }
        this.estado = EstadoReserva.CONFIRMADA;
    }

    public void liberarPorCompensacion() {
        if (this.estado == EstadoReserva.LIBERADA) {
            return;
        }
        this.estado = EstadoReserva.LIBERADA;
    }

    public UUID getId() { return id; }
    public UUID getVentaId() { return ventaId; }
    public UUID getProductoId() { return productoId; }
    public UUID getLoteId() { return loteId; }
    public int getCantidad() { return cantidad; }
    public EstadoReserva getEstado() { return estado; }
    public LocalDateTime getFechaCreacion() { return fechaCreacion; }
}
