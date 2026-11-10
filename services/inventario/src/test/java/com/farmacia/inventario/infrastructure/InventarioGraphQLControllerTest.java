package com.farmacia.inventario.infrastructure;

import com.farmacia.inventario.config.FederationConfig;
import com.farmacia.inventario.domain.model.Producto;
import com.farmacia.inventario.domain.port.in.ActualizarStockDeltaUseCase;
import com.farmacia.inventario.domain.port.in.AdministrarProductoUseCase;
import com.farmacia.inventario.domain.port.in.ConsultarReservasUseCase;
import com.farmacia.inventario.domain.port.in.ConsultarStockUseCase;
import com.farmacia.inventario.domain.port.in.LiberarReservaUseCase;
import com.farmacia.inventario.domain.port.in.ReservarStockUseCase;
import com.farmacia.inventario.infrastructure.adapter.in.graphql.InventarioGraphQLController;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.graphql.GraphQlTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.graphql.test.tester.GraphQlTester;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Prueba el adaptador GraphQL con el esquema real y la configuración de
 * Federation, sustituyendo los casos de uso. Arranca solo la capa GraphQL:
 * no necesita PostgreSQL ni RabbitMQ.
 */
@GraphQlTest(InventarioGraphQLController.class)
@Import(FederationConfig.class)
class InventarioGraphQLControllerTest {

    @Autowired private GraphQlTester graphQlTester;

    @MockBean private ConsultarStockUseCase consultarStock;
    @MockBean private ReservarStockUseCase reservarStock;
    @MockBean private LiberarReservaUseCase liberarReserva;
    @MockBean private ActualizarStockDeltaUseCase actualizarStockDelta;
    @MockBean private AdministrarProductoUseCase administrarProducto;
    @MockBean private ConsultarReservasUseCase consultarReservas;

    private static Producto omeprazol(UUID id) {
        return new Producto(id, "7800012345682", "Omeprazol 20mg", "Omeprazol", "20 mg", 8, 12, false, List.of());
    }

    @Test
    @DisplayName("Expone _service { sdl } con Producto como entidad @key — requisito para federar")
    void exponeSdlFederado() {
        graphQlTester.document("{ _service { sdl } }")
                .execute()
                .path("_service.sdl").entity(String.class)
                .satisfies(sdl -> org.assertj.core.api.Assertions.assertThat(sdl)
                        .containsPattern("type Producto @key\\(fields : \"id\"")
                        .contains("reservasPorVenta"));
    }

    @Test
    @DisplayName("Resuelve referencias de Producto vía _entities")
    void resuelveEntidades() {
        UUID id = UUID.randomUUID();
        when(consultarStock.obtenerPorId(id)).thenReturn(Optional.of(omeprazol(id)));

        graphQlTester.document("""
                        query($reps: [_Any!]!) {
                          _entities(representations: $reps) {
                            ... on Producto { id nombreComercial bajoStockMinimo }
                          }
                        }""")
                .variable("reps", List.of(java.util.Map.of("__typename", "Producto", "id", id.toString())))
                .execute()
                .path("_entities[0].nombreComercial").entity(String.class).isEqualTo("Omeprazol 20mg")
                .path("_entities[0].bajoStockMinimo").entity(Boolean.class).isEqualTo(true);
    }

    @Test
    @DisplayName("productosBajoStockMinimo filtra por la regla del dominio")
    void bajoMinimo() {
        UUID a = UUID.randomUUID();
        Producto conStock = new Producto(UUID.randomUUID(), "1", "Con stock", "x", "x", 100, 10, false, List.of());
        when(consultarStock.listarTodos()).thenReturn(List.of(omeprazol(a), conStock));

        graphQlTester.document("{ productosBajoStockMinimo { id } }")
                .execute()
                .path("productosBajoStockMinimo").entityList(Object.class).hasSize(1)
                .path("productosBajoStockMinimo[0].id").entity(String.class).isEqualTo(a.toString());
    }

    @Test
    @DisplayName("liberarReserva(reservaId) usa el caso de uso por reserva, no el de venta")
    void liberarReservaUsaElIdCorrecto() {
        UUID reservaId = UUID.randomUUID();
        when(liberarReserva.liberarReserva(eq(reservaId), anyString())).thenReturn(true);

        graphQlTester.document("mutation($id: ID!) { liberarReserva(reservaId: $id) }")
                .variable("id", reservaId.toString())
                .execute()
                .path("liberarReserva").entity(Boolean.class).isEqualTo(true);

        verify(liberarReserva).liberarReserva(eq(reservaId), anyString());
        verify(liberarReserva, never()).liberarReservaPorVenta(any(), anyString());
    }
}
