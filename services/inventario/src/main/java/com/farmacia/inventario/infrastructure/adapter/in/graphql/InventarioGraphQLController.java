package com.farmacia.inventario.infrastructure.adapter.in.graphql;

import com.farmacia.inventario.domain.model.Lote;
import com.farmacia.inventario.domain.model.Producto;
import com.farmacia.inventario.domain.model.ReservaStock;
import com.farmacia.inventario.domain.port.in.ActualizarStockDeltaUseCase;
import com.farmacia.inventario.domain.port.in.AdministrarProductoUseCase;
import com.farmacia.inventario.domain.port.in.ConsultarReservasUseCase;
import com.farmacia.inventario.domain.port.in.ConsultarStockUseCase;
import com.farmacia.inventario.domain.port.in.LiberarReservaUseCase;
import com.farmacia.inventario.domain.port.in.ReservarStockUseCase;
import org.springframework.graphql.data.method.annotation.Argument;
import org.springframework.graphql.data.method.annotation.MutationMapping;
import org.springframework.graphql.data.method.annotation.QueryMapping;
import org.springframework.graphql.data.method.annotation.SchemaMapping;
import org.springframework.stereotype.Controller;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Controller
public class InventarioGraphQLController {

    private final ConsultarStockUseCase consultarStockUseCase;
    private final ReservarStockUseCase reservarStockUseCase;
    private final LiberarReservaUseCase liberarReservaUseCase;
    private final ActualizarStockDeltaUseCase actualizarStockDeltaUseCase;
    private final AdministrarProductoUseCase administrarProductoUseCase;
    private final ConsultarReservasUseCase consultarReservasUseCase;

    public InventarioGraphQLController(
            ConsultarStockUseCase consultarStockUseCase,
            ReservarStockUseCase reservarStockUseCase,
            LiberarReservaUseCase liberarReservaUseCase,
            ActualizarStockDeltaUseCase actualizarStockDeltaUseCase,
            AdministrarProductoUseCase administrarProductoUseCase,
            ConsultarReservasUseCase consultarReservasUseCase) {
        this.consultarStockUseCase = consultarStockUseCase;
        this.reservarStockUseCase = reservarStockUseCase;
        this.liberarReservaUseCase = liberarReservaUseCase;
        this.actualizarStockDeltaUseCase = actualizarStockDeltaUseCase;
        this.administrarProductoUseCase = administrarProductoUseCase;
        this.consultarReservasUseCase = consultarReservasUseCase;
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

    /**
     * Libera una reserva concreta. Antes pasaba el reservaId a
     * liberarReservaPorVenta, que lo interpretaba como un ventaId: no
     * encontraba nada y devolvía true igualmente.
     */
    @MutationMapping
    public boolean liberarReserva(@Argument String reservaId) {
        return liberarReservaUseCase.liberarReserva(UUID.fromString(reservaId), "Liberación manual GraphQL");
    }

    @MutationMapping
    public int liberarReservasDeVenta(@Argument String ventaId) {
        return liberarReservaUseCase.liberarReservaPorVenta(UUID.fromString(ventaId), "Liberación manual GraphQL");
    }

    @QueryMapping
    public List<ReservaStock> reservasPorVenta(@Argument String ventaId) {
        return consultarReservasUseCase.reservasDeVenta(UUID.fromString(ventaId));
    }

    @QueryMapping
    public List<Producto> productosBajoStockMinimo() {
        return consultarStockUseCase.listarTodos().stream()
                .filter(Producto::estaBajoStockMinimo)
                .toList();
    }

    @SchemaMapping(typeName = "Producto", field = "bajoStockMinimo")
    public boolean bajoStockMinimo(Producto producto) {
        return producto.estaBajoStockMinimo();
    }

    @MutationMapping
    public Producto actualizarStockDelta(
            @Argument String productoId,
            @Argument int delta) {
        return actualizarStockDeltaUseCase.aplicarDelta(UUID.fromString(productoId), delta);
    }

    // --- Módulo ADM de Producto ---

    @MutationMapping
    public Producto crearProducto(@Argument("input") Map<String, Object> input) {
        String codigoBarras = (String) input.get("codigoBarras");
        String nombreComercial = (String) input.get("nombreComercial");
        String principioActivo = (String) input.get("principioActivo");
        String concentracion = (String) input.get("concentracion");
        int stockMinimo = input.get("stockMinimo") != null ? ((Number) input.get("stockMinimo")).intValue() : 10;
        boolean requiereReceta = Boolean.TRUE.equals(input.get("requiereReceta"));

        return administrarProductoUseCase.crearProducto(
                codigoBarras, nombreComercial, principioActivo, concentracion, stockMinimo, requiereReceta
        );
    }

    @MutationMapping
    public Producto actualizarProducto(@Argument("input") Map<String, Object> input) {
        UUID id = UUID.fromString((String) input.get("id"));
        String nombreComercial = (String) input.get("nombreComercial");
        String principioActivo = (String) input.get("principioActivo");
        String concentracion = (String) input.get("concentracion");
        int stockMinimo = input.get("stockMinimo") != null ? ((Number) input.get("stockMinimo")).intValue() : 10;
        boolean requiereReceta = Boolean.TRUE.equals(input.get("requiereReceta"));

        return administrarProductoUseCase.actualizarProducto(
                id, nombreComercial, principioActivo, concentracion, stockMinimo, requiereReceta
        );
    }

    @MutationMapping
    public boolean eliminarProducto(@Argument String id) {
        return administrarProductoUseCase.eliminarProducto(UUID.fromString(id));
    }

    @MutationMapping
    public Lote registrarLote(@Argument("input") Map<String, Object> input) {
        UUID productoId = UUID.fromString((String) input.get("productoId"));
        String numeroLote = (String) input.get("numeroLote");
        LocalDate fechaVencimiento = LocalDate.parse((String) input.get("fechaVencimiento"));
        int stockInicial = ((Number) input.get("stockInicial")).intValue();

        return administrarProductoUseCase.registrarLote(productoId, numeroLote, fechaVencimiento, stockInicial);
    }
}
