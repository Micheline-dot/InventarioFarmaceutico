package com.farmacia.inventario.infrastructure.adapter.out.persistence.entity;

import com.farmacia.inventario.domain.model.EstadoReserva;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * Modelo de persistencia de la tabla {@code reservas}.
 *
 * {@code created_at} es {@code TIMESTAMP WITH TIME ZONE} en PostgreSQL, por eso
 * se mapea a {@link OffsetDateTime}; el mapper lo traduce al
 * {@code LocalDateTime} que usa el dominio.
 */
@Entity
@Table(name = "reservas")
public class ReservaEntity {

    @Id
    @Column(name = "id", nullable = false)
    private UUID id;

    @Column(name = "venta_id", nullable = false)
    private UUID ventaId;

    @Column(name = "producto_id", nullable = false)
    private UUID productoId;

    @Column(name = "lote_id", nullable = false)
    private UUID loteId;

    @Column(name = "cantidad", nullable = false)
    private int cantidad;

    @Enumerated(EnumType.STRING)
    @Column(name = "estado", nullable = false, length = 30)
    private EstadoReserva estado;

    @Column(name = "created_at")
    private OffsetDateTime createdAt;

    protected ReservaEntity() {
        // Requerido por JPA
    }

    public ReservaEntity(UUID id, UUID ventaId, UUID productoId, UUID loteId, int cantidad,
                         EstadoReserva estado, OffsetDateTime createdAt) {
        this.id = id;
        this.ventaId = ventaId;
        this.productoId = productoId;
        this.loteId = loteId;
        this.cantidad = cantidad;
        this.estado = estado;
        this.createdAt = createdAt;
    }

    public UUID getId() { return id; }
    public UUID getVentaId() { return ventaId; }
    public UUID getProductoId() { return productoId; }
    public UUID getLoteId() { return loteId; }
    public int getCantidad() { return cantidad; }
    public EstadoReserva getEstado() { return estado; }
    public OffsetDateTime getCreatedAt() { return createdAt; }

    public void setEstado(EstadoReserva estado) { this.estado = estado; }
}
