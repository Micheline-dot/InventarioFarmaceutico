package com.farmacia.inventario.infrastructure.adapter.out.persistence;

import com.farmacia.inventario.domain.model.ReservaStock;
import com.farmacia.inventario.domain.port.out.ReservaRepositoryPort;
import com.farmacia.inventario.infrastructure.adapter.out.persistence.jpa.SpringDataReservaRepository;
import com.farmacia.inventario.infrastructure.adapter.out.persistence.mapper.InventarioPersistenceMapper;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * Adaptador de salida que satisface {@link ReservaRepositoryPort} con PostgreSQL.
 */
@Repository
public class ReservaRepositoryAdapter implements ReservaRepositoryPort {

    private final SpringDataReservaRepository reservaRepository;
    private final InventarioPersistenceMapper mapper;

    public ReservaRepositoryAdapter(SpringDataReservaRepository reservaRepository,
                                    InventarioPersistenceMapper mapper) {
        this.reservaRepository = reservaRepository;
        this.mapper = mapper;
    }

    @Override
    public ReservaStock save(ReservaStock reserva) {
        return mapper.toDomain(reservaRepository.save(mapper.toEntity(reserva)));
    }

    @Override
    public Optional<ReservaStock> findById(UUID id) {
        return reservaRepository.findById(id).map(mapper::toDomain);
    }

    @Override
    public List<ReservaStock> findByVentaId(UUID ventaId) {
        return reservaRepository.findByVentaId(ventaId).stream()
                .map(mapper::toDomain)
                .toList();
    }
}
