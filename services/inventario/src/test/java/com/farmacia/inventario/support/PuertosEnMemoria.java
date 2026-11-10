package com.farmacia.inventario.support;

import com.farmacia.inventario.domain.model.Lote;
import com.farmacia.inventario.domain.model.Producto;
import com.farmacia.inventario.domain.model.ReservaStock;
import com.farmacia.inventario.domain.port.out.EventPublisherPort;
import com.farmacia.inventario.domain.port.out.LoteRepositoryPort;
import com.farmacia.inventario.domain.port.out.ProductoRepositoryPort;
import com.farmacia.inventario.domain.port.out.ReservaRepositoryPort;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * Implementaciones en memoria de los puertos de salida.
 *
 * Son la razón práctica de la arquitectura hexagonal: el núcleo de Inventario
 * se prueba completo sin PostgreSQL ni RabbitMQ, sustituyendo los adaptadores.
 */
public final class PuertosEnMemoria {

    private PuertosEnMemoria() {}

    public static class Productos implements ProductoRepositoryPort {
        public final Map<UUID, Producto> filas = new LinkedHashMap<>();

        @Override public List<Producto> findAll() { return new ArrayList<>(filas.values()); }
        @Override public Optional<Producto> findById(UUID id) { return Optional.ofNullable(filas.get(id)); }
        @Override public Optional<Producto> findByIdForUpdate(UUID id) { return findById(id); }
        @Override public Optional<Producto> findByCodigoBarras(String c) {
            return filas.values().stream().filter(p -> p.getCodigoBarras().equals(c)).findFirst();
        }
        @Override public boolean existsByCodigoBarras(String c) { return findByCodigoBarras(c).isPresent(); }
        @Override public Producto save(Producto p) { filas.put(p.getId(), p); return p; }
        @Override public void deleteById(UUID id) { filas.remove(id); }
    }

    public static class Lotes implements LoteRepositoryPort {
        public final Map<UUID, Lote> filas = new LinkedHashMap<>();
        private final LocalDate hoy;

        public Lotes(LocalDate hoy) { this.hoy = hoy; }

        @Override public Optional<Lote> findById(UUID id) { return Optional.ofNullable(filas.get(id)); }
        @Override public List<Lote> findByProductoId(UUID productoId) {
            return filas.values().stream().filter(l -> l.getProductoId().equals(productoId)).toList();
        }
        @Override public List<Lote> findLotesExpiringWithin(int dias) {
            return filas.values().stream().filter(l -> l.venceEnDias(dias)).toList();
        }
        @Override public List<Lote> findDisponiblesFefoForUpdate(UUID productoId) {
            return findByProductoId(productoId).stream()
                    .filter(l -> !l.getFechaVencimiento().isBefore(hoy) && l.getStockDisponible() > 0)
                    .sorted(Comparator.comparing(Lote::getFechaVencimiento))
                    .toList();
        }
        @Override public Lote save(Lote l) { filas.put(l.getId(), l); return l; }
    }

    public static class Reservas implements ReservaRepositoryPort {
        public final Map<UUID, ReservaStock> filas = new LinkedHashMap<>();

        @Override public ReservaStock save(ReservaStock r) { filas.put(r.getId(), r); return r; }
        @Override public Optional<ReservaStock> findById(UUID id) { return Optional.ofNullable(filas.get(id)); }
        @Override public List<ReservaStock> findByVentaId(UUID ventaId) {
            return filas.values().stream().filter(r -> r.getVentaId().equals(ventaId)).toList();
        }
    }

    public record EventoPublicado(String routingKey, Map<String, Object> payload) {}

    public static class Eventos implements EventPublisherPort {
        public final List<EventoPublicado> publicados = new ArrayList<>();

        @Override public void publish(String routingKey, Map<String, Object> payload) {
            publicados.add(new EventoPublicado(routingKey, payload));
        }

        public List<EventoPublicado> con(String routingKey) {
            return publicados.stream().filter(e -> e.routingKey().equals(routingKey)).toList();
        }
    }
}
