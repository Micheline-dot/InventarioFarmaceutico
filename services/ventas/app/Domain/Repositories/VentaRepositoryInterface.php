<?php

namespace App\Domain\Repositories;

use App\Domain\Entities\Venta;

interface VentaRepositoryInterface
{
    public function save(Venta $venta): void;
    public function findById(string $id): ?Venta;
    public function findByIdempotencyKey(string $key): ?Venta;
    /** @return Venta[] */
    public function findAll(): array;
    /** @return Venta[] */
    public function findByDateRange(\DateTimeInterface $from, \DateTimeInterface $to): array;
}
