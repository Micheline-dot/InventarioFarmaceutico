package com.farmacia.inventario.infrastructure.adapter.in.amqp;

import com.farmacia.inventario.domain.port.in.ActualizarStockDeltaUseCase;
import com.farmacia.inventario.domain.port.in.LiberarReservaUseCase;
import com.farmacia.inventario.domain.port.in.ReservarStockUseCase;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;
import java.util.UUID;

/**
 * Adaptador de entrada AMQP: traduce eventos del broker a invocaciones de casos de uso.
 *
 * Los listeners reciben {@link Message} en bruto en lugar de {@code String}
 * porque los publicadores del sistema son heterogéneos: Ventas (PHP) y el
 * relay de Inventario envían {@code content_type: application/json}, que el
 * convertidor por defecto de Spring AMQP entrega como {@code byte[]} y no como
 * {@code String}. Leer el cuerpo aquí hace al consumidor indiferente al
 * content type de quien publica.
 */
@Component
public class InventarioRabbitMQConsumer {

    private static final Logger log = LoggerFactory.getLogger(InventarioRabbitMQConsumer.class);

    private final ReservarStockUseCase reservarUseCase;
    private final LiberarReservaUseCase liberarUseCase;
    private final ActualizarStockDeltaUseCase deltaUseCase;
    private final ObjectMapper objectMapper;

    public InventarioRabbitMQConsumer(
            ReservarStockUseCase reservarUseCase,
            LiberarReservaUseCase liberarUseCase,
            ActualizarStockDeltaUseCase deltaUseCase,
            ObjectMapper objectMapper) {
        this.reservarUseCase = reservarUseCase;
        this.liberarUseCase = liberarUseCase;
        this.deltaUseCase = deltaUseCase;
        this.objectMapper = objectMapper;
    }

    @RabbitListener(queues = "${farmacia.rabbitmq.queue.reservar:inventario.reservar-stock}")
    public void handleVentaIniciada(Message message) {
        String payload = cuerpo(message);
        try {
            JsonNode root = objectMapper.readTree(payload);
            String ventaId = root.path("ventaId").asText(null);
            if (ventaId == null) {
                log.warn("Evento venta.iniciada sin ventaId, se descarta: {}", payload);
                return;
            }

            JsonNode items = root.get("items");
            if (items != null && items.isArray()) {
                for (JsonNode item : items) {
                    UUID productoId = UUID.fromString(item.get("productoId").asText());
                    int cantidad = item.get("cantidad").asInt();
                    reservarUseCase.reservar(productoId, UUID.fromString(ventaId), cantidad);
                }
            }
            log.info("Reserva de stock procesada para la venta {}", ventaId);
        } catch (Exception e) {
            log.error("Error procesando reserva de stock. Payload: {}", payload, e);
        }
    }

    @RabbitListener(queues = "${farmacia.rabbitmq.queue.compensar:inventario.compensar}")
    public void handleCompensacion(Message message) {
        String payload = cuerpo(message);
        try {
            JsonNode root = objectMapper.readTree(payload);
            String ventaId = root.path("ventaId").asText(null);
            String motivo = root.path("motivo").asText("Compensación automática de saga");

            if (ventaId == null) {
                // Ocurre con saga.compensar.inventario emitido por Compras, que
                // identifica la orden (ordenId/productoId) y no la venta. Sin
                // ventaId no hay reservas que liberar: se registra y se descarta
                // en lugar de fallar en silencio.
                log.warn("Compensación sin ventaId (motivo: {}), no hay reservas que liberar. Payload: {}",
                        motivo, payload);
                return;
            }

            liberarUseCase.liberarReservaPorVenta(UUID.fromString(ventaId), motivo);
            log.info("Compensación aplicada: reservas de la venta {} liberadas por '{}'", ventaId, motivo);
        } catch (Exception e) {
            log.error("Error procesando compensación de inventario. Payload: {}", payload, e);
        }
    }

    private String cuerpo(Message message) {
        return new String(message.getBody(), StandardCharsets.UTF_8);
    }
}
