package com.farmacia.inventario.infrastructure.adapter.out.persistence.repository;

import com.farmacia.inventario.infrastructure.adapter.out.persistence.entity.ReservaJpaEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;
import java.util.List;
import java.util.UUID;

@Repository
public interface SpringDataReservaRepository extends JpaRepository<ReservaJpaEntity, UUID> {
    List<ReservaJpaEntity> findByVentaId(UUID ventaId);
}
