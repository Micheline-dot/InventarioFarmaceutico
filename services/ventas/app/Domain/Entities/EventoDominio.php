<?php

namespace App\Domain\Entities;

/**
 * Evento de dominio pendiente de publicar.
 *
 * El agregado los acumula y el repositorio los persiste DENTRO del mismo
 * documento de la venta (campo `outbox`). En MongoDB una escritura sobre un
 * único documento es atómica, así que el cambio de estado y su evento se
 * guardan juntos o no se guarda ninguno: es el Transactional Outbox (ADR-002)
 * sin necesitar transacciones multi-documento ni un replica set.
 */
final class EventoDominio
{
    public function __construct(
        public readonly string $eventId,
        public readonly string $routingKey,
        public readonly array $payload,
        public readonly \DateTimeImmutable $ocurridoEn
    ) {}

    public function cuerpo(): array
    {
        return ['eventId' => $this->eventId, 'timestamp' => $this->ocurridoEn->format(\DateTimeInterface::ATOM)]
            + $this->payload;
    }
}
