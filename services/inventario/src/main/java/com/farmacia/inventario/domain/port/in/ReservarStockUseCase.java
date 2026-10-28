package com.farmacia.inventario.domain.port.in;

import com.farmacia.inventario.domain.model.ReservaStock;
import java.util.UUID;

public interface ReservarStockUseCase {
    ReservaStock reservar(UUID productoId, UUID ventaId, int cantidad);
}
