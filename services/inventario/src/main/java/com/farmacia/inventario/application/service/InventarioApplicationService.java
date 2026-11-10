package com.farmacia.inventario.application.service;

import com.farmacia.inventario.domain.model.EstadoReserva;
import com.farmacia.inventario.domain.model.LineaReserva;
import com.farmacia.inventario.domain.model.Lote;
import com.farmacia.inventario.domain.model.Producto;
import com.farmacia.inventario.domain.model.ReservaStock;
import com.farmacia.inventario.domain.model.StockInsuficienteException;
import com.farmacia.inventario.domain.port.in.ActualizarStockDeltaUseCase;
import com.farmacia.inventario.domain.port.in.AdministrarProductoUseCase;
import com.farmacia.inventario.domain.port.in.ConfirmarReservaUseCase;
import com.farmacia.inventario.domain.port.in.ConsultarReservasUseCase;
import com.farmacia.inventario.domain.port.in.ConsultarStockUseCase;
import com.farmacia.inventario.domain.port.in.LiberarReservaUseCase;
import com.farmacia.inventario.domain.port.in.ReservarStockUseCase;
import com.farmacia.inventario.domain.port.in.RegistrarRecepcionUseCase;
import com.farmacia.inventario.domain.model.LoteRecibido;
import com.farmacia.inventario.domain.port.out.EventPublisherPort;
import com.farmacia.inventario.domain.port.out.LoteRepositoryPort;
import com.farmacia.inventario.domain.port.out.ProductoRepositoryPort;
import com.farmacia.inventario.domain.port.out.ReservaRepositoryPort;
import com.farmacia.inventario.domain.service.AsignadorFefo;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;
import java.util.UUID;

