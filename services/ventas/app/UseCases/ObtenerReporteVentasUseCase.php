<?php

namespace App\UseCases;

use App\Domain\Entities\EstadoVenta;
use App\Domain\Repositories\VentaRepositoryInterface;
use App\Presenters\ReporteVentasDTO;

class ObtenerReporteVentasUseCase
{
    public function __construct(
        private readonly VentaRepositoryInterface $ventaRepository
    ) {}

    public function execute(int $dias = 7): ReporteVentasDTO
    {
        $hasta = new \DateTimeImmutable();
        $desde = $hasta->modify("-{$dias} days");

        $ventas = $this->ventaRepository->findByDateRange($desde, $hasta);

        $totalRecaudado = 0.0;
        $conteoTransacciones = 0;
        $productosAgrupados = [];

        foreach ($ventas as $v) {
            if ($v->getEstado() === EstadoVenta::CONFIRMADA) {
                $totalRecaudado += $v->getTotal();
                $conteoTransacciones++;

                foreach ($v->getItems() as $item) {
                    $pid = $item->getProductoId();
                    if (!isset($productosAgrupados[$pid])) {
                        $productosAgrupados[$pid] = [
                            'productoId' => $pid,
                            'descripcion' => $item->getDescripcion(),
                            'cantidad' => 0,
                            'precioUnitario' => $item->getPrecioUnitario(),
                            'subtotal' => 0.0
                        ];
                    }
                    $productosAgrupados[$pid]['cantidad'] += $item->getCantidad();
                    $productosAgrupados[$pid]['subtotal'] += $item->getSubtotal();
                }
            }
        }

        return new ReporteVentasDTO(
            totalRecaudado: round($totalRecaudado, 2),
            cantidadTransacciones: $conteoTransacciones,
            productosMasVendidos: array_values($productosAgrupados)
        );
    }
}
