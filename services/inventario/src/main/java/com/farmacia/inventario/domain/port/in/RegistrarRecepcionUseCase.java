package com.farmacia.inventario.domain.port.in;

import com.farmacia.inventario.domain.model.LoteRecibido;

import java.util.List;

/**
 * Ingreso de mercadería: Compras anuncia {@code orden.recibida} y este caso de
 * uso crea un lote por cada línea recibida.
 */
public interface RegistrarRecepcionUseCase {

    /**
     * Idempotente: si un lote con el mismo número ya existe para el producto
     * (reentrega del evento), no se vuelve a sumar su stock.
     *
     * @return cuántos lotes nuevos se crearon
     */
    int registrarRecepcion(String ordenId, List<LoteRecibido> lotes);
}
