package com.farmacia.inventario.domain.port.out;

import com.farmacia.inventario.domain.model.ReservaStock;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * Puerto de salida para la persistencia de Reservas de stock.
 * Las reservas son el registro que permite compensar una saga fallida.
 */
public interface ReservaRepositoryPort {

    ReservaStock save(ReservaStock reserva);

    Optional<ReservaStock> findById(UUID id);

    List<ReservaStock> findByVentaId(UUID ventaId);
}
