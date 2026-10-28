<?php

namespace App\UseCases;

use App\Domain\Repositories\VentaRepositoryInterface;
use App\Presenters\VentaDTO;
use App\Presenters\VentaPresenter;

class ConfirmarVentaUseCase
{
    public function __construct(
        private readonly VentaRepositoryInterface $ventaRepository,
        private readonly VentaPresenter $presenter
    ) {}

    public function execute(string $ventaId): VentaDTO
    {
        $venta = $this->ventaRepository->findById($ventaId);
        if ($venta === null) {
            throw new \RuntimeException("Venta no encontrada: {$ventaId}");
        }

        $venta->confirmar();
        $this->ventaRepository->save($venta);

        return $this->presenter->present($venta);
    }
}
