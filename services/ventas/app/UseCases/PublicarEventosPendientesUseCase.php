<?php

namespace App\UseCases;

use App\Domain\Ports\EventBusInterface;
use App\Domain\Repositories\OutboxStoreInterface;

/**
 * Relay del Transactional Outbox de Ventas.
 *
 * Antes las ventas escribían su evento en el outbox y nadie lo leía: la
 * colección crecía y `venta.iniciada` nunca llegaba al broker, así que la saga
 * de venta no arrancaba jamás. Este caso de uso lo drena en orden.
 *
 * Entrega "al menos una vez": si el proceso muere entre publicar y marcar, el
 * evento se vuelve a publicar en el siguiente ciclo. Los consumidores
 * deduplican por eventId / estado (ADR-003).
 */
class PublicarEventosPendientesUseCase
{
    public function __construct(
        private readonly OutboxStoreInterface $outbox,
        private readonly EventBusInterface $bus
    ) {}

    /** @return int cantidad de eventos publicados en esta pasada. */
    public function execute(int $limite = 50): int
    {
        $publicados = 0;
        foreach ($this->outbox->pendientes($limite) as $evento) {
            try {
                $this->bus->publicar($evento['routingKey'], $evento['cuerpo'], $evento['eventId']);
            } catch (\Throwable $e) {
                // Se corta la pasada para no desordenar los eventos de una
                // misma venta; el resto se reintenta en la siguiente.
                error_log("[Ventas] No se pudo publicar {$evento['routingKey']} ({$evento['eventId']}): {$e->getMessage()}");
                break;
            }
            $this->outbox->marcarPublicado($evento['ventaId'], $evento['eventId']);
            $publicados++;
        }
        return $publicados;
    }
}
