package com.farmacia.inventario.domain;

import com.farmacia.inventario.domain.model.EstadoReserva;
import com.farmacia.inventario.domain.model.ReservaStock;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class ReservaStockTest {

    private static ReservaStock pendiente() {
        return new ReservaStock(null, UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), 3, null, null);
    }

    @Test
    @DisplayName("Liberar dos veces es idempotente: la segunda no devuelve stock otra vez")
    void liberarEsIdempotente() {
        ReservaStock r = pendiente();
        assertThat(r.liberar()).isTrue();
        assertThat(r.liberar()).isFalse();
        assertThat(r.getEstado()).isEqualTo(EstadoReserva.LIBERADA);
    }

    @Test
    @DisplayName("Confirmar dos veces es idempotente")
    void confirmarEsIdempotente() {
        ReservaStock r = pendiente();
        assertThat(r.confirmar()).isTrue();
        assertThat(r.confirmar()).isFalse();
    }

    @Test
    @DisplayName("Una reserva confirmada ya no puede compensarse")
    void confirmadaNoSeLibera() {
        ReservaStock r = pendiente();
        r.confirmar();
        assertThatThrownBy(r::liberar).isInstanceOf(IllegalStateException.class);
    }

    @Test
    @DisplayName("Una reserva liberada no puede confirmarse")
    void liberadaNoSeConfirma() {
        ReservaStock r = pendiente();
        r.liberar();
        assertThatThrownBy(r::confirmar).isInstanceOf(IllegalStateException.class);
    }

    @Test
    @DisplayName("No admite reservas de cero unidades")
    void cantidadPositiva() {
        assertThatThrownBy(() -> new ReservaStock(null, UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), 0, null, null))
                .isInstanceOf(IllegalArgumentException.class);
    }
}
