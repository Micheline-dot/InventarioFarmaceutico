<?php

namespace App\Domain\Repositories;

use App\Domain\Entities\Venta;

interface VentaRepositoryInterface
{
    /**
     * Guarda la venta y, en la MISMA escritura atómica, los eventos de dominio
     * que el agregado tenga pendientes (Transactional Outbox, ADR-002).
     */
    public function save(Venta $venta): void;

    public function findById(string $id): ?Venta;

    public function findByIdempotencyKey(string $key): ?Venta;

    /** @return Venta[] */
    public function findAll(): array;

    /** @return Venta[] */
    public function findByDateRange(\DateTimeInterface $from, \DateTimeInterface $to): array;
}
