package com.farmacia.inventario.infrastructure.adapter.out.persistence;

import com.farmacia.inventario.domain.model.Lote;
import com.farmacia.inventario.domain.model.Producto;
import com.farmacia.inventario.domain.port.out.ProductoRepositoryPort;
import com.farmacia.inventario.infrastructure.adapter.out.persistence.entity.LoteEntity;
import com.farmacia.inventario.infrastructure.adapter.out.persistence.entity.ProductoEntity;
import com.farmacia.inventario.infrastructure.adapter.out.persistence.jpa.SpringDataLoteRepository;
import com.farmacia.inventario.infrastructure.adapter.out.persistence.jpa.SpringDataProductoRepository;
import com.farmacia.inventario.infrastructure.adapter.out.persistence.mapper.InventarioPersistenceMapper;
import org.springframework.stereotype.Repository;

import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * Adaptador de salida que satisface {@link ProductoRepositoryPort} con
 * PostgreSQL vía Spring Data JPA.
 */
@Repository
public class ProductoRepositoryAdapter implements ProductoRepositoryPort {

    private final SpringDataProductoRepository productoRepository;
    private final SpringDataLoteRepository loteRepository;
    private final InventarioPersistenceMapper mapper;

    public ProductoRepositoryAdapter(SpringDataProductoRepository productoRepository,
                                     SpringDataLoteRepository loteRepository,
                                     InventarioPersistenceMapper mapper) {
        this.productoRepository = productoRepository;
        this.loteRepository = loteRepository;
        this.mapper = mapper;
    }

    @Override
    public List<Producto> findAll() {
        List<ProductoEntity> productos = productoRepository.findAll();
        if (productos.isEmpty()) {
            return List.of();
        }

        // Una sola consulta para todos los lotes del catálogo, agrupados en memoria:
        // hidratar producto por producto generaría N+1 consultas.
        List<UUID> ids = productos.stream().map(ProductoEntity::getId).toList();
        Map<UUID, List<Lote>> lotesPorProducto = loteRepository.findByProductoIdIn(ids).stream()
                .collect(Collectors.groupingBy(
                        LoteEntity::getProductoId,
                        Collectors.mapping(mapper::toDomain, Collectors.toList())
                ));

        return productos.stream()
                .map(p -> mapper.toDomain(p, lotesPorProducto.getOrDefault(p.getId(), List.of())))
                .toList();
    }

    @Override
    public Optional<Producto> findById(UUID id) {
        return productoRepository.findById(id).map(this::hidratarConLotes);
    }

    @Override
    public Optional<Producto> findByIdForUpdate(UUID id) {
        return productoRepository.findByIdForUpdate(id).map(this::hidratarConLotes);
    }

    @Override
    public Optional<Producto> findByCodigoBarras(String codigoBarras) {
        return productoRepository.findByCodigoBarras(codigoBarras).map(this::hidratarConLotes);
    }

    @Override
    public boolean existsByCodigoBarras(String codigoBarras) {
        return productoRepository.existsByCodigoBarras(codigoBarras);
    }

    @Override
    public Producto save(Producto producto) {
        ProductoEntity guardado = productoRepository.save(mapper.toEntity(producto));
        // Se devuelven los lotes que el agregado ya traía, en lugar de releerlos:
        // dentro de una reserva el lote en memoria está más actualizado que la fila.
        return mapper.toDomain(guardado, producto.getLotes());
    }

    @Override
    public void deleteById(UUID id) {
        productoRepository.deleteById(id);
    }

    private Producto hidratarConLotes(ProductoEntity entity) {
        List<Lote> lotes = loteRepository.findByProductoId(entity.getId()).stream()
                .map(mapper::toDomain)
                .collect(Collectors.toList());
        return mapper.toDomain(entity, Collections.unmodifiableList(lotes));
    }
}
