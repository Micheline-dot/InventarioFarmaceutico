package com.farmacia.inventario.domain.port.in;

import com.farmacia.inventario.domain.model.Lote;
import com.farmacia.inventario.domain.model.Producto;

import java.time.LocalDate;
import java.util.UUID;

public interface AdministrarProductoUseCase {
    Producto crearProducto(String codigoBarras, String nombreComercial, String principioActivo,
                           String concentracion, int stockMinimo, boolean requiereReceta);

    Producto actualizarProducto(UUID id, String nombreComercial, String principioActivo,
                                String concentracion, int stockMinimo, boolean requiereReceta);

    boolean eliminarProducto(UUID id);

    Lote registrarLote(UUID productoId, String numeroLote, LocalDate fechaVencimiento, int stockInicial);
}
