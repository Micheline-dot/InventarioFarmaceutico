package com.farmacia.inventario.infrastructure.adapter.out.persistence.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.LocalDate;
import java.util.UUID;

/**
 * Modelo de persistencia de la tabla {@code lotes}.
 *
 * La relación con productos se guarda como UUID plano en lugar de
 * {@code @ManyToOne}: el agregado Producto y el agregado Lote se guardan por
 * separado en el servicio de aplicación, y una asociación gestionada por
 * Hibernate provocaría escrituras en cascada que el dominio no pidió.
 */
@Entity
@Table(name = "lotes")
public class LoteEntity {

    @Id
    @Column(name = "id", nullable = false)
    private UUID id;

    @Column(name = "producto_id", nullable = false)
    private UUID productoId;

    @Column(name = "numero_lote", nullable = false, length = 50)
    private String numeroLote;

    @Column(name = "fecha_vencimiento", nullable = false)
    private LocalDate fechaVencimiento;

    @Column(name = "stock_disponible", nullable = false)
    private int stockDisponible;

    protected LoteEntity() {
        // Requerido por JPA
    }

    public LoteEntity(UUID id, UUID productoId, String numeroLote, LocalDate fechaVencimiento, int stockDisponible) {
        this.id = id;
        this.productoId = productoId;
        this.numeroLote = numeroLote;
        this.fechaVencimiento = fechaVencimiento;
        this.stockDisponible = stockDisponible;
    }

    public UUID getId() { return id; }
    public UUID getProductoId() { return productoId; }
    public String getNumeroLote() { return numeroLote; }
    public LocalDate getFechaVencimiento() { return fechaVencimiento; }
    public int getStockDisponible() { return stockDisponible; }

    public void setStockDisponible(int stockDisponible) { this.stockDisponible = stockDisponible; }
}
