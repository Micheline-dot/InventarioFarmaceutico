package com.farmacia.inventario.application.service;

import com.farmacia.inventario.domain.model.EstadoReserva;
import com.farmacia.inventario.domain.model.Lote;
import com.farmacia.inventario.domain.model.Producto;
import com.farmacia.inventario.domain.model.ReservaStock;
import com.farmacia.inventario.domain.port.in.ActualizarStockDeltaUseCase;
import com.farmacia.inventario.domain.port.in.AdministrarProductoUseCase;
import com.farmacia.inventario.domain.port.in.ConsultarStockUseCase;
import com.farmacia.inventario.domain.port.in.LiberarReservaUseCase;
import com.farmacia.inventario.domain.port.in.ReservarStockUseCase;
import com.farmacia.inventario.domain.port.out.EventPublisherPort;
import com.farmacia.inventario.domain.port.out.LoteRepositoryPort;
import com.farmacia.inventario.domain.port.out.ProductoRepositoryPort;
import com.farmacia.inventario.domain.port.out.ReservaRepositoryPort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.ArrayList;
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
        ActualizarStockDeltaUseCase,
        AdministrarProductoUseCase {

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
        // Bloqueo pesimista: dos ventas concurrentes del mismo producto deben
        // serializarse aquí, o la segunda sobrescribiría el descuento de la primera.
        Producto producto = productoRepo.findByIdForUpdate(productoId)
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

    // --- AdministrarProductoUseCase (Módulo ADM de Producto) ---

    @Override
    public Producto crearProducto(String codigoBarras, String nombreComercial, String principioActivo,
                                  String concentracion, int stockMinimo, boolean requiereReceta) {
        if (productoRepo.existsByCodigoBarras(codigoBarras)) {
            throw new IllegalArgumentException("Ya existe un producto con el código de barras: " + codigoBarras);
        }

        Producto nuevo = new Producto(
                UUID.randomUUID(),
                codigoBarras,
                nombreComercial,
                principioActivo,
                concentracion,
                0, // stock inicial 0 hasta asignar lotes
                stockMinimo,
                requiereReceta,
                new ArrayList<>()
        );
        Producto guardado = productoRepo.save(nuevo);

        Map<String, Object> event = new HashMap<>();
        event.put("productoId", guardado.getId().toString());
        event.put("codigoBarras", guardado.getCodigoBarras());
        event.put("nombreComercial", guardado.getNombreComercial());
        event.put("principioActivo", guardado.getPrincipioActivo());
        event.put("concentracion", guardado.getConcentracion());
        event.put("stockMinimo", guardado.getStockMinimo());
        event.put("requiereReceta", guardado.isRequiereReceta());
        eventPublisher.publish("producto.creado", event);

        return guardado;
    }

    @Override
    public Producto actualizarProducto(UUID id, String nombreComercial, String principioActivo,
                                       String concentracion, int stockMinimo, boolean requiereReceta) {
        Producto producto = productoRepo.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Producto no encontrado con ID: " + id));

        producto.actualizarDatosComerciales(nombreComercial, principioActivo, concentracion, stockMinimo, requiereReceta);
        Producto actualizado = productoRepo.save(producto);

        Map<String, Object> event = new HashMap<>();
        event.put("productoId", actualizado.getId().toString());
        event.put("nombreComercial", actualizado.getNombreComercial());
        event.put("stockMinimo", actualizado.getStockMinimo());
        event.put("requiereReceta", actualizado.isRequiereReceta());
        eventPublisher.publish("producto.actualizado", event);

        return actualizado;
    }

    @Override
    public boolean eliminarProducto(UUID id) {
        Producto producto = productoRepo.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Producto no encontrado con ID: " + id));

        if (producto.getStockTotal() > 0) {
            throw new IllegalStateException("No se puede eliminar un producto con stock físico activo (" + producto.getStockTotal() + " unidades)");
        }

        productoRepo.deleteById(id);

        Map<String, Object> event = new HashMap<>();
        event.put("productoId", id.toString());
        eventPublisher.publish("producto.eliminado", event);

        return true;
    }

    @Override
    public Lote registrarLote(UUID productoId, String numeroLote, LocalDate fechaVencimiento, int stockInicial) {
        Producto producto = productoRepo.findById(productoId)
                .orElseThrow(() -> new IllegalArgumentException("Producto no encontrado con ID: " + productoId));

        if (stockInicial <= 0) {
            throw new IllegalArgumentException("El stock inicial del lote debe ser mayor a 0");
        }
        if (fechaVencimiento.isBefore(LocalDate.now())) {
            throw new IllegalArgumentException("No se puede ingresar un lote con fecha de caducidad pasada");
        }

        Lote lote = new Lote(
                UUID.randomUUID(),
                productoId,
                numeroLote,
                fechaVencimiento,
                stockInicial
        );
        Lote loteGuardado = loteRepo.save(lote);

        // Actualizar stock total del producto
        producto.aplicarDelta(stockInicial);
        productoRepo.save(producto);

        Map<String, Object> event = new HashMap<>();
        event.put("loteId", loteGuardado.getId().toString());
        event.put("productoId", productoId.toString());
        event.put("numeroLote", numeroLote);
        event.put("fechaVencimiento", fechaVencimiento.toString());
        event.put("stockInicial", stockInicial);
        eventPublisher.publish("lote.creado", event);

        return loteGuardado;
    }
}
