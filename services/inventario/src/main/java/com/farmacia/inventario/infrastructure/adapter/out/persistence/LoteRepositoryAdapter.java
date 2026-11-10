package com.farmacia.inventario.infrastructure.adapter.out.persistence;

import com.farmacia.inventario.domain.model.Lote;
import com.farmacia.inventario.domain.port.out.LoteRepositoryPort;
import com.farmacia.inventario.infrastructure.adapter.out.persistence.jpa.SpringDataLoteRepository;
import com.farmacia.inventario.infrastructure.adapter.out.persistence.mapper.InventarioPersistenceMapper;
import org.springframework.stereotype.Repository;

import java.time.Clock;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * Adaptador de salida que satisface {@link LoteRepositoryPort} con PostgreSQL.
 */
@Repository
public class LoteRepositoryAdapter implements LoteRepositoryPort {

    private final SpringDataLoteRepository loteRepository;
    private final InventarioPersistenceMapper mapper;
    private final Clock clock;

    public LoteRepositoryAdapter(SpringDataLoteRepository loteRepository,
                                 InventarioPersistenceMapper mapper,
                                 Clock clock) {
        this.loteRepository = loteRepository;
        this.mapper = mapper;
        this.clock = clock;
    }

    @Override
    public List<Lote> findByProductoId(UUID productoId) {
        return loteRepository.findByProductoId(productoId).stream()
                .map(mapper::toDomain)
                .toList();
    }

    @Override
    public List<Lote> findLotesExpiringWithin(int dias) {
        LocalDate hoy = LocalDate.now(clock);
        return loteRepository.findVigentesQueVencenAntesDe(hoy, hoy.plusDays(dias)).stream()
                .map(mapper::toDomain)
                .toList();
    }

    @Override
    public List<Lote> findDisponiblesFefoForUpdate(UUID productoId) {
        return loteRepository.findDisponiblesFefoForUpdate(productoId, LocalDate.now(clock)).stream()
                .map(mapper::toDomain)
                .toList();
    }

    @Override
    public Optional<Lote> findById(UUID id) {
        return loteRepository.findById(id).map(mapper::toDomain);
    }

    @Override
    public Lote save(Lote lote) {
        return mapper.toDomain(loteRepository.save(mapper.toEntity(lote)));
    }
}
