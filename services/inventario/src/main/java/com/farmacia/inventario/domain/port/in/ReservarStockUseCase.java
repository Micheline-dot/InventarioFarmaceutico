package com.farmacia.inventario.domain.port.in;

import com.farmacia.inventario.domain.model.LineaReserva;
import com.farmacia.inventario.domain.model.ReservaStock;

import java.util.List;
import java.util.UUID;

/**
 * Paso 1 de la saga de venta: reservar el stock de todas las líneas.
 */
public interface ReservarStockUseCase {

    /**
     * Reserva todas las líneas de la venta de forma atómica: o se reservan
     * todas, o ninguna. Es idempotente por {@code ventaId}: si la venta ya
     * tiene reservas, devuelve las existentes sin descontar dos veces.
     *
     * @throws com.farmacia.inventario.domain.model.StockInsuficienteException
     *         si alguna línea no puede atenderse; en ese caso no queda nada descontado.
     */
    ResultadoReserva reservarParaVenta(UUID ventaId, List<LineaReserva> lineas);

    /**
     * Anuncia que la reserva de una venta fue rechazada. Se ejecuta en su
     * propia transacción, después de que la reserva revirtió: si el evento se
     * escribiera en la misma transacción, el rollback lo borraría y el
     * orquestador nunca se enteraría del rechazo.
     */
    void registrarReservaFallida(UUID ventaId, UUID productoId, int cantidadSolicitada,
                                 int cantidadDisponible, String motivo);

    /** Atajo de una sola línea, usado por la mutación GraphQL de diagnóstico. */
    default ReservaStock reservar(UUID productoId, UUID ventaId, int cantidad) {
        return reservarParaVenta(ventaId, List.of(new LineaReserva(productoId, cantidad)))
                .reservas().get(0);
    }

    record ResultadoReserva(UUID ventaId, List<ReservaStock> reservas, boolean yaProcesada) {}
}
