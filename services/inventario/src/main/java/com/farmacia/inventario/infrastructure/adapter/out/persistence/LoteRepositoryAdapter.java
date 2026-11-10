package com.farmacia.inventario.infrastructure.adapter.out.persistence;

import com.farmacia.inventario.domain.model.Lote;
import com.farmacia.inventario.domain.port.out.LoteRepositoryPort;
import com.farmacia.inventario.infrastructure.adapter.out.persistence.entity.LoteEntity;
import com.farmacia.inventario.infrastructure.adapter.out.persistence.jpa.SpringDataLoteRepository;
import com.farmacia.inventario.infrastructure.adapter.out.persistence.mapper.InventarioPersistenceMapper;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Repository;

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

    public LoteRepositoryAdapter(SpringDataLoteRepository loteRepository,
                                 InventarioPersistenceMapper mapper) {
        this.loteRepository = loteRepository;
        this.mapper = mapper;
    }

    @Override
    public List<Lote> findByProductoId(UUID productoId) {
        return loteRepository.findByProductoId(productoId).stream()
                .map(mapper::toDomain)
                .toList();
    }

    @Override
    public List<Lote> findLotesExpiringWithin(int dias) {
        LocalDate hoy = LocalDate.now();
        return loteRepository.findVigentesQueVencenAntesDe(hoy, hoy.plusDays(dias)).stream()
                .map(mapper::toDomain)
                .toList();
    }

    @Override
    public Optional<Lote> findFirstAvailableLote(UUID productoId, int cantidad) {
        List<LoteEntity> candidatos = loteRepository.findDisponiblesFefoForUpdate(
                productoId,
                LocalDate.now(),
                cantidad,
                PageRequest.of(0, 1)
        );
        return candidatos.stream().findFirst().map(mapper::toDomain);
    }

    @Override
    public Lote save(Lote lote) {
        return mapper.toDomain(loteRepository.save(mapper.toEntity(lote)));
    }
}
