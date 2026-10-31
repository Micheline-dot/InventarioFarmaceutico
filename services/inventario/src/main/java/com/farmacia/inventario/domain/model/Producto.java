package com.farmacia.inventario.domain.model;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;

public class Producto {
    private final UUID id;
    private final String codigoBarras;
    private String nombreComercial;
    private String principioActivo;
    private String concentracion;
    private int stockTotal;
    private int stockMinimo;
    private boolean requiereReceta;
    private final List<Lote> lotes;

    public Producto(UUID id, String codigoBarras, String nombreComercial, String principioActivo,
                    String concentracion, int stockTotal, int stockMinimo, boolean requiereReceta, List<Lote> lotes) {
        if (codigoBarras == null || codigoBarras.isBlank()) {
            throw new IllegalArgumentException("El código de barras no puede ser vacío");
        }
        if (nombreComercial == null || nombreComercial.isBlank()) {
            throw new IllegalArgumentException("El nombre comercial no puede ser vacío");
        }
        this.id = id != null ? id : UUID.randomUUID();
        this.codigoBarras = codigoBarras.trim();
        this.nombreComercial = nombreComercial.trim();
        this.principioActivo = principioActivo != null ? principioActivo.trim() : "";
        this.concentracion = concentracion != null ? concentracion.trim() : "";
        this.stockTotal = Math.max(stockTotal, 0);
        this.stockMinimo = Math.max(stockMinimo, 0);
        this.requiereReceta = requiereReceta;
        this.lotes = lotes != null ? new ArrayList<>(lotes) : new ArrayList<>();
    }

    public void actualizarDatosComerciales(String nombreComercial, String principioActivo,
                                           String concentracion, int stockMinimo, boolean requiereReceta) {
        if (nombreComercial == null || nombreComercial.isBlank()) {
            throw new IllegalArgumentException("El nombre comercial no puede ser vacío");
        }
        if (stockMinimo < 0) {
            throw new IllegalArgumentException("El stock mínimo no puede ser negativo");
        }
        this.nombreComercial = nombreComercial.trim();
        this.principioActivo = principioActivo != null ? principioActivo.trim() : "";
        this.concentracion = concentracion != null ? concentracion.trim() : "";
        this.stockMinimo = stockMinimo;
        this.requiereReceta = requiereReceta;
    }

    public void agregarLote(Lote lote) {
        if (lote != null) {
            this.lotes.add(lote);
            this.stockTotal += lote.getStockDisponible();
        }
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
