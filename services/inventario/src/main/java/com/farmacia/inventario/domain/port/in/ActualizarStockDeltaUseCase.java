package com.farmacia.inventario.domain.port.in;

import com.farmacia.inventario.domain.model.Producto;
import java.util.UUID;

public interface ActualizarStockDeltaUseCase {
    Producto aplicarDelta(UUID productoId, int delta);
}
