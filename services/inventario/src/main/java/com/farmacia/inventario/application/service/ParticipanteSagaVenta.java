package com.farmacia.inventario.application.service;

import com.farmacia.inventario.domain.model.LineaReserva;
import com.farmacia.inventario.domain.model.StockInsuficienteException;
import com.farmacia.inventario.domain.port.in.ReservarStockUseCase;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.UUID;

/**
 * Papel de Inventario en la saga de venta orquestada por Compras.
 *
 * Esta clase es deliberadamente NO transaccional. Coordina dos transacciones
 * independientes sobre {@link ReservarStockUseCase}:
 * <ol>
 *   <li>{@code reservarParaVenta}: todo o nada sobre las líneas de la venta.</li>
 *   <li>Si la regla de negocio la rechaza, {@code registrarReservaFallida} en
 *       una transacción nueva.</li>
 * </ol>
 * Antes ambas cosas ocurrían en la misma transacción: el evento de fallo se
 * escribía en el outbox y a continuación se lanzaba la excepción, que revertía
 * la transacción... y se llevaba el evento con ella. El orquestador nunca se
 * enteraba de que la venta había sido rechazada.
 */
@Service
public class ParticipanteSagaVenta {

    private static final Logger log = LoggerFactory.getLogger(ParticipanteSagaVenta.class);

    private final ReservarStockUseCase reservarStock;

    public ParticipanteSagaVenta(ReservarStockUseCase reservarStock) {
        this.reservarStock = reservarStock;
    }

    /**
     * @return {@code true} si el stock quedó reservado; {@code false} si la
     *         venta fue rechazada por falta de stock (y ya se notificó).
     */
    public boolean procesarSolicitudReserva(UUID ventaId, List<LineaReserva> lineas) {
        try {
            ReservarStockUseCase.ResultadoReserva resultado = reservarStock.reservarParaVenta(ventaId, lineas);
            if (resultado.yaProcesada()) {
                log.info("Venta {} ya tenía reservas: comando reentregado, no se descuenta de nuevo", ventaId);
            } else {
                log.info("Venta {}: {} reservas creadas", ventaId, resultado.reservas().size());
            }
            return true;
        } catch (StockInsuficienteException e) {
            log.info("Venta {} rechazada: {}", ventaId, e.getMessage());
            reservarStock.registrarReservaFallida(
                    ventaId, e.getProductoId(), e.getCantidadSolicitada(), e.getCantidadDisponible(),
                    "STOCK_INSUFICIENTE");
            return false;
        }
    }
}
