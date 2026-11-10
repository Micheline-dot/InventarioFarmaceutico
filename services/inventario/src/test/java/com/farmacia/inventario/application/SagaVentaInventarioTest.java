package com.farmacia.inventario.application;

import com.farmacia.inventario.application.service.InventarioApplicationService;
import com.farmacia.inventario.application.service.ParticipanteSagaVenta;
import com.farmacia.inventario.domain.model.EstadoReserva;
import com.farmacia.inventario.domain.model.LineaReserva;
import com.farmacia.inventario.domain.model.Lote;
import com.farmacia.inventario.domain.model.Producto;
import com.farmacia.inventario.domain.model.StockInsuficienteException;
import com.farmacia.inventario.support.PuertosEnMemoria;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Comportamiento de Inventario como participante de la saga de venta, probado
 * contra los puertos en memoria: sin base de datos ni broker.
 */
class SagaVentaInventarioTest {

    private static final LocalDate HOY = LocalDate.of(2026, 11, 10);

    private PuertosEnMemoria.Productos productos;
    private PuertosEnMemoria.Lotes lotes;
    private PuertosEnMemoria.Reservas reservas;
    private PuertosEnMemoria.Eventos eventos;
    private InventarioApplicationService servicio;
    private ParticipanteSagaVenta participante;

    private UUID paracetamol;
    private UUID ibuprofeno;
    private Lote paracetamolLoteProximo;
    private Lote paracetamolLoteLejano;

    @BeforeEach
    void setUp() {
        productos = new PuertosEnMemoria.Productos();
        lotes = new PuertosEnMemoria.Lotes(HOY);
        reservas = new PuertosEnMemoria.Reservas();
        eventos = new PuertosEnMemoria.Eventos();
        Clock clock = Clock.fixed(HOY.atStartOfDay(ZoneId.systemDefault()).toInstant(), ZoneId.systemDefault());
        servicio = new InventarioApplicationService(productos, lotes, reservas, eventos, clock);
        participante = new ParticipanteSagaVenta(servicio);

        paracetamol = UUID.randomUUID();
        ibuprofeno = UUID.randomUUID();
        // Paracetamol: 30 vigentes (10 + 20) y 50 vencidos que no cuentan.
        productos.save(producto(paracetamol, "780001", "Paracetamol 500mg", 80, 20));
        paracetamolLoteProximo = lotes.save(new Lote(UUID.randomUUID(), paracetamol, "PAR-01", HOY.plusDays(15), 10));
        paracetamolLoteLejano = lotes.save(new Lote(UUID.randomUUID(), paracetamol, "PAR-02", HOY.plusYears(1), 20));
        lotes.save(new Lote(UUID.randomUUID(), paracetamol, "PAR-VENCIDO", HOY.minusDays(3), 50));
        // Ibuprofeno: 5 unidades, mínimo 3.
        productos.save(producto(ibuprofeno, "780002", "Ibuprofeno 600mg", 5, 3));
        lotes.save(new Lote(UUID.randomUUID(), ibuprofeno, "IBU-01", HOY.plusMonths(6), 5));
    }

    private static Producto producto(UUID id, String codigo, String nombre, int stock, int minimo) {
        return new Producto(id, codigo, nombre, "PA", "500 mg", stock, minimo, false, List.of());
    }

    @Nested
    @DisplayName("Paso 1 — reserva")
    class Reserva {

        @Test
        @DisplayName("Reserva repartiendo FEFO entre lotes y publica un único stock.reservado")
        void reservaFefoMultiLote() {
            UUID venta = UUID.randomUUID();

            boolean ok = participante.procesarSolicitudReserva(venta, List.of(new LineaReserva(paracetamol, 12)));

            assertThat(ok).isTrue();
            assertThat(paracetamolLoteProximo.getStockDisponible()).isZero();
            assertThat(paracetamolLoteLejano.getStockDisponible()).isEqualTo(18);
            assertThat(productos.findById(paracetamol).orElseThrow().getStockTotal()).isEqualTo(68);
            assertThat(reservas.findByVentaId(venta)).hasSize(2)
                    .allMatch(r -> r.getEstado() == EstadoReserva.PENDIENTE);

            assertThat(eventos.con("stock.reservado")).hasSize(1);
            Map<String, Object> payload = eventos.con("stock.reservado").get(0).payload();
            assertThat(payload.get("ventaId")).isEqualTo(venta.toString());
            assertThat((List<?>) payload.get("items")).hasSize(2);
        }

