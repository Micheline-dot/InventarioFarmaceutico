package com.farmacia.inventario.infrastructure;

import com.farmacia.inventario.application.service.ParticipanteSagaVenta;
import com.farmacia.inventario.domain.model.LineaReserva;
import com.farmacia.inventario.domain.port.in.ConfirmarReservaUseCase;
import com.farmacia.inventario.domain.port.in.LiberarReservaUseCase;
import com.farmacia.inventario.infrastructure.adapter.in.amqp.InventarioRabbitMQConsumer;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.amqp.AmqpRejectAndDontRequeueException;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageProperties;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class InventarioRabbitMQConsumerTest {

    private ParticipanteSagaVenta participante;
    private LiberarReservaUseCase liberar;
    private ConfirmarReservaUseCase confirmar;
    private InventarioRabbitMQConsumer consumer;

    @BeforeEach
    void setUp() {
        participante = mock(ParticipanteSagaVenta.class);
        liberar = mock(LiberarReservaUseCase.class);
        confirmar = mock(ConfirmarReservaUseCase.class);
        consumer = new InventarioRabbitMQConsumer(participante, liberar, confirmar, new ObjectMapper());
    }

    private static Message mensaje(String json) {
        MessageProperties props = new MessageProperties();
        props.setContentType(MessageProperties.CONTENT_TYPE_JSON);
        props.setReceivedRoutingKey("saga.reservar.stock");
        return new Message(json.getBytes(StandardCharsets.UTF_8), props);
    }

    @Test
    @DisplayName("Traduce el comando de reserva a líneas de dominio")
    void traduceComandoDeReserva() {
        UUID venta = UUID.randomUUID();
        UUID producto = UUID.randomUUID();

        consumer.handleReservarStock(mensaje("""
                {"ventaId":"%s","items":[{"productoId":"%s","cantidad":2,"precioUnitario":2.5}]}
                """.formatted(venta, producto)));

        verify(participante).procesarSolicitudReserva(venta, List.of(new LineaReserva(producto, 2)));
    }

    @Test
    @DisplayName("Un JSON inválido va a la dead-letter queue en lugar de reintentarse")
    void jsonInvalido() {
        assertThatThrownBy(() -> consumer.handleReservarStock(mensaje("{no es json")))
                .isInstanceOf(AmqpRejectAndDontRequeueException.class);
        verifyNoInteractions(participante);
    }

    @Test
    @DisplayName("Un mensaje sin ventaId se rechaza sin reencolar")
    void sinVentaId() {
        assertThatThrownBy(() -> consumer.handleCompensacion(mensaje("{\"motivo\":\"x\"}")))
                .isInstanceOf(AmqpRejectAndDontRequeueException.class);
        verifyNoInteractions(liberar);
    }

    @Test
    @DisplayName("Un fallo técnico se propaga para que Spring reintente y no se pierda el mensaje")
    void falloTecnicoSePropaga() {
        UUID venta = UUID.randomUUID();
        when(liberar.liberarReservaPorVenta(eq(venta), any())).thenThrow(new IllegalStateException("PostgreSQL caído"));

        assertThatThrownBy(() -> consumer.handleCompensacion(mensaje("{\"ventaId\":\"" + venta + "\"}")))
                .isInstanceOf(IllegalStateException.class)
                .isNotInstanceOf(AmqpRejectAndDontRequeueException.class);
    }

    @Test
    @DisplayName("La confirmación de la saga confirma las reservas de la venta")
    void confirmacion() {
        UUID venta = UUID.randomUUID();
        consumer.handleConfirmacion(mensaje("{\"ventaId\":\"" + venta + "\"}"));
        verify(confirmar).confirmarReservasDeVenta(venta);
    }
}
