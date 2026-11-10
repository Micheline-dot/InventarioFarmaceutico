package com.farmacia.inventario.domain.port.in;

import com.farmacia.inventario.domain.model.ReservaStock;

import java.util.List;
import java.util.UUID;

public interface ConsultarReservasUseCase {
    List<ReservaStock> reservasDeVenta(UUID ventaId);
}
