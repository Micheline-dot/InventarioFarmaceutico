package com.farmacia.inventario.application;

import com.farmacia.inventario.application.service.InventarioApplicationService;
import com.farmacia.inventario.domain.model.LoteRecibido;
import com.farmacia.inventario.domain.model.Producto;
import com.farmacia.inventario.support.PuertosEnMemoria;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Recepción de mercadería (evento orden.recibida de Compras). */
class RecepcionMercaderiaTest {

    private static final LocalDate HOY = LocalDate.of(2026, 11, 10);
    private PuertosEnMemoria.Productos productos;
    private PuertosEnMemoria.Lotes lotes;
    private PuertosEnMemoria.Eventos eventos;
    private InventarioApplicationService servicio;
    private UUID paracetamol;

    @BeforeEach
    void setUp() {
        productos = new PuertosEnMemoria.Productos();
        lotes = new PuertosEnMemoria.Lotes(HOY);
        eventos = new PuertosEnMemoria.Eventos();
        Clock clock = Clock.fixed(HOY.atStartOfDay(ZoneId.systemDefault()).toInstant(), ZoneId.systemDefault());
        servicio = new InventarioApplicationService(productos, lotes, new PuertosEnMemoria.Reservas(), eventos, clock);
        paracetamol = UUID.randomUUID();
        productos.save(new Producto(paracetamol, "780001", "Paracetamol 500mg", "Paracetamol", "500 mg", 4, 20, false, List.of()));
    }

    @Test
    @DisplayName("Cada línea recibida crea un lote y suma su stock al producto")
    void creaLotesYSumaStock() {
        int creados = servicio.registrarRecepcion("ORD-1", List.of(
                new LoteRecibido(paracetamol, "LT-REC-1", HOY.plusYears(1), 30),
                new LoteRecibido(paracetamol, "LT-REC-2", HOY.plusYears(2), 10)));

        assertThat(creados).isEqualTo(2);
        assertThat(lotes.findByProductoId(paracetamol)).hasSize(2);
        assertThat(productos.findById(paracetamol).orElseThrow().getStockTotal()).isEqualTo(44);
        assertThat(eventos.con("lote.creado")).hasSize(2);
    }

    @Test
    @DisplayName("Una reentrega del evento no suma el stock dos veces")
    void idempotente() {
        List<LoteRecibido> lineas = List.of(new LoteRecibido(paracetamol, "LT-REC-1", HOY.plusYears(1), 30));
        servicio.registrarRecepcion("ORD-1", lineas);
        assertThat(servicio.registrarRecepcion("ORD-1", lineas)).isZero();
        assertThat(productos.findById(paracetamol).orElseThrow().getStockTotal()).isEqualTo(34);
    }

    @Test
    @DisplayName("No acepta mercadería vencida ni productos inexistentes")
    void rechazaInvalidos() {
        assertThatThrownBy(() -> servicio.registrarRecepcion("ORD-2",
                List.of(new LoteRecibido(paracetamol, "LT-VIEJO", HOY.minusDays(1), 5))))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> servicio.registrarRecepcion("ORD-3",
                List.of(new LoteRecibido(UUID.randomUUID(), "LT-X", HOY.plusYears(1), 5))))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("Una línea sin lote o con cantidad cero es inválida")
    void lineaInvalida() {
        assertThatThrownBy(() -> new LoteRecibido(paracetamol, " ", HOY, 1)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new LoteRecibido(paracetamol, "LT", HOY, 0)).isInstanceOf(IllegalArgumentException.class);
    }
}
