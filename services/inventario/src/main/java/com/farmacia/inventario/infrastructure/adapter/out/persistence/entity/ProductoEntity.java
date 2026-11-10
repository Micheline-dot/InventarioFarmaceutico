package com.farmacia.inventario.infrastructure.adapter.out.persistence.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.util.UUID;

/**
 * Modelo de persistencia de la tabla {@code productos}.
 *
 * Deliberadamente anémico y separado de {@code domain.model.Producto}: el
 * dominio no puede conocer JPA (regla hexagonal 1, verificada por ArchUnit),
 * así que la traducción ocurre en el mapper de esta misma capa.
 */
@Entity
@Table(name = "productos")
public class ProductoEntity {

    @Id
    @Column(name = "id", nullable = false)
    private UUID id;

    @Column(name = "codigo_barras", nullable = false, length = 50, unique = true)
    private String codigoBarras;

    @Column(name = "nombre_comercial", nullable = false, length = 150)
    private String nombreComercial;

    @Column(name = "principio_activo", nullable = false, length = 150)
    private String principioActivo;

    @Column(name = "concentracion", nullable = false, length = 50)
    private String concentracion;

    @Column(name = "stock_total", nullable = false)
    private int stockTotal;

    @Column(name = "stock_minimo", nullable = false)
    private int stockMinimo;

    @Column(name = "requiere_receta", nullable = false)
    private boolean requiereReceta;

    protected ProductoEntity() {
        // Requerido por JPA
    }

    public ProductoEntity(UUID id, String codigoBarras, String nombreComercial, String principioActivo,
                          String concentracion, int stockTotal, int stockMinimo, boolean requiereReceta) {
        this.id = id;
        this.codigoBarras = codigoBarras;
        this.nombreComercial = nombreComercial;
        this.principioActivo = principioActivo;
        this.concentracion = concentracion;
        this.stockTotal = stockTotal;
        this.stockMinimo = stockMinimo;
        this.requiereReceta = requiereReceta;
    }

    public UUID getId() { return id; }
    public String getCodigoBarras() { return codigoBarras; }
    public String getNombreComercial() { return nombreComercial; }
    public String getPrincipioActivo() { return principioActivo; }
    public String getConcentracion() { return concentracion; }
    public int getStockTotal() { return stockTotal; }
    public int getStockMinimo() { return stockMinimo; }
    public boolean isRequiereReceta() { return requiereReceta; }

    public void setNombreComercial(String nombreComercial) { this.nombreComercial = nombreComercial; }
    public void setPrincipioActivo(String principioActivo) { this.principioActivo = principioActivo; }
    public void setConcentracion(String concentracion) { this.concentracion = concentracion; }
    public void setStockTotal(int stockTotal) { this.stockTotal = stockTotal; }
    public void setStockMinimo(int stockMinimo) { this.stockMinimo = stockMinimo; }
    public void setRequiereReceta(boolean requiereReceta) { this.requiereReceta = requiereReceta; }
}
