<?php

namespace App\Domain\Repositories;

/**
 * Lado de lectura del Transactional Outbox: lo que el relay necesita para
 * drenar los eventos pendientes hacia el broker.
 */
interface OutboxStoreInterface
{
    /**
     * @return array<int, array{ventaId: string, eventId: string, routingKey: string, cuerpo: array}>
     *         eventos no publicados, del más antiguo al más reciente.
     */
    public function pendientes(int $limite): array;

    public function marcarPublicado(string $ventaId, string $eventId): void;
}
