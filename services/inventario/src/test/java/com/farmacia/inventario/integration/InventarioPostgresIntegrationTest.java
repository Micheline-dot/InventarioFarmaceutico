package com.farmacia.inventario.integration;

import com.farmacia.inventario.application.service.ParticipanteSagaVenta;
import com.farmacia.inventario.domain.model.LineaReserva;
import com.farmacia.inventario.domain.port.in.LiberarReservaUseCase;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.MountableFile;

import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Integración contra un PostgreSQL 16 real cargado con el seed del proyecto
 * (infra/seed/postgres-init.sql), el mismo que usa docker-compose.
 *
 * Verifica lo que ningún test con dobles puede verificar:
 * <ul>
 *   <li>que el mapeo JPA coincide con las tablas reales ({@code ddl-auto: validate}
 *       hace fallar el arranque si no es así), incluido el {@code payload JSONB};</li>
 *   <li>que el rollback real de una reserva rechazada no se lleva el evento de fallo;</li>
 *   <li>que el bloqueo pesimista impide vender dos veces las mismas unidades.</li>
 * </ul>
 * Se omite automáticamente si la máquina no tiene Docker; en CI se ejecuta.
 */
@Testcontainers(disabledWithoutDocker = true)
@SpringBootTest(properties = {
        // Sin broker en este test: los listeners no arrancan y el relay del
        // outbox no corre, así que los eventos se quedan en la tabla para inspeccionarlos.
        "spring.rabbitmq.listener.simple.auto-startup=false",
        "farmacia.outbox.intervalo-ms=3600000"
})
class InventarioPostgresIntegrationTest {

    private static final UUID AMOXICILINA = UUID.fromString("a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11");
    private static final UUID IBUPROFENO = UUID.fromString("b1eebc99-9c0b-4ef8-bb6d-6bb9bd380a22");
    private static final UUID OMEPRAZOL = UUID.fromString("e4eebc99-9c0b-4ef8-bb6d-6bb9bd380a55");
    private static final UUID LOTE_AMX_PROXIMO = UUID.fromString("a6eebc99-9c0b-4ef8-bb6d-6bb9bd380a77");

    @Container
    static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:16-alpine")
            .withDatabaseName("farmacia_inventario")
            .withUsername("farma")
            .withPassword("farma_pass")
            .withCopyFileToContainer(
                    MountableFile.forHostPath("../../infra/seed/postgres-init.sql"),
                    "/docker-entrypoint-initdb.d/01-init.sql");

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        registry.add("spring.datasource.username", POSTGRES::getUsername);
        registry.add("spring.datasource.password", POSTGRES::getPassword);
    }

    @Autowired private ParticipanteSagaVenta participante;
    @Autowired private LiberarReservaUseCase liberar;
    @Autowired private JdbcTemplate jdbc;

    @BeforeEach
    void limpiarOutbox() {
        jdbc.update("DELETE FROM outbox_events");
    }

    private int stockTotal(UUID producto) {
        return jdbc.queryForObject("SELECT stock_total FROM productos WHERE id = ?", Integer.class, producto);
    }

    private List<String> eventosEnOutbox() {
        return jdbc.queryForList("SELECT event_type FROM outbox_events ORDER BY created_at", String.class);
    }

    @Test
    @DisplayName("Reserva FEFO real: descuenta primero el lote que vence en 5 días y escribe el evento en el outbox")
    void reservaFefoConOutbox() {
        int antes = stockTotal(AMOXICILINA);
        UUID venta = UUID.randomUUID();

        boolean ok = participante.procesarSolicitudReserva(venta, List.of(new LineaReserva(AMOXICILINA, 3)));

        assertThat(ok).isTrue();
        assertThat(stockTotal(AMOXICILINA)).isEqualTo(antes - 3);
        Integer loteReservado = jdbc.queryForObject(
                "SELECT COUNT(*) FROM reservas WHERE venta_id = ? AND lote_id = ?", Integer.class, venta, LOTE_AMX_PROXIMO);
        assertThat(loteReservado).isEqualTo(1);
        assertThat(eventosEnOutbox()).contains("stock.reservado");

        String payload = jdbc.queryForObject(
                "SELECT payload::text FROM outbox_events WHERE event_type = 'stock.reservado'", String.class);
        assertThat(payload).contains(venta.toString()).contains("\"eventId\"");

        liberar.liberarReservaPorVenta(venta, "limpieza del test");
        assertThat(stockTotal(AMOXICILINA)).isEqualTo(antes);
    }

    @Test
    @DisplayName("Rechazo con rollback real: no queda stock descontado, pero sí el evento stock.reserva_fallida")
    void rechazoSobreviveAlRollback() {
        int ibuprofenoAntes = stockTotal(IBUPROFENO);
        UUID venta = UUID.randomUUID();

        // Omeprazol tiene 8 en stock_total pero su único lote está vencido.
        boolean ok = participante.procesarSolicitudReserva(venta, List.of(
                new LineaReserva(IBUPROFENO, 2),
                new LineaReserva(OMEPRAZOL, 1)));

        assertThat(ok).isFalse();
        assertThat(stockTotal(IBUPROFENO)).isEqualTo(ibuprofenoAntes);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM reservas WHERE venta_id = ?", Integer.class, venta)).isZero();
        assertThat(eventosEnOutbox()).containsExactly("stock.reserva_fallida");
    }

    @Test
    @DisplayName("Bloqueo pesimista: dos ventas simultáneas no pueden llevarse las mismas unidades")
    void bloqueoPesimistaBajoConcurrencia() throws Exception {
        int vigentes = jdbc.queryForObject(
                "SELECT SUM(stock_disponible) FROM lotes WHERE producto_id = ? AND fecha_vencimiento >= CURRENT_DATE",
                Integer.class, AMOXICILINA);
        int pedido = vigentes / 2 + 1; // cada venta pide más de la mitad: solo una puede ganar
        int antes = stockTotal(AMOXICILINA);

        ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch salida = new CountDownLatch(1);
        Callable<Boolean> venta = () -> {
            salida.await();
            return participante.procesarSolicitudReserva(UUID.randomUUID(), List.of(new LineaReserva(AMOXICILINA, pedido)));
        };
        Future<Boolean> a = pool.submit(venta);
        Future<Boolean> b = pool.submit(venta);
        salida.countDown();

        List<Boolean> resultados = List.of(a.get(), b.get());
        pool.shutdown();

        assertThat(resultados).containsExactlyInAnyOrder(true, false);
        assertThat(stockTotal(AMOXICILINA)).isEqualTo(antes - pedido);
        Integer negativos = jdbc.queryForObject("SELECT COUNT(*) FROM lotes WHERE stock_disponible < 0", Integer.class);
        assertThat(negativos).isZero();
    }
}
