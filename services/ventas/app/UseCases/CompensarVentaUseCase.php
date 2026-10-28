<?php

namespace App\UseCases;

use App\Domain\Repositories\TransactionalOutboxInterface;
use App\Domain\Repositories\VentaRepositoryInterface;
use App\Presenters\VentaDTO;
use App\Presenters\VentaPresenter;
use Ramsey\Uuid\Uuid;

class CompensarVentaUseCase
{
    public function __construct(
        private readonly VentaRepositoryInterface $ventaRepository,
        private readonly TransactionalOutboxInterface $outbox,
        private readonly VentaPresenter $presenter
    ) {}

    public function execute(string $ventaId, string $motivo): VentaDTO
    {
        $venta = $this->ventaRepository->findById($ventaId);
        if ($venta === null) {
            throw new \RuntimeException("Venta no encontrada para compensar: {$ventaId}");
        }

        $venta->compensar();
        $this->ventaRepository->save($venta);

        $this->outbox->recordEvent(
            eventType: 'CompensacionVentaEvent',
            aggregateId: $ventaId,
            payload: [
                'eventId' => Uuid::uuid4()->toString(),
                'timestamp' => (new \DateTimeImmutable())->format(\DateTimeInterface::ATOM),
                'ventaId' => $ventaId,
                'motivo' => $motivo
            ]
        );

        return $this->presenter->present($venta);
    }
}
