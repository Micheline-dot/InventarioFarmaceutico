package com.farmacia.inventario.domain.port.out;

import com.farmacia.inventario.domain.model.Producto;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * Puerto de salida para la persistencia del agregado Producto.
 * Define el contrato que el dominio necesita, sin conocer la tecnología
 * que lo satisface (PostgreSQL / JPA viven del otro lado del hexágono).
 */
public interface ProductoRepositoryPort {

    List<Producto> findAll();

    Optional<Producto> findById(UUID id);

    /**
     * Recupera el producto tomando un bloqueo pesimista de escritura sobre la fila.
     * Es el camino obligatorio en operaciones de reserva: evita que dos ventas
     * concurrentes lean el mismo stockTotal y lo sobrescriban (lost update).
     */
    Optional<Producto> findByIdForUpdate(UUID id);

    Optional<Producto> findByCodigoBarras(String codigoBarras);

    boolean existsByCodigoBarras(String codigoBarras);

    Producto save(Producto producto);

    void deleteById(UUID id);
}
