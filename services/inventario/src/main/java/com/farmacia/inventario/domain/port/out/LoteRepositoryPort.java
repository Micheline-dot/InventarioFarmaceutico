package com.farmacia.inventario.domain.port.out;

import com.farmacia.inventario.domain.model.Lote;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * Puerto de salida para la persistencia de Lotes farmacéuticos.
 */
public interface LoteRepositoryPort {

    Optional<Lote> findById(UUID id);

    List<Lote> findByProductoId(UUID productoId);

    /**
     * Lotes vigentes (no vencidos) que caducan dentro de los próximos {@code dias}.
     * Alimenta la alerta de vencimiento del requisito 9 (n8n).
     */
    List<Lote> findLotesExpiringWithin(int dias);

    /**
     * Lotes vigentes con stock del producto, ordenados FEFO y con bloqueo
     * pesimista ({@code SELECT ... FOR UPDATE}) para serializar reservas
     * concurrentes sobre las mismas filas.
     */
    List<Lote> findDisponiblesFefoForUpdate(UUID productoId);

    Lote save(Lote lote);
}