@Service
@Transactional
public class InventarioApplicationService implements 
        ConsultarStockUseCase,
        ReservarStockUseCase,
        LiberarReservaUseCase,
        ConfirmarReservaUseCase,
        ConsultarReservasUseCase,
        ActualizarStockDeltaUseCase,
        AdministrarProductoUseCase,
        RegistrarRecepcionUseCase {

    private final ProductoRepositoryPort productoRepo;
    private final LoteRepositoryPort loteRepo;
    private final ReservaRepositoryPort reservaRepo;
    private final EventPublisherPort eventPublisher;
    private final Clock clock;

    public InventarioApplicationService(
            ProductoRepositoryPort productoRepo,
            LoteRepositoryPort loteRepo,
            ReservaRepositoryPort reservaRepo,
            EventPublisherPort eventPublisher,
            Clock clock) {
        this.productoRepo = productoRepo;
        this.loteRepo = loteRepo;
        this.reservaRepo = reservaRepo;
        this.eventPublisher = eventPublisher;
        this.clock = clock;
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

    // --- Saga de venta: paso 1 (reserva), cierre (confirmación) y compensación ---

    @Override
    public ResultadoReserva reservarParaVenta(UUID ventaId, List<LineaReserva> lineas) {
        if (lineas == null || lineas.isEmpty()) {
            throw new IllegalArgumentException("La venta " + ventaId + " no tiene líneas que reservar");
        }

        // Idempotencia (ADR-003): una reentrega del mismo comando no descuenta dos veces.
        List<ReservaStock> existentes = reservaRepo.findByVentaId(ventaId);
        if (!existentes.isEmpty()) {
            return new ResultadoReserva(ventaId, existentes, true);
        }

        LocalDate hoy = LocalDate.now(clock);

        // Se agrupan las líneas por producto y se procesan en orden de id: dos
        // ventas concurrentes que comparten productos toman los bloqueos en el
        // mismo orden y no pueden interbloquearse.
        Map<UUID, Integer> cantidadPorProducto = new TreeMap<>();
        for (LineaReserva linea : lineas) {
            cantidadPorProducto.merge(linea.productoId(), linea.cantidad(), Integer::sum);
        }

        // Fase 1 — validar y asignar. Se bloquean producto y lotes y se calcula
        // el reparto FEFO de TODAS las líneas sin modificar nada. Si una sola
        // línea no puede atenderse, la excepción sale de aquí y ningún lote fue
        // tocado: la reserva es todo o nada incluso antes del rollback.
        Map<Producto, List<AsignadorFefo.Asignacion>> plan = new LinkedHashMap<>();
        for (Map.Entry<UUID, Integer> entrada : cantidadPorProducto.entrySet()) {
            UUID productoId = entrada.getKey();
            int cantidad = entrada.getValue();

            // Bloqueo pesimista: serializa ventas concurrentes del mismo producto.
            Producto producto = productoRepo.findByIdForUpdate(productoId)
                    .orElseThrow(() -> new StockInsuficienteException(productoId, cantidad, 0));
            List<Lote> lotes = loteRepo.findDisponiblesFefoForUpdate(productoId);
            plan.put(producto, AsignadorFefo.asignar(productoId, lotes, cantidad, hoy));
        }

        // Fase 2 — aplicar.
        List<ReservaStock> reservas = new ArrayList<>();
        List<Map<String, Object>> itemsEvento = new ArrayList<>();
        List<Producto> productosAfectados = new ArrayList<>();
        for (Map.Entry<Producto, List<AsignadorFefo.Asignacion>> paso : plan.entrySet()) {
            Producto producto = paso.getKey();
            int total = 0;
            for (AsignadorFefo.Asignacion asignacion : paso.getValue()) {
                Lote lote = asignacion.lote();
                lote.descontar(asignacion.cantidad());
                loteRepo.save(lote);
                total += asignacion.cantidad();

                reservas.add(reservaRepo.save(new ReservaStock(
                        UUID.randomUUID(), ventaId, producto.getId(), lote.getId(),
                        asignacion.cantidad(), EstadoReserva.PENDIENTE, LocalDateTime.now(clock))));

                Map<String, Object> item = new HashMap<>();
                item.put("productoId", producto.getId().toString());
                item.put("loteId", lote.getId().toString());
                item.put("cantidad", asignacion.cantidad());
                itemsEvento.add(item);
            }
            producto.aplicarDelta(-total);
            productosAfectados.add(productoRepo.save(producto));
        }

        List<Map<String, Object>> bajoMinimo = new ArrayList<>();
        for (Producto producto : productosAfectados) {
            if (producto.estaBajoStockMinimo()) {
                Map<String, Object> alerta = eventoBajoMinimo(producto);
                bajoMinimo.add(alerta);

                // Se mantiene el evento suelto para los suscriptores de alertas
                // (n8n). Lleva ventaId para que el orquestador sepa que la
                // reposición ya se decide dentro de la saga y no la duplique.
                Map<String, Object> evento = new HashMap<>(alerta);
                evento.put("ventaId", ventaId.toString());
                eventPublisher.publish("stock.bajo_minimo", evento);
            }
        }

        Map<String, Object> reservado = new HashMap<>();
        reservado.put("ventaId", ventaId.toString());
        reservado.put("items", itemsEvento);
        reservado.put("productosBajoMinimo", bajoMinimo);
        eventPublisher.publish("stock.reservado", reservado);

        return new ResultadoReserva(ventaId, reservas, false);
    }

    @Override
    public void registrarReservaFallida(UUID ventaId, UUID productoId, int cantidadSolicitada,
                                        int cantidadDisponible, String motivo) {
        Map<String, Object> evento = new HashMap<>();
        evento.put("ventaId", ventaId.toString());
        evento.put("productoId", productoId != null ? productoId.toString() : null);
        evento.put("cantidadSolicitada", cantidadSolicitada);
        evento.put("cantidadDisponible", cantidadDisponible);
        evento.put("motivo", motivo);
        eventPublisher.publish("stock.reserva_fallida", evento);
    }

    @Override
    public int liberarReservaPorVenta(UUID ventaId, String motivo) {
        int liberadas = 0;
        for (ReservaStock reserva : reservaRepo.findByVentaId(ventaId)) {
            if (liberar(reserva)) {
                liberadas++;
            }
        }

        // Se publica aunque no haya habido cambios: una compensación reentregada
        // también debe poder cerrar la saga en el orquestador.
        Map<String, Object> evento = new HashMap<>();
        evento.put("ventaId", ventaId.toString());
        evento.put("reservasLiberadas", liberadas);
        evento.put("motivo", motivo);
        eventPublisher.publish("stock.liberado", evento);
        return liberadas;
    }

    @Override
    public boolean liberarReserva(UUID reservaId, String motivo) {
        ReservaStock reserva = reservaRepo.findById(reservaId)
                .orElseThrow(() -> new IllegalArgumentException("Reserva no encontrada: " + reservaId));
        return liberar(reserva);
    }

    /** Devuelve al lote y al producto las unidades de una reserva pendiente. */
    private boolean liberar(ReservaStock reserva) {
        Producto producto = productoRepo.findByIdForUpdate(reserva.getProductoId())
                .orElseThrow(() -> new IllegalStateException(
                        "La reserva " + reserva.getId() + " apunta a un producto inexistente"));

        if (!reserva.liberar()) {
            return false; // ya estaba liberada: reentrega de la compensación
        }
        reservaRepo.save(reserva);

        Lote lote = loteRepo.findById(reserva.getLoteId())
                .orElseThrow(() -> new IllegalStateException(
                        "La reserva " + reserva.getId() + " apunta a un lote inexistente"));
        lote.reponer(reserva.getCantidad());
        loteRepo.save(lote);

        producto.aplicarDelta(reserva.getCantidad());
        productoRepo.save(producto);
        return true;
    }

    @Override
    public int confirmarReservasDeVenta(UUID ventaId) {
        int confirmadas = 0;
        for (ReservaStock reserva : reservaRepo.findByVentaId(ventaId)) {
            if (reserva.confirmar()) {
                reservaRepo.save(reserva);
                confirmadas++;
            }
        }
        return confirmadas;
    }

    @Override
    @Transactional(readOnly = true)
    public List<ReservaStock> reservasDeVenta(UUID ventaId) {
        return reservaRepo.findByVentaId(ventaId);
    }

    private Map<String, Object> eventoBajoMinimo(Producto producto) {
        Map<String, Object> evento = new HashMap<>();
        evento.put("productoId", producto.getId().toString());
        evento.put("codigoBarras", producto.getCodigoBarras());
        evento.put("nombreComercial", producto.getNombreComercial());
        evento.put("stockActual", producto.getStockTotal());
        evento.put("stockMinimo", producto.getStockMinimo());
        evento.put("cantidadSugeridaReposicion", producto.calcularCantidadSugeridaReposicion());
        return evento;
    }

    @Override
    public Producto aplicarDelta(UUID productoId, int delta) {
        Producto producto = productoRepo.findByIdForUpdate(productoId)
                .orElseThrow(() -> new IllegalArgumentException("Producto no encontrado: " + productoId));
        producto.aplicarDelta(delta);
        Producto guardado = productoRepo.save(producto);

        // Un ajuste manual que deja el producto bajo el mínimo dispara la
        // reposición automática (CU-02). Sin ventaId: no pertenece a ninguna
        // saga de venta, así que el orquestador genera la orden por su cuenta.
        if (delta < 0 && guardado.estaBajoStockMinimo()) {
            eventPublisher.publish("stock.bajo_minimo", eventoBajoMinimo(guardado));
        }
        return guardado;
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
        if (fechaVencimiento.isBefore(LocalDate.now(clock))) {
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

    /**
     * Recepción de mercadería (evento {@code orden.recibida} de Compras). Todo
     * en una transacción: o entran todos los lotes de la orden o ninguno.
     */
    @Override
    public int registrarRecepcion(String ordenId, List<LoteRecibido> lotesRecibidos) {
        int creados = 0;
        for (LoteRecibido recibido : lotesRecibidos) {
            boolean yaRegistrado = loteRepo.findByProductoId(recibido.productoId()).stream()
                    .anyMatch(l -> l.getNumeroLote().equalsIgnoreCase(recibido.numeroLote()));
            if (yaRegistrado) {
                continue; // reentrega del evento: el lote ya sumó su stock
            }
            registrarLote(recibido.productoId(), recibido.numeroLote(), recibido.fechaVencimiento(), recibido.cantidad());
            creados++;
        }
        return creados;
    }
}
