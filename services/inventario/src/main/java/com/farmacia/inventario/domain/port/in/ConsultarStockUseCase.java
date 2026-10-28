package com.farmacia.inventario.domain.port.in;

import com.farmacia.inventario.domain.model.Lote;
import com.farmacia.inventario.domain.model.Producto;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface ConsultarStockUseCase {
    List<Producto> listarTodos();
    Optional<Producto> obtenerPorId(UUID id);
    Optional<Producto> obtenerPorCodigoBarras(String codigoBarras);
    List<Lote> listarLotesPorVencer(int dias);
}
