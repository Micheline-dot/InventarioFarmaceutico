package com.farmacia.inventario.infrastructure.adapter.out.persistence.jpa;

import com.farmacia.inventario.infrastructure.adapter.out.persistence.entity.ProductoEntity;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Optional;
import java.util.UUID;

public interface SpringDataProductoRepository extends JpaRepository<ProductoEntity, UUID> {

    Optional<ProductoEntity> findByCodigoBarras(String codigoBarras);

    boolean existsByCodigoBarras(String codigoBarras);

    /**
     * {@code SELECT ... FOR UPDATE} sobre la fila del producto.
     *
     * Es la pieza que hace cierta la justificación de PostgreSQL en el README:
     * sin este bloqueo, dos reservas simultáneas del mismo producto leen el
     * mismo stockTotal y la segunda sobrescribe el descuento de la primera.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT p FROM ProductoEntity p WHERE p.id = :id")
    Optional<ProductoEntity> findByIdForUpdate(@Param("id") UUID id);
}
