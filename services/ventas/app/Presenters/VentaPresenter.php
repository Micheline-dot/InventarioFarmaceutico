<?php

namespace App\Presenters;

use App\Domain\Entities\Venta;
use App\Domain\Entities\ItemVenta;

class VentaPresenter
{
    public function present(Venta $venta): VentaDTO
    {
        $itemsDto = array_map(function (ItemVenta $item) {
            return [
                'productoId' => $item->getProductoId(),
                'descripcion' => $item->getDescripcion(),
                'cantidad' => $item->getCantidad(),
                'precioUnitario' => $item->getPrecioUnitario(),
                'subtotal' => $item->getSubtotal()
            ];
        }, $venta->getItems());

        $recetaDto = null;
        if ($venta->getRecetaMedica() !== null) {
            $recetaDto = [
                'requerida' => $venta->getRecetaMedica()->isRequerida(),
                'medicoMatricula' => $venta->getRecetaMedica()->getMedicoMatricula(),
                'recetaUrl' => $venta->getRecetaMedica()->getRecetaUrl()
            ];
        }

        return new VentaDTO(
            id: $venta->getId(),
            idempotencyKey: $venta->getIdempotencyKey(),
            numeroTicket: $venta->getNumeroTicket(),
            fechaEmision: $venta->getFechaEmision()->format(\DateTimeInterface::ATOM),
            estado: $venta->getEstado()->value,
            total: $venta->getTotal(),
            items: $itemsDto,
            recetaMedica: $recetaDto,
            motivo: $venta->getMotivo()
        );
    }

    /**
     * @param Venta[] $ventas
     * @return VentaDTO[]
     */
    public function presentCollection(array $ventas): array
    {
        return array_map(fn($v) => $this->present($v), $ventas);
    }
}
