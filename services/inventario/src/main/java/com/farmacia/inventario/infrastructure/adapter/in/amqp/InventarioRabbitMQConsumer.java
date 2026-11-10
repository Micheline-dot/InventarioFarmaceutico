package com.farmacia.inventario.infrastructure.adapter.in.amqp;

import com.farmacia.inventario.application.service.ParticipanteSagaVenta;
import com.farmacia.inventario.domain.model.LineaReserva;
import com.farmacia.inventario.domain.port.in.ConfirmarReservaUseCase;
import com.farmacia.inventario.domain.port.in.LiberarReservaUseCase;
import com.farmacia.inventario.domain.port.in.RegistrarRecepcionUseCase;
import com.farmacia.inventario.domain.model.LoteRecibido;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.amqp.AmqpRejectAndDontRequeueException;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * Adaptador de entrada AMQP: traduce los comandos del orquestador de la saga
 * (Compras) a invocaciones de casos de uso.
 *
 * <h2>Política de errores</h2>
 * <ul>
 *   <li><b>Mensaje mal formado</b> (JSON inválido, falta ventaId): se rechaza
 *       sin reencolar y va a la dead-letter queue. Reintentarlo no lo arreglaría.</li>
 *   <li><b>Fallo técnico</b> (PostgreSQL caído, timeout): la excepción se
 *       propaga, Spring reintenta con backoff (application.yml) y, agotados los
 *       intentos, el mensaje termina en la dead-letter queue en lugar de perderse.</li>
 *   <li><b>Rechazo de negocio</b> (stock insuficiente): no es un error; lo
 *       resuelve {@link ParticipanteSagaVenta} publicando {@code stock.reserva_fallida}.</li>
 * </ul>
 * La versión anterior capturaba toda excepción y la registraba en el log: el
 * mensaje se confirmaba igualmente y una caída momentánea de la base de datos
 * hacía desaparecer la venta de la saga.
 *
 * Los listeners reciben {@link Message} en bruto porque los publicadores son
 * heterogéneos (PHP, Node, Java) y el convertidor por defecto entrega
 * {@code application/json} como {@code byte[]}.
 */
@Component
public class InventarioRabbitMQConsumer {

    private static final Logger log = LoggerFactory.getLogger(InventarioRabbitMQConsumer.class);

    private final ParticipanteSagaVenta participanteSaga;
    private final LiberarReservaUseCase liberarUseCase;
    private final ConfirmarReservaUseCase confirmarUseCase;
    private final RegistrarRecepcionUseCase recepcionUseCase;
    private final ObjectMapper objectMapper;

    public InventarioRabbitMQConsumer(
            ParticipanteSagaVenta participanteSaga,
            LiberarReservaUseCase liberarUseCase,
            ConfirmarReservaUseCase confirmarUseCase,
            RegistrarRecepcionUseCase recepcionUseCase,
            ObjectMapper objectMapper) {
        this.participanteSaga = participanteSaga;
        this.liberarUseCase = liberarUseCase;
        this.confirmarUseCase = confirmarUseCase;
        this.recepcionUseCase = recepcionUseCase;
        this.objectMapper = objectMapper;
    }

    /** Comando {@code saga.reservar.stock}: paso 1 de la saga de venta. */
    @RabbitListener(queues = "${farmacia.rabbitmq.queue.reservar:inventario.reservar-stock}")
    public void handleReservarStock(Message message) {
        JsonNode root = leer(message);
        UUID ventaId = ventaId(root, message);

        JsonNode items = root.path("items");
        if (!items.isArray() || items.isEmpty()) {
            throw new AmqpRejectAndDontRequeueException("Comando de reserva sin items para la venta " + ventaId);
        }

        List<LineaReserva> lineas = new ArrayList<>();
        try {
            for (JsonNode item : items) {
                lineas.add(new LineaReserva(
                        UUID.fromString(item.path("productoId").asText()),
                        item.path("cantidad").asInt()));
            }
        } catch (IllegalArgumentException e) {
            throw new AmqpRejectAndDontRequeueException("Item inválido en la venta " + ventaId + ": " + e.getMessage(), e);
        }

        participanteSaga.procesarSolicitudReserva(ventaId, lineas);
    }

