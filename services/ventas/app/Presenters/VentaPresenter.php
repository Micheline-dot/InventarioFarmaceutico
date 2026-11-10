<?php

namespace App\Presenters;

use App\Domain\Entities\Venta;
use App\Domain\Entities\ItemVenta;
use App\Domain\Entities\Pago;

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
            motivo: $venta->getMotivo(),
            formaPago: $venta->getFormaPago()->value,
            pagos: self::pagos($venta->getPagos()),
            cambio: $venta->getCambio()
        );
    }

    /** @param Pago[] $pagos */
    public static function pagos(array $pagos): array
    {
        return array_map(fn(Pago $p) => [
            'medio' => $p->medio->value,
            'monto' => $p->monto,
            'montoRecibido' => $p->montoRecibido,
            'cambio' => $p->medio->value === 'EFECTIVO' ? $p->cambio() : null,
            'referencia' => $p->referencia,
        ], $pagos);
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
