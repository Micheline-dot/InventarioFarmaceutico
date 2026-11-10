package com.farmacia.inventario.infrastructure.adapter.out.persistence.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * Modelo de persistencia de la tabla {@code outbox_events} (ADR-002).
 *
 * Cada fila es un evento de dominio pendiente de publicar. Se inserta en la
 * MISMA transacción que el cambio de negocio que lo originó: si la transacción
 * revierte, el evento desaparece con ella. Eso elimina el dual write de
 * escribir en PostgreSQL y en RabbitMQ por separado.
 */
@Entity
@Table(name = "outbox_events")
public class OutboxEventEntity {

    @Id
    @Column(name = "id", nullable = false)
    private UUID id;

    @Column(name = "aggregate_type", nullable = false, length = 50)
    private String aggregateType;

    @Column(name = "aggregate_id", nullable = false, length = 100)
    private String aggregateId;

    /** Coincide con la routing key topic con la que se publicará en el exchange. */
    @Column(name = "event_type", nullable = false, length = 100)
    private String eventType;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "payload", nullable = false)
    private String payload;

    @Column(name = "publicado")
    private boolean publicado;

    @Column(name = "created_at")
    private OffsetDateTime createdAt;

    protected OutboxEventEntity() {
        // Requerido por JPA
    }

    public OutboxEventEntity(UUID id, String aggregateType, String aggregateId,
                             String eventType, String payload, OffsetDateTime createdAt) {
        this.id = id;
        this.aggregateType = aggregateType;
        this.aggregateId = aggregateId;
        this.eventType = eventType;
        this.payload = payload;
        this.publicado = false;
        this.createdAt = createdAt;
    }

    public UUID getId() { return id; }
    public String getAggregateType() { return aggregateType; }
    public String getAggregateId() { return aggregateId; }
    public String getEventType() { return eventType; }
    public String getPayload() { return payload; }
    public boolean isPublicado() { return publicado; }
    public OffsetDateTime getCreatedAt() { return createdAt; }

    public void marcarPublicado() { this.publicado = true; }
}
