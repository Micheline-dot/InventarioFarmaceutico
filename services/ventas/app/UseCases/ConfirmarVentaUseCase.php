<?php

namespace App\UseCases;

use App\Domain\Exceptions\VentaNoEncontradaException;
use App\Domain\Repositories\VentaRepositoryInterface;
use App\Presenters\VentaDTO;
use App\Presenters\VentaPresenter;
use Ramsey\Uuid\Uuid;

/** Cierre exitoso de la saga: la venta queda firme. Idempotente. */
class ConfirmarVentaUseCase
{
    public function __construct(
        private readonly VentaRepositoryInterface $ventaRepository,
        private readonly VentaPresenter $presenter
    ) {}

    public function execute(string $ventaId): VentaDTO
    {
        $venta = $this->ventaRepository->findById($ventaId) ?? throw new VentaNoEncontradaException($ventaId);

        if ($venta->confirmar(Uuid::uuid4()->toString(), new \DateTimeImmutable())) {
            $this->ventaRepository->save($venta);
        }
        return $this->presenter->present($venta);
    }
}
