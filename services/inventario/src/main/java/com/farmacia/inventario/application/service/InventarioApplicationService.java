package com.farmacia.inventario.application.service;

import com.farmacia.inventario.domain.model.EstadoReserva;
import com.farmacia.inventario.domain.model.Lote;
import com.farmacia.inventario.domain.model.Producto;
import com.farmacia.inventario.domain.model.ReservaStock;
import com.farmacia.inventario.domain.port.in.ActualizarStockDeltaUseCase;
import com.farmacia.inventario.domain.port.in.ConsultarStockUseCase;
import com.farmacia.inventario.domain.port.in.LiberarReservaUseCase;
import com.farmacia.inventario.domain.port.in.ReservarStockUseCase;
import com.farmacia.inventario.domain.port.out.EventPublisherPort;
import com.farmacia.inventario.domain.port.out.LoteRepositoryPort;
import com.farmacia.inventario.domain.port.out.ProductoRepositoryPort;
import com.farmacia.inventario.domain.port.out.ReservaRepositoryPort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

@Service
@Transactional
public class InventarioApplicationService implements 
        ConsultarStockUseCase, 
        ReservarStockUseCase, 
        LiberarReservaUseCase, 
        ActualizarStockDeltaUseCase {

    private final ProductoRepositoryPort productoRepo;
    private final LoteRepositoryPort loteRepo;
    private final ReservaRepositoryPort reservaRepo;
    private final EventPublisherPort eventPublisher;

    public InventarioApplicationService(
            ProductoRepositoryPort productoRepo,
            LoteRepositoryPort loteRepo,
            ReservaRepositoryPort reservaRepo,
            EventPublisherPort eventPublisher) {
        this.productoRepo = productoRepo;
        this.loteRepo = loteRepo;
        this.reservaRepo = reservaRepo;
        this.eventPublisher = eventPublisher;
    }

    @Override
    @Transactional(readOnly = true)
    public List<Producto> listarTodos() {
        return productoRepo.findAll();
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<Producto> obtenerPorId(UUID id) {
        return productoRepo.findById(id);
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<Producto> obtenerPorCodigoBarras(String codigoBarras) {
        return productoRepo.findByCodigoBarras(codigoBarras);
    }

    @Override
    @Transactional(readOnly = true)
    public List<Lote> listarLotesPorVencer(int dias) {
        return loteRepo.findLotesExpiringWithin(dias);
    }

    @Override
    public ReservaStock reservar(UUID productoId, UUID ventaId, int cantidad) {
        Producto producto = productoRepo.findById(productoId)
                .orElseThrow(() -> new IllegalArgumentException("Producto no encontrado: " + productoId));

        if (!producto.tieneStockSuficiente(cantidad)) {
            // Publicar evento de reserva fallida para la saga
            Map<String, Object> fallidaEvent = new HashMap<>();
            fallidaEvent.put("ventaId", ventaId.toString());
            fallidaEvent.put("productoId", productoId.toString());
            fallidaEvent.put("motivo", "STOCK_INSUFICIENTE");
            eventPublisher.publish("stock.reserva_fallida", fallidaEvent);
            throw new IllegalStateException("Stock insuficiente para el producto " + producto.getNombreComercial());
        }

        Lote lote = loteRepo.findFirstAvailableLote(productoId, cantidad)
                .orElseThrow(() -> new IllegalStateException("No existe un lote no vencido con stock suficiente"));

        // Descontar en lote y aplicar reserva
        lote.descontar(cantidad);
        loteRepo.save(lote);

        producto.aplicarDelta(-cantidad);
        productoRepo.save(producto);

        ReservaStock reserva = new ReservaStock(
                UUID.randomUUID(),
                ventaId,
                productoId,
                lote.getId(),
                cantidad,
                EstadoReserva.PENDIENTE,
                java.time.LocalDateTime.now()
        );
        ReservaStock saved = reservaRepo.save(reserva);

        // Notificar al broker
        Map<String, Object> reservadoEvent = new HashMap<>();
        reservadoEvent.put("ventaId", ventaId.toString());
        reservadoEvent.put("productoId", productoId.toString());
        reservadoEvent.put("loteId", lote.getId().toString());
        reservadoEvent.put("cantidad", cantidad);
        eventPublisher.publish("stock.reservado", reservadoEvent);

        // Verificar si cayó por debajo del stock mínimo para disparar reposición automática
        if (producto.estaBajoStockMinimo()) {
            Map<String, Object> bajoMinimoEvent = new HashMap<>();
            bajoMinimoEvent.put("productoId", producto.getId().toString());
            bajoMinimoEvent.put("codigoBarras", producto.getCodigoBarras());
            bajoMinimoEvent.put("nombreComercial", producto.getNombreComercial());
            bajoMinimoEvent.put("stockActual", producto.getStockTotal());
            bajoMinimoEvent.put("stockMinimo", producto.getStockMinimo());
            bajoMinimoEvent.put("cantidadSugeridaReposicion", producto.calcularCantidadSugeridaReposicion());
            eventPublisher.publish("stock.bajo_minimo", bajoMinimoEvent);
        }

        return saved;
    }

    @Override
    public void liberarReservaPorVenta(UUID ventaId, String motivo) {
        List<ReservaStock> reservas = reservaRepo.findByVentaId(ventaId);
        for (ReservaStock r : reservas) {
            if (r.getEstado() == EstadoReserva.PENDIENTE) {
                r.liberarPorCompensacion();
                reservaRepo.save(r);

                // Devolver stock al lote y al producto
                loteRepo.findByProductoId(r.getProductoId()).stream()
                        .filter(l -> l.getId().equals(r.getLoteId()))
                        .findFirst()
                        .ifPresent(lote -> {
                            lote.reponer(r.getCantidad());
                            loteRepo.save(lote);
                        });

                productoRepo.findById(r.getProductoId()).ifPresent(producto -> {
                    producto.aplicarDelta(r.getCantidad());
                    productoRepo.save(producto);
                });
            }
        }
    }

    @Override
    public Producto aplicarDelta(UUID productoId, int delta) {
        Producto producto = productoRepo.findById(productoId)
                .orElseThrow(() -> new IllegalArgumentException("Producto no encontrado: " + productoId));
        producto.aplicarDelta(delta);
        return productoRepo.save(producto);
    }
}
