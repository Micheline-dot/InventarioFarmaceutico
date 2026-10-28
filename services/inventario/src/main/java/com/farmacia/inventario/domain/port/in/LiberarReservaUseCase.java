package com.farmacia.inventario.domain.port.in;

import java.util.UUID;

public interface LiberarReservaUseCase {
    void liberarReservaPorVenta(UUID ventaId, String motivo);
}
