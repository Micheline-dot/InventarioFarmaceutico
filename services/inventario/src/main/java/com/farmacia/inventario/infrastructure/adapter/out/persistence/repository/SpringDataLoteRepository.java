package com.farmacia.inventario.infrastructure.adapter.out.persistence.repository;

import com.farmacia.inventario.infrastructure.adapter.out.persistence.entity.LoteJpaEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

@Repository
public interface SpringDataLoteRepository extends JpaRepository<LoteJpaEntity, UUID> {
    List<LoteJpaEntity> findByProductoId(UUID productoId);

    @Query("SELECT l FROM LoteJpaEntity l WHERE l.productoId = :productoId AND l.fechaVencimiento > CURRENT_DATE AND l.stockDisponible >= :cantidad ORDER BY l.fechaVencimiento ASC")
    List<LoteJpaEntity> findAvailableLotesFEFO(@Param("productoId") UUID productoId, @Param("cantidad") int cantidad);

    List<LoteJpaEntity> findByFechaVencimientoBetween(LocalDate start, LocalDate end);
}