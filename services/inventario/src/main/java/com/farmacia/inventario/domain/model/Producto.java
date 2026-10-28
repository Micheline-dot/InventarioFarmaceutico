package com.farmacia.inventario.domain.model;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;

public class Producto {
    private final UUID id;
    private final String codigoBarras;
    private final String nombreComercial;
    private final String principioActivo;
    private final String concentracion;
    private int stockTotal;
    private final int stockMinimo;
    private final boolean requiereReceta;
    private final List<Lote> lotes;

    public Producto(UUID id, String codigoBarras, String nombreComercial, String principioActivo,
                    String concentracion, int stockTotal, int stockMinimo, boolean requiereReceta, List<Lote> lotes) {
        this.id = id != null ? id : UUID.randomUUID();
        this.codigoBarras = codigoBarras;
        this.nombreComercial = nombreComercial;
        this.principioActivo = principioActivo;
        this.concentracion = concentracion;
        this.stockTotal = stockTotal;
        this.stockMinimo = stockMinimo;
        this.requiereReceta = requiereReceta;
        this.lotes = lotes != null ? new ArrayList<>(lotes) : new ArrayList<>();
    }

    public boolean estaBajoStockMinimo() {
        return this.stockTotal <= this.stockMinimo;
    }

    public int calcularCantidadSugeridaReposicion() {
        if (!estaBajoStockMinimo()) return 0;
        return (this.stockMinimo * 3) - this.stockTotal;
    }

    public boolean tieneStockSuficiente(int cantidad) {
        return cantidad > 0 && this.stockTotal >= cantidad;
    }

    public void aplicarDelta(int delta) {
        int nuevoStock = this.stockTotal + delta;
        if (nuevoStock < 0) {
            throw new IllegalStateException("La operación dejaría el stock en negativo para el producto " + nombreComercial);
        }
        this.stockTotal = nuevoStock;
    }

    public UUID getId() { return id; }
    public String getCodigoBarras() { return codigoBarras; }
    public String getNombreComercial() { return nombreComercial; }
    public String getPrincipioActivo() { return principioActivo; }
    public String getConcentracion() { return concentracion; }
    public int getStockTotal() { return stockTotal; }
    public int getStockMinimo() { return stockMinimo; }
    public boolean isRequiereReceta() { return requiereReceta; }
    public List<Lote> getLotes() { return Collections.unmodifiableList(lotes); }
}
