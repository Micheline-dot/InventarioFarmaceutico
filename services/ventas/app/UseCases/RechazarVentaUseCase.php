<?php

namespace App\UseCases;

use App\Domain\Exceptions\VentaNoEncontradaException;
use App\Domain\Repositories\VentaRepositoryInterface;
use App\Presenters\VentaDTO;
use App\Presenters\VentaPresenter;
use Ramsey\Uuid\Uuid;

/**
 * La saga rechazó la venta en el paso 1 (no había stock vigente). No hay nada
 * que compensar: la venta nunca llegó a descontar stock. Idempotente.
 */
class RechazarVentaUseCase
{
    public function __construct(
        private readonly VentaRepositoryInterface $ventaRepository,
        private readonly VentaPresenter $presenter
    ) {}

    public function execute(string $ventaId, string $motivo): VentaDTO
    {
        $venta = $this->ventaRepository->findById($ventaId) ?? throw new VentaNoEncontradaException($ventaId);

        if ($venta->rechazar($motivo, Uuid::uuid4()->toString(), new \DateTimeImmutable())) {
            $this->ventaRepository->save($venta);
        }
        return $this->presenter->present($venta);
    }
}
