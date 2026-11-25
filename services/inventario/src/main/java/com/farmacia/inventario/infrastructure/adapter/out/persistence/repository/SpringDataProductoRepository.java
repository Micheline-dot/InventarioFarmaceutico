package com.farmacia.inventario.infrastructure.adapter.out.persistence.repository;

import com.farmacia.inventario.infrastructure.adapter.out.persistence.entity.ProductoJpaEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Optional;
import java.util.UUID;

@Repository
public interface SpringDataProductoRepository extends JpaRepository<ProductoJpaEntity, UUID> {
    Optional<ProductoJpaEntity> findByCodigoBarras(String codigoBarras);
    boolean existsByCodigoBarras(String codigoBarras);
}
