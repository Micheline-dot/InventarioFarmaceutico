<?php

namespace Tests\Support;

use App\Domain\Entities\EventoDominio;
use App\Domain\Entities\Venta;
use App\Domain\Exceptions\VentaDuplicadaException;
use App\Domain\Repositories\OutboxStoreInterface;
use App\Domain\Repositories\VentaRepositoryInterface;

/**
 * Doble en memoria del repositorio, con el mismo contrato que Mongo: save()
 * guarda la venta y sus eventos pendientes juntos, y el outbox se puede drenar.
 */
final class VentaRepositoryEnMemoria implements VentaRepositoryInterface, OutboxStoreInterface
{
    /** @var array<string, Venta> */
    public array $ventas = [];

    /** @var array<int, array{ventaId: string, evento: EventoDominio, publicado: bool}> */
    public array $outbox = [];

    public int $escrituras = 0;

    /** Simula el índice único de MongoDB sobre idempotency_key. */
    public function save(Venta $venta): void
    {
        foreach ($this->ventas as $existente) {
            if ($existente->getId() !== $venta->getId() && $existente->getIdempotencyKey() === $venta->getIdempotencyKey()) {
                throw new VentaDuplicadaException($venta->getIdempotencyKey());
            }
        }
        $this->escrituras++;
        $this->ventas[$venta->getId()] = $venta;
        foreach ($venta->extraerEventos() as $evento) {
            $this->outbox[] = ['ventaId' => $venta->getId(), 'evento' => $evento, 'publicado' => false];
        }
    }

    public function findById(string $id): ?Venta { return $this->ventas[$id] ?? null; }

    public function findByIdempotencyKey(string $key): ?Venta
    {
        foreach ($this->ventas as $v) {
            if ($v->getIdempotencyKey() === $key) return $v;
        }
        return null;
    }

    public function findAll(): array { return array_values($this->ventas); }

    public function findByDateRange(\DateTimeInterface $from, \DateTimeInterface $to): array
    {
        return array_values(array_filter(
            $this->ventas,
            fn(Venta $v) => $v->getFechaEmision() >= $from && $v->getFechaEmision() <= $to
        ));
    }

    public function pendientes(int $limite): array
    {
        $pendientes = array_filter($this->outbox, fn($f) => !$f['publicado']);
        return array_slice(array_map(fn($f) => [
            'ventaId' => $f['ventaId'],
            'eventId' => $f['evento']->eventId,
            'routingKey' => $f['evento']->routingKey,
            'cuerpo' => $f['evento']->cuerpo(),
        ], array_values($pendientes)), 0, $limite);
    }

    public function marcarPublicado(string $ventaId, string $eventId): void
    {
        foreach ($this->outbox as &$fila) {
            if ($fila['ventaId'] === $ventaId && $fila['evento']->eventId === $eventId) {
                $fila['publicado'] = true;
            }
        }
    }

    /** @return string[] routing keys en el outbox, en orden */
    public function routingKeys(): array
    {
        return array_map(fn($f) => $f['evento']->routingKey, $this->outbox);
    }
}
