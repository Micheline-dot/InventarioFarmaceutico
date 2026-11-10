package com.farmacia.inventario.infrastructure.adapter.out.persistence.mapper;

import com.farmacia.inventario.domain.model.Lote;
import com.farmacia.inventario.domain.model.Producto;
import com.farmacia.inventario.domain.model.ReservaStock;
import com.farmacia.inventario.infrastructure.adapter.out.persistence.entity.LoteEntity;
import com.farmacia.inventario.infrastructure.adapter.out.persistence.entity.ProductoEntity;
import com.farmacia.inventario.infrastructure.adapter.out.persistence.entity.ReservaEntity;
import org.springframework.stereotype.Component;

import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.List;

/**
 * Traductor entre el modelo de dominio y el modelo de persistencia.
 *
 * Existe precisamente porque el dominio no puede importar JPA: toda la
 * conversión queda confinada a la capa de infraestructura.
 */
@Component
public class InventarioPersistenceMapper {

    // --- Producto ---

    /**
     * @param lotes lotes ya cargados del producto. El stockTotal se toma de la
     *              columna, no se recalcula desde los lotes: es el valor
     *              autoritativo que protege el CHECK de la tabla.
     */
    public Producto toDomain(ProductoEntity entity, List<Lote> lotes) {
        return new Producto(
                entity.getId(),
                entity.getCodigoBarras(),
                entity.getNombreComercial(),
                entity.getPrincipioActivo(),
                entity.getConcentracion(),
                entity.getStockTotal(),
                entity.getStockMinimo(),
                entity.isRequiereReceta(),
                lotes
        );
    }

    public ProductoEntity toEntity(Producto producto) {
        return new ProductoEntity(
                producto.getId(),
                producto.getCodigoBarras(),
                producto.getNombreComercial(),
                producto.getPrincipioActivo(),
                producto.getConcentracion(),
                producto.getStockTotal(),
                producto.getStockMinimo(),
                producto.isRequiereReceta()
        );
    }

    // --- Lote ---

    public Lote toDomain(LoteEntity entity) {
        return new Lote(
                entity.getId(),
                entity.getProductoId(),
                entity.getNumeroLote(),
                entity.getFechaVencimiento(),
                entity.getStockDisponible()
        );
    }

    public LoteEntity toEntity(Lote lote) {
        return new LoteEntity(
                lote.getId(),
                lote.getProductoId(),
                lote.getNumeroLote(),
                lote.getFechaVencimiento(),
                lote.getStockDisponible()
        );
    }

    // --- ReservaStock ---

    public ReservaStock toDomain(ReservaEntity entity) {
        return new ReservaStock(
                entity.getId(),
                entity.getVentaId(),
                entity.getProductoId(),
                entity.getLoteId(),
                entity.getCantidad(),
                entity.getEstado(),
                entity.getCreatedAt() != null
                        ? entity.getCreatedAt().atZoneSameInstant(ZoneId.systemDefault()).toLocalDateTime()
                        : null
        );
    }

    public ReservaEntity toEntity(ReservaStock reserva) {
        OffsetDateTime createdAt = reserva.getFechaCreacion() != null
                ? reserva.getFechaCreacion().atZone(ZoneId.systemDefault()).toOffsetDateTime()
                : OffsetDateTime.now();

        return new ReservaEntity(
                reserva.getId(),
                reserva.getVentaId(),
                reserva.getProductoId(),
                reserva.getLoteId(),
                reserva.getCantidad(),
                reserva.getEstado(),
                createdAt
        );
    }
}
