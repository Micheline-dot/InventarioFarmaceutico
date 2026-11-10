package com.farmacia.inventario.infrastructure.adapter.out.persistence.jpa;

import com.farmacia.inventario.infrastructure.adapter.out.persistence.entity.LoteEntity;
import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.UUID;

public interface SpringDataLoteRepository extends JpaRepository<LoteEntity, UUID> {

    List<LoteEntity> findByProductoId(UUID productoId);

    /** Carga en una sola consulta los lotes de varios productos, para evitar N+1 al hidratar el catálogo. */
    List<LoteEntity> findByProductoIdIn(Collection<UUID> productoIds);

    /**
     * Lotes vigentes que caducan antes de {@code limite}.
     * Replica en SQL la regla de {@code Lote#venceEnDias}: no vencido
     * ({@code fechaVencimiento >= hoy}) y con caducidad anterior al límite.
     */
    @Query("""
            SELECT l FROM LoteEntity l
            WHERE l.fechaVencimiento >= :hoy
              AND l.fechaVencimiento < :limite
            ORDER BY l.fechaVencimiento ASC
            """)
    List<LoteEntity> findVigentesQueVencenAntesDe(@Param("hoy") LocalDate hoy,
                                                  @Param("limite") LocalDate limite);

    /**
     * Candidatos a despacho bajo política FEFO, con bloqueo pesimista.
     *
     * Se ordena por fecha de vencimiento ascendente para consumir primero el
     * lote que caduca antes: en farmacia es obligatorio, porque lo contrario
     * genera merma por caducidad en el almacén.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("""
            SELECT l FROM LoteEntity l
            WHERE l.productoId = :productoId
              AND l.fechaVencimiento >= :hoy
              AND l.stockDisponible >= :cantidad
            ORDER BY l.fechaVencimiento ASC
            """)
    List<LoteEntity> findDisponiblesFefoForUpdate(@Param("productoId") UUID productoId,
                                                  @Param("hoy") LocalDate hoy,
                                                  @Param("cantidad") int cantidad,
                                                  Pageable pageable);
}
