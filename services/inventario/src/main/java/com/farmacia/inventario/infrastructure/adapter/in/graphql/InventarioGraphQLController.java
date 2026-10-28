package com.farmacia.inventario.infrastructure.adapter.in.graphql;

import com.farmacia.inventario.domain.model.Lote;
import com.farmacia.inventario.domain.model.Producto;
import com.farmacia.inventario.domain.model.ReservaStock;
import com.farmacia.inventario.domain.port.in.ActualizarStockDeltaUseCase;
import com.farmacia.inventario.domain.port.in.ConsultarStockUseCase;
import com.farmacia.inventario.domain.port.in.LiberarReservaUseCase;
import com.farmacia.inventario.domain.port.in.ReservarStockUseCase;
import org.springframework.graphql.data.method.annotation.Argument;
import org.springframework.graphql.data.method.annotation.MutationMapping;
import org.springframework.graphql.data.method.annotation.QueryMapping;
import org.springframework.stereotype.Controller;

import java.util.List;
import java.util.UUID;

@Controller
public class InventarioGraphQLController {

    private final ConsultarStockUseCase consultarStockUseCase;
    private final ReservarStockUseCase reservarStockUseCase;
    private final LiberarReservaUseCase liberarReservaUseCase;
    private final ActualizarStockDeltaUseCase actualizarStockDeltaUseCase;

    public InventarioGraphQLController(
            ConsultarStockUseCase consultarStockUseCase,
            ReservarStockUseCase reservarStockUseCase,
            LiberarReservaUseCase liberarReservaUseCase,
            ActualizarStockDeltaUseCase actualizarStockDeltaUseCase) {
        this.consultarStockUseCase = consultarStockUseCase;
        this.reservarStockUseCase = reservarStockUseCase;
        this.liberarReservaUseCase = liberarReservaUseCase;
        this.actualizarStockDeltaUseCase = actualizarStockDeltaUseCase;
    }

    @QueryMapping
    public List<Producto> productos() {
        return consultarStockUseCase.listarTodos();
    }

    @QueryMapping
    public Producto producto(@Argument String id) {
        return consultarStockUseCase.obtenerPorId(UUID.fromString(id)).orElse(null);
    }

    @QueryMapping
    public Producto productoPorCodigo(@Argument String codigoBarras) {
        return consultarStockUseCase.obtenerPorCodigoBarras(codigoBarras).orElse(null);
    }

    @QueryMapping
    public List<Lote> lotesPorVencer(@Argument int dias) {
        return consultarStockUseCase.listarLotesPorVencer(dias);
    }

    @MutationMapping
    public ReservaStock reservarStock(
            @Argument String productoId,
            @Argument String ventaId,
            @Argument int cantidad) {
        return reservarStockUseCase.reservar(
                UUID.fromString(productoId),
                UUID.fromString(ventaId),
                cantidad
        );
    }

    @MutationMapping
    public boolean liberarReserva(@Argument String reservaId) {
        liberarReservaUseCase.liberarReservaPorVenta(UUID.fromString(reservaId), "Liberación manual GraphQL");
        return true;
    }

    @MutationMapping
    public Producto actualizarStockDelta(
            @Argument String productoId,
            @Argument int delta) {
        return actualizarStockDeltaUseCase.aplicarDelta(UUID.fromString(productoId), delta);
    }
}