        @Test
        @DisplayName("Es todo o nada: si una línea falla, ninguna otra queda descontada")
        void todoONada() {
            UUID venta = UUID.randomUUID();

            assertThatThrownBy(() -> servicio.reservarParaVenta(venta, List.of(
                    new LineaReserva(paracetamol, 5),
                    new LineaReserva(ibuprofeno, 6))))
                    .isInstanceOf(StockInsuficienteException.class);

            assertThat(paracetamolLoteProximo.getStockDisponible()).isEqualTo(10);
            assertThat(productos.findById(paracetamol).orElseThrow().getStockTotal()).isEqualTo(80);
            assertThat(reservas.filas).isEmpty();
            assertThat(eventos.publicados).isEmpty();
        }

        @Test
        @DisplayName("Los lotes vencidos no cuentan como stock disponible")
        void vencidosNoCuentan() {
            // stockTotal dice 80, pero solo 30 unidades son vendibles.
            boolean ok = participante.procesarSolicitudReserva(UUID.randomUUID(), List.of(new LineaReserva(paracetamol, 31)));
            assertThat(ok).isFalse();
        }

        @Test
        @DisplayName("Una reentrega del mismo comando no descuenta dos veces (idempotencia)")
        void idempotentePorVenta() {
            UUID venta = UUID.randomUUID();
            List<LineaReserva> lineas = List.of(new LineaReserva(ibuprofeno, 2));

            participante.procesarSolicitudReserva(venta, lineas);
            participante.procesarSolicitudReserva(venta, lineas);

            assertThat(productos.findById(ibuprofeno).orElseThrow().getStockTotal()).isEqualTo(3);
            assertThat(reservas.findByVentaId(venta)).hasSize(1);
            assertThat(eventos.con("stock.reservado")).hasSize(1);
        }

        @Test
        @DisplayName("Si el producto queda bajo el mínimo, lo informa dentro de stock.reservado")
        void informaBajoMinimo() {
            UUID venta = UUID.randomUUID();
            participante.procesarSolicitudReserva(venta, List.of(new LineaReserva(ibuprofeno, 3)));

            List<?> bajoMinimo = (List<?>) eventos.con("stock.reservado").get(0).payload().get("productosBajoMinimo");
            assertThat(bajoMinimo).hasSize(1);

            // El evento suelto lleva ventaId para que el orquestador no duplique la reposición.
            assertThat(eventos.con("stock.bajo_minimo")).hasSize(1);
            assertThat(eventos.con("stock.bajo_minimo").get(0).payload()).containsEntry("ventaId", venta.toString());
        }
    }

    @Nested
    @DisplayName("Rechazo por falta de stock")
    class Rechazo {

        @Test
        @DisplayName("Publica stock.reserva_fallida con el detalle del producto que faltó")
        void publicaReservaFallida() {
            UUID venta = UUID.randomUUID();

            boolean ok = participante.procesarSolicitudReserva(venta, List.of(new LineaReserva(ibuprofeno, 9)));

            assertThat(ok).isFalse();
            assertThat(eventos.con("stock.reservado")).isEmpty();
            assertThat(eventos.con("stock.reserva_fallida")).hasSize(1);
            assertThat(eventos.con("stock.reserva_fallida").get(0).payload())
                    .containsEntry("ventaId", venta.toString())
                    .containsEntry("productoId", ibuprofeno.toString())
                    .containsEntry("cantidadSolicitada", 9)
                    .containsEntry("cantidadDisponible", 5)
                    .containsEntry("motivo", "STOCK_INSUFICIENTE");
        }