    /** Comando {@code saga.compensar.inventario}: devolver el stock reservado. */
    @RabbitListener(queues = "${farmacia.rabbitmq.queue.compensar:inventario.compensar}")
    public void handleCompensacion(Message message) {
        JsonNode root = leer(message);
        UUID ventaId = ventaId(root, message);
        String motivo = root.path("motivo").asText("Compensación automática de saga");

        int liberadas = liberarUseCase.liberarReservaPorVenta(ventaId, motivo);
        log.info("Compensación de la venta {} ({}): {} reservas liberadas", ventaId, motivo, liberadas);
    }

    /** Evento {@code saga.confirmar.venta}: la saga terminó bien, las reservas pasan a definitivas. */
    @RabbitListener(queues = "${farmacia.rabbitmq.queue.confirmar:inventario.confirmar-reserva}")
    public void handleConfirmacion(Message message) {
        JsonNode root = leer(message);
        UUID ventaId = ventaId(root, message);

        int confirmadas = confirmarUseCase.confirmarReservasDeVenta(ventaId);
        log.info("Venta {} confirmada: {} reservas pasan a CONFIRMADA", ventaId, confirmadas);
    }

    /**
     * Evento {@code orden.recibida} (fuera de la saga): Compras recibió la
     * mercadería de una orden aprobada y cada línea entra como lote nuevo.
     */
    @RabbitListener(queues = "${farmacia.rabbitmq.queue.recepcion:inventario.recepcion}")
    public void handleRecepcion(Message message) {
        JsonNode root = leer(message);
        String ordenId = root.path("ordenId").asText("");
        JsonNode lineas = root.path("lotes");
        if (ordenId.isBlank() || !lineas.isArray() || lineas.isEmpty()) {
            throw new AmqpRejectAndDontRequeueException("Recepción sin ordenId o sin lotes: " + root);
        }

        List<LoteRecibido> lotes = new ArrayList<>();
        try {
            for (JsonNode l : lineas) {
                lotes.add(new LoteRecibido(
                        UUID.fromString(l.path("productoId").asText()),
                        l.path("numeroLote").asText(),
                        LocalDate.parse(l.path("fechaVencimiento").asText()),
                        l.path("cantidad").asInt()));
            }
        } catch (IllegalArgumentException | DateTimeParseException e) {
            throw new AmqpRejectAndDontRequeueException("Línea inválida en la recepción de " + ordenId + ": " + e.getMessage(), e);
        }

        try {
            int creados = recepcionUseCase.registrarRecepcion(ordenId, lotes);
            log.info("Recepción de la orden {}: {} lote(s) nuevo(s) de {} línea(s)", ordenId, creados, lotes.size());
        } catch (IllegalArgumentException e) {
            // Producto inexistente o vencimiento pasado: reintentar no lo arregla.
            throw new AmqpRejectAndDontRequeueException("Recepción de " + ordenId + " rechazada: " + e.getMessage(), e);
        }
    }

    private JsonNode leer(Message message) {
        String cuerpo = new String(message.getBody(), StandardCharsets.UTF_8);
        try {
            return objectMapper.readTree(cuerpo);
        } catch (IOException e) {
            throw new AmqpRejectAndDontRequeueException("Mensaje con JSON inválido: " + cuerpo, e);
        }
    }

    private UUID ventaId(JsonNode root, Message message) {
        String valor = root.path("ventaId").asText(null);
        if (valor == null || valor.isBlank()) {
            throw new AmqpRejectAndDontRequeueException(
                    "Mensaje sin ventaId en " + message.getMessageProperties().getReceivedRoutingKey());
        }
        try {
            return UUID.fromString(valor);
        } catch (IllegalArgumentException e) {
            throw new AmqpRejectAndDontRequeueException("ventaId no es un UUID: " + valor, e);
        }
    }
}
