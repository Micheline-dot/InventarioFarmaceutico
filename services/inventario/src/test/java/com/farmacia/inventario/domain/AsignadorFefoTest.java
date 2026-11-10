package com.farmacia.inventario.domain;

import com.farmacia.inventario.domain.model.Lote;
import com.farmacia.inventario.domain.model.StockInsuficienteException;
import com.farmacia.inventario.domain.service.AsignadorFefo;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class AsignadorFefoTest {

    private static final LocalDate HOY = LocalDate.of(2026, 11, 10);
    private static final UUID PRODUCTO = UUID.randomUUID();

    private static Lote lote(String numero, LocalDate vence, int stock) {
        return new Lote(UUID.randomUUID(), PRODUCTO, numero, vence, stock);
    }

    @Test
    @DisplayName("Consume primero el lote que vence antes, aunque esté listado después")
    void consumePrimeroElQueVenceAntes() {
        Lote lejano = lote("L-2028", HOY.plusYears(2), 50);
        Lote proximo = lote("L-2026", HOY.plusDays(20), 50);

        var asignacion = AsignadorFefo.asignar(PRODUCTO, List.of(lejano, proximo), 10, HOY);

        assertThat(asignacion).hasSize(1);
        assertThat(asignacion.get(0).lote()).isSameAs(proximo);
        assertThat(asignacion.get(0).cantidad()).isEqualTo(10);
    }

    @Test
    @DisplayName("Reparte entre varios lotes cuando ninguno alcanza por separado")
    void repartePorVariosLotes() {
        Lote a = lote("A", HOY.plusDays(10), 4);
        Lote b = lote("B", HOY.plusDays(30), 5);

        var asignacion = AsignadorFefo.asignar(PRODUCTO, List.of(b, a), 6, HOY);

        assertThat(asignacion).extracting(AsignadorFefo.Asignacion::cantidad).containsExactly(4, 2);
        assertThat(asignacion).extracting(x -> x.lote().getNumeroLote()).containsExactly("A", "B");
    }

    @Test
    @DisplayName("Nunca despacha un lote vencido, aunque tenga stock")
    void ignoraLotesVencidos() {
        Lote vencido = lote("VENCIDO", HOY.minusDays(1), 100);
        Lote vigente = lote("VIGENTE", HOY.plusDays(90), 3);

        assertThatThrownBy(() -> AsignadorFefo.asignar(PRODUCTO, List.of(vencido, vigente), 5, HOY))
                .isInstanceOf(StockInsuficienteException.class)
                .satisfies(e -> {
                    var ex = (StockInsuficienteException) e;
                    assertThat(ex.getCantidadSolicitada()).isEqualTo(5);
                    assertThat(ex.getCantidadDisponible()).isEqualTo(3);
                });
    }

    @Test
    @DisplayName("Un lote que vence hoy todavía es despachable")
    void loteQueVenceHoyEsVigente() {
        Lote hoy = lote("HOY", HOY, 2);
        assertThat(AsignadorFefo.asignar(PRODUCTO, List.of(hoy), 2, HOY)).hasSize(1);
    }

    @Test
    @DisplayName("No modifica los lotes: solo calcula la asignación")
    void esFuncionPura() {
        Lote a = lote("A", HOY.plusDays(10), 4);
        AsignadorFefo.asignar(PRODUCTO, List.of(a), 3, HOY);
        assertThat(a.getStockDisponible()).isEqualTo(4);
    }
}
