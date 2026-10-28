package com.farmacia.inventario.infrastructure.adapter.in.amqp;

import com.farmacia.inventario.domain.port.in.ActualizarStockDeltaUseCase;
import com.farmacia.inventario.domain.port.in.LiberarReservaUseCase;
import com.farmacia.inventario.domain.port.in.ReservarStockUseCase;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.stereotype.Component;

import java.util.UUID;

@Component
public class InventarioRabbitMQConsumer {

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
    public void handleVentaIniciada(String messagePayload) {
        try {
            JsonNode root = objectMapper.readTree(messagePayload);
            String ventaId = root.get("ventaId").asText();
            JsonNode items = root.get("items");
            if (items != null && items.isArray()) {
                for (JsonNode item : items) {
                    UUID productoId = UUID.fromString(item.get("productoId").asText());
                    int cantidad = item.get("cantidad").asInt();
                    reservarUseCase.reservar(productoId, UUID.fromString(ventaId), cantidad);
                }
            }
        } catch (Exception e) {
            System.err.println("Error procesando reserva de stock: " + e.getMessage());
        }
    }

    @RabbitListener(queues = "${farmacia.rabbitmq.queue.compensar:inventario.compensar}")
    public void handleCompensacion(String messagePayload) {
        try {
            JsonNode root = objectMapper.readTree(messagePayload);
            String ventaId = root.has("ventaId") ? root.get("ventaId").asText() : null;
            String motivo = root.has("motivo") ? root.get("motivo").asText() : "Compensación automática de saga";
            if (ventaId != null) {
                liberarUseCase.liberarReservaPorVenta(UUID.fromString(ventaId), motivo);
            }
        } catch (Exception e) {
            System.err.println("Error procesando compensación de inventario: " + e.getMessage());
        }
    }
}
