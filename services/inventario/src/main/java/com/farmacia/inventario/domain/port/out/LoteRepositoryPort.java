package com.farmacia.inventario.domain.port.out;

import com.farmacia.inventario.domain.model.Lote;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * Puerto de salida para la persistencia de Lotes farmacéuticos.
 */
public interface LoteRepositoryPort {

    List<Lote> findByProductoId(UUID productoId);

    /**
     * Lotes vigentes (no vencidos) que caducan dentro de los próximos {@code dias}.
     * Alimenta la alerta de vencimiento del requisito 9 (n8n).
     */
    List<Lote> findLotesExpiringWithin(int dias);

    /**
     * Primer lote no vencido con stock suficiente, bajo política FEFO
     * (First Expired, First Out): se despacha siempre el lote que caduca antes.
     * Toma bloqueo pesimista sobre la fila elegida para serializar reservas concurrentes.
     */
    Optional<Lote> findFirstAvailableLote(UUID productoId, int cantidad);

    Lote save(Lote lote);
}
