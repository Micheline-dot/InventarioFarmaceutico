<?php

namespace App\UseCases;

use App\Domain\Exceptions\VentaNoEncontradaException;
use App\Domain\Repositories\VentaRepositoryInterface;
use App\Presenters\VentaDTO;
use App\Presenters\VentaPresenter;
use Ramsey\Uuid\Uuid;

/**
 * Compensación de la saga: la venta se anula porque falló un paso posterior a
 * la reserva de stock. Inventario devuelve el stock por su lado; aquí solo se
 * marca el ticket como COMPENSADO para avisar al cajero. Idempotente.
 */
class CompensarVentaUseCase
{
    public function __construct(
        private readonly VentaRepositoryInterface $ventaRepository,
        private readonly VentaPresenter $presenter
    ) {}

    public function execute(string $ventaId, string $motivo): VentaDTO
    {
        $venta = $this->ventaRepository->findById($ventaId) ?? throw new VentaNoEncontradaException($ventaId);

        if ($venta->compensar($motivo, Uuid::uuid4()->toString(), new \DateTimeImmutable())) {
            $this->ventaRepository->save($venta);
        }
        return $this->presenter->present($venta);
    }
}
