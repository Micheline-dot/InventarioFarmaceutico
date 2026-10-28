<?php

namespace App\Presenters;

class ReporteVentasDTO
{
    public function __construct(
        public readonly float $totalRecaudado,
        public readonly int $cantidadTransacciones,
        public readonly array $productosMasVendidos
    ) {}

    public function toArray(): array
    {
        return [
            'totalRecaudado' => $this->totalRecaudado,
            'cantidadTransacciones' => $this->cantidadTransacciones,
            'productosMasVendidos' => $this->productosMasVendidos
        ];
    }
}
