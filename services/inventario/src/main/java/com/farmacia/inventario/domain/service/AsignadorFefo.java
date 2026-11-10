package com.farmacia.inventario.domain.service;

import com.farmacia.inventario.domain.model.Lote;
import com.farmacia.inventario.domain.model.StockInsuficienteException;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;

/**
 * Servicio de dominio que reparte una cantidad entre lotes bajo política FEFO
 * (First Expired, First Out).
 *
 * Reglas:
 * <ol>
 *   <li>Los lotes vencidos no se despachan nunca.</li>
 *   <li>Se consume primero el lote que caduca antes; en farmacia lo contrario
 *       genera merma por caducidad.</li>
 *   <li>Si un lote no alcanza, se completa con el siguiente: una venta de 6
 *       unidades se sirve con un lote de 4 y otro de 2. La versión anterior
 *       exigía un único lote con stock suficiente y rechazaba ventas que el
 *       almacén sí podía atender.</li>
 * </ol>
 *
 * Es una función pura: no modifica los lotes, solo calcula la asignación.
 */
public final class AsignadorFefo {

    /** Porción de una reserva que se toma de un lote concreto. */
    public record Asignacion(Lote lote, int cantidad) {}

    private AsignadorFefo() {}

    public static List<Asignacion> asignar(UUID productoId, List<Lote> lotes, int cantidad, LocalDate hoy) {
        if (cantidad <= 0) {
            throw new IllegalArgumentException("La cantidad a asignar debe ser mayor a cero");
        }

        List<Lote> vigentes = lotes.stream()
                .filter(l -> !l.getFechaVencimiento().isBefore(hoy))
                .filter(l -> l.getStockDisponible() > 0)
                .sorted(Comparator.comparing(Lote::getFechaVencimiento))
                .toList();

        int disponible = vigentes.stream().mapToInt(Lote::getStockDisponible).sum();
        if (disponible < cantidad) {
            throw new StockInsuficienteException(productoId, cantidad, disponible);
        }

        List<Asignacion> asignaciones = new ArrayList<>();
        int pendiente = cantidad;
        for (Lote lote : vigentes) {
            if (pendiente == 0) {
                break;
            }
            int tomar = Math.min(pendiente, lote.getStockDisponible());
            asignaciones.add(new Asignacion(lote, tomar));
            pendiente -= tomar;
        }
        return asignaciones;
    }

    /** Unidades vigentes (no vencidas) entre todos los lotes. */
    public static int stockVigente(List<Lote> lotes, LocalDate hoy) {
        return lotes.stream()
                .filter(l -> !l.getFechaVencimiento().isBefore(hoy))
                .mapToInt(Lote::getStockDisponible)
                .sum();
    }
}
