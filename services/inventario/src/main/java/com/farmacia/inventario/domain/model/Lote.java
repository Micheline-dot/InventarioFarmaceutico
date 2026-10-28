package com.farmacia.inventario.domain.model;

import java.time.LocalDate;
import java.util.UUID;

public class Lote {
    private final UUID id;
    private final UUID productoId;
    private final String numeroLote;
    private final LocalDate fechaVencimiento;
    private int stockDisponible;

    public Lote(UUID id, UUID productoId, String numeroLote, LocalDate fechaVencimiento, int stockDisponible) {
        if (stockDisponible < 0) {
            throw new IllegalArgumentException("El stock de un lote no puede ser negativo");
        }
        this.id = id;
        this.productoId = productoId;
        this.numeroLote = numeroLote;
        this.fechaVencimiento = fechaVencimiento;
        this.stockDisponible = stockDisponible;
    }

    public boolean estaVencido() {
        return LocalDate.now().isAfter(fechaVencimiento);
    }

    public boolean venceEnDias(int dias) {
        return !estaVencido() && fechaVencimiento.isBefore(LocalDate.now().plusDays(dias));
    }

    public void descontar(int cantidad) {
        if (cantidad <= 0) {
            throw new IllegalArgumentException("La cantidad a descontar debe ser mayor a cero");
        }
        if (cantidad > this.stockDisponible) {
            throw new IllegalStateException("Stock insuficiente en el lote " + numeroLote);
        }
        this.stockDisponible -= cantidad;
    }

    public void reponer(int cantidad) {
        if (cantidad <= 0) {
            throw new IllegalArgumentException("La cantidad a reponer debe ser mayor a cero");
        }
        this.stockDisponible += cantidad;
    }

    public UUID getId() { return id; }
    public UUID getProductoId() { return productoId; }
    public String getNumeroLote() { return numeroLote; }
    public LocalDate getFechaVencimiento() { return fechaVencimiento; }
    public int getStockDisponible() { return stockDisponible; }
}
