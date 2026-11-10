package com.farmacia.inventario.infrastructure.adapter.out.persistence.jpa;

import com.farmacia.inventario.infrastructure.adapter.out.persistence.entity.ReservaEntity;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.UUID;

public interface SpringDataReservaRepository extends JpaRepository<ReservaEntity, UUID> {

    List<ReservaEntity> findByVentaId(UUID ventaId);
}
