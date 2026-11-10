package com.farmacia.inventario.infrastructure.adapter.out.persistence.jpa;

import com.farmacia.inventario.infrastructure.adapter.out.persistence.entity.OutboxEventEntity;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.UUID;

public interface SpringDataOutboxRepository extends JpaRepository<OutboxEventEntity, UUID> {

    /**
     * Lote de eventos pendientes, en orden de creación para preservar la
     * secuencia de la saga. El tope de 50 acota el trabajo de cada ciclo del relay.
     */
    List<OutboxEventEntity> findTop50ByPublicadoFalseOrderByCreatedAtAsc();
}
