<?php

namespace App\UseCases;

use App\Domain\Repositories\VentaRepositoryInterface;
use App\Presenters\VentaDTO;
use App\Presenters\VentaPresenter;

/**
 * Caso de uso de lectura del histórico de ventas.
 *
 * Existe porque el subgrafo declara las queries 'ventas' y 'venta(id)' y, bajo
 * Clean Architecture, el adaptador HTTP no debe alcanzar el repositorio por su
 * cuenta: entra siempre por un caso de uso.
 */
class ConsultarVentasUseCase
{
    public function __construct(
        private readonly VentaRepositoryInterface $ventaRepository,
        private readonly VentaPresenter $presenter
    ) {}

    /** @return VentaDTO[] */
    public function listarTodas(): array
    {
        return $this->presenter->presentCollection($this->ventaRepository->findAll());
    }

    public function obtenerPorId(string $ventaId): ?VentaDTO
    {
        $venta = $this->ventaRepository->findById($ventaId);
        return $venta !== null ? $this->presenter->present($venta) : null;
    }
}
