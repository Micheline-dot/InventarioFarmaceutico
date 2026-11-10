package com.farmacia.inventario.infrastructure.adapter.out.messaging;

import com.farmacia.inventario.infrastructure.adapter.out.persistence.entity.OutboxEventEntity;
import com.farmacia.inventario.infrastructure.adapter.out.persistence.jpa.SpringDataOutboxRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.amqp.core.MessageDeliveryMode;
import org.springframework.amqp.core.MessageProperties;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.util.List;

/**
 * Relay del Transactional Outbox: drena {@code outbox_events} hacia RabbitMQ.
 *
 * Se ejecuta después del commit de la transacción de negocio, por lo que solo
 * ve eventos ya confirmados en PostgreSQL. Si el broker está caído, las filas
 * quedan sin marcar y se reintentan en el siguiente ciclo: la entrega es
 * "al menos una vez", y de la deduplicación se encargan los consumidores
 * idempotentes (ADR-003).
 *
 * Nota de escalado: con más de una instancia de Inventario haría falta
 * {@code FOR UPDATE SKIP LOCKED} al seleccionar el lote para evitar que dos
 * relays publiquen el mismo evento. Con una sola instancia no es necesario.
 */
@Component
public class OutboxRelay {

    private static final Logger log = LoggerFactory.getLogger(OutboxRelay.class);

    private final SpringDataOutboxRepository outboxRepository;
    private final RabbitTemplate rabbitTemplate;
    private final String exchange;

    public OutboxRelay(SpringDataOutboxRepository outboxRepository,
                       RabbitTemplate rabbitTemplate,
                       @Value("${farmacia.rabbitmq.exchange:farmacia.events}") String exchange) {
        this.outboxRepository = outboxRepository;
        this.rabbitTemplate = rabbitTemplate;
        this.exchange = exchange;
    }

    @Scheduled(fixedDelayString = "${farmacia.outbox.intervalo-ms:2000}")
    @Transactional
    public void despacharEventosPendientes() {
        List<OutboxEventEntity> pendientes = outboxRepository.findTop50ByPublicadoFalseOrderByCreatedAtAsc();
        if (pendientes.isEmpty()) {
            return;
        }

        for (OutboxEventEntity evento : pendientes) {
            try {
                rabbitTemplate.send(exchange, evento.getEventType(), construirMensaje(evento));
                evento.marcarPublicado();
                log.debug("Evento {} publicado con routing key {}", evento.getId(), evento.getEventType());
            } catch (Exception e) {
                // Se corta el lote para no romper el orden de la saga: los
                // eventos restantes se reintentan en el próximo ciclo.
                log.warn("No se pudo publicar el evento {} ({}): {}. Se reintentará.",
                        evento.getId(), evento.getEventType(), e.getMessage());
                break;
            }
        }

        outboxRepository.saveAll(pendientes);
    }

    private org.springframework.amqp.core.Message construirMensaje(OutboxEventEntity evento) {
        MessageProperties props = new MessageProperties();
        props.setContentType(MessageProperties.CONTENT_TYPE_JSON);
        props.setContentEncoding(StandardCharsets.UTF_8.name());
        props.setDeliveryMode(MessageDeliveryMode.PERSISTENT);
        // El id del evento viaja como messageId para que los consumidores
        // puedan deduplicar reentregas (ADR-003).
        props.setMessageId(evento.getId().toString());
        props.setHeader("aggregateType", evento.getAggregateType());
        props.setHeader("aggregateId", evento.getAggregateId());

        return new org.springframework.amqp.core.Message(
                evento.getPayload().getBytes(StandardCharsets.UTF_8),
                props
        );
    }
}