        @Test
        @DisplayName("Un producto inexistente también rechaza la venta en lugar de romper el consumidor")
        void productoInexistente() {
            UUID venta = UUID.randomUUID();
            boolean ok = participante.procesarSolicitudReserva(venta, List.of(new LineaReserva(UUID.randomUUID(), 1)));
            assertThat(ok).isFalse();
            assertThat(eventos.con("stock.reserva_fallida")).hasSize(1);
        }
    }

    @Nested
    @DisplayName("Compensación y confirmación")
    class CierreDeSaga {

        @Test
        @DisplayName("La compensación devuelve el stock exacto a cada lote y al producto")
        void compensacionRestauraStock() {
            UUID venta = UUID.randomUUID();
            participante.procesarSolicitudReserva(venta, List.of(new LineaReserva(paracetamol, 12)));

            int liberadas = servicio.liberarReservaPorVenta(venta, "FALLO_PROVEEDOR");

            assertThat(liberadas).isEqualTo(2);
            assertThat(paracetamolLoteProximo.getStockDisponible()).isEqualTo(10);
            assertThat(paracetamolLoteLejano.getStockDisponible()).isEqualTo(20);
            assertThat(productos.findById(paracetamol).orElseThrow().getStockTotal()).isEqualTo(80);
            assertThat(reservas.findByVentaId(venta)).allMatch(r -> r.getEstado() == EstadoReserva.LIBERADA);
            assertThat(eventos.con("stock.liberado")).hasSize(1);
        }

        @Test
        @DisplayName("Una compensación reentregada no devuelve el stock dos veces")
        void compensacionIdempotente() {
            UUID venta = UUID.randomUUID();
            participante.procesarSolicitudReserva(venta, List.of(new LineaReserva(ibuprofeno, 2)));

            servicio.liberarReservaPorVenta(venta, "x");
            int segunda = servicio.liberarReservaPorVenta(venta, "x");

            assertThat(segunda).isZero();
            assertThat(productos.findById(ibuprofeno).orElseThrow().getStockTotal()).isEqualTo(5);
        }

        @Test
        @DisplayName("Confirmar la venta deja las reservas como definitivas")
        void confirmacion() {
            UUID venta = UUID.randomUUID();
            participante.procesarSolicitudReserva(venta, List.of(new LineaReserva(ibuprofeno, 2)));

            assertThat(servicio.confirmarReservasDeVenta(venta)).isEqualTo(1);
            assertThat(servicio.confirmarReservasDeVenta(venta)).isZero();
            assertThat(reservas.findByVentaId(venta)).allMatch(r -> r.getEstado() == EstadoReserva.CONFIRMADA);
        }

        @Test
        @DisplayName("liberarReserva(reservaId) libera esa reserva, no la interpreta como ventaId")
        void liberarReservaPorId() {
            UUID venta = UUID.randomUUID();
            participante.procesarSolicitudReserva(venta, List.of(new LineaReserva(ibuprofeno, 2)));
            UUID reservaId = reservas.findByVentaId(venta).get(0).getId();

            assertThat(servicio.liberarReserva(reservaId, "manual")).isTrue();
            assertThat(productos.findById(ibuprofeno).orElseThrow().getStockTotal()).isEqualTo(5);
        }
    }

    @Nested
    @DisplayName("Reposición automática fuera de la saga (CU-02)")
    class Reposicion {

        @Test
        @DisplayName("Un ajuste manual bajo el mínimo emite stock.bajo_minimo sin ventaId")
        void ajusteManual() {
            servicio.aplicarDelta(ibuprofeno, -3);

            assertThat(eventos.con("stock.bajo_minimo")).hasSize(1);
            assertThat(eventos.con("stock.bajo_minimo").get(0).payload()).doesNotContainKey("ventaId");
        }
    }
}
