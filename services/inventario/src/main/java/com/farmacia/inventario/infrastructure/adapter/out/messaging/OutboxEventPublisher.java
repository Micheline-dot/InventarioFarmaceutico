package com.farmacia.inventario.infrastructure.adapter.out.messaging;

import com.farmacia.inventario.domain.port.out.EventPublisherPort;
import com.farmacia.inventario.infrastructure.adapter.out.persistence.entity.OutboxEventEntity;
import com.farmacia.inventario.infrastructure.adapter.out.persistence.jpa.SpringDataOutboxRepository;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Component;

import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

/**
 * Adaptador de salida de {@link EventPublisherPort} con patrón Transactional Outbox (ADR-002).
 *
 * No habla con RabbitMQ: inserta el evento en {@code outbox_events} dentro de la
 * transacción de negocio en curso. Si esa transacción revierte, el evento se
 * revierte con ella — es imposible anunciar al resto del sistema un cambio de
 * stock que PostgreSQL nunca confirmó.
 *
 * La entrega al broker la realiza {@link OutboxRelay} después del commit.
 */
@Component
public class OutboxEventPublisher implements EventPublisherPort {

    /** Claves que se inspeccionan, en orden, para identificar el agregado del evento. */
    private static final List<String> CLAVES_AGREGADO = List.of("productoId", "ventaId", "loteId", "ordenId");

    private final SpringDataOutboxRepository outboxRepository;
    private final ObjectMapper objectMapper;

    public OutboxEventPublisher(SpringDataOutboxRepository outboxRepository, ObjectMapper objectMapper) {
        this.outboxRepository = outboxRepository;
        this.objectMapper = objectMapper;
    }

    @Override
    public void publish(String routingKey, Map<String, Object> payload) {
        UUID eventId = UUID.randomUUID();
        OffsetDateTime ahora = OffsetDateTime.now();

        // Todo evento lleva eventId y timestamp, como exigen los contratos de
        // contracts/events/: el eventId es la clave con la que los consumidores
        // deduplican reentregas (ADR-003) y coincide con el messageId AMQP.
        Map<String, Object> cuerpo = new LinkedHashMap<>();
        cuerpo.put("eventId", eventId.toString());
        cuerpo.put("timestamp", ahora.toString());
        if (payload != null) {
            cuerpo.putAll(payload);
        }

        String payloadJson;
        try {
            payloadJson = objectMapper.writeValueAsString(cuerpo);
        } catch (JsonProcessingException e) {
            // Un evento no serializable es un defecto de programación, no una
            // condición de runtime: se propaga para que la transacción falle
            // en lugar de perder el evento en silencio.
            throw new IllegalArgumentException("Evento no serializable para la routing key " + routingKey, e);
        }

        OutboxEventEntity evento = new OutboxEventEntity(
                eventId,
                extraerTipoAgregado(routingKey),
                extraerIdAgregado(cuerpo),
                routingKey,
                payloadJson,
                ahora
        );

        outboxRepository.save(evento);
    }

    /** De "stock.bajo_minimo" deriva "stock"; de "producto.creado", "producto". */
    private String extraerTipoAgregado(String routingKey) {
        if (routingKey == null || routingKey.isBlank()) {
            return "desconocido";
        }
        int separador = routingKey.indexOf('.');
        return separador > 0 ? routingKey.substring(0, separador) : routingKey;
    }

    private String extraerIdAgregado(Map<String, Object> payload) {
        return CLAVES_AGREGADO.stream()
                .map(payload::get)
                .filter(Objects::nonNull)
                .map(Object::toString)
                .findFirst()
                .orElse("-");
    }
}
