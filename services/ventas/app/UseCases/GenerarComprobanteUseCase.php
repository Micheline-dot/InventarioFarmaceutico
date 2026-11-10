<?php

namespace App\UseCases;

use App\Domain\Entities\EstadoVenta;
use App\Domain\Exceptions\ComprobanteNoDisponibleException;
use App\Domain\Exceptions\VentaNoEncontradaException;
use App\Domain\Repositories\VentaRepositoryInterface;
use App\Domain\Services\NumeroALetras;
use App\Presenters\ComprobanteDTO;
use App\Presenters\VentaPresenter;

/**
 * Genera el comprobante de una venta CONFIRMADA (plan de acción, Nivel 1).
 *
 * Es académico: imita los datos de una factura boliviana (IVA 13 % incluido en
 * el precio, total en letras, código de control), pero no tiene validez fiscal.
 * Es determinista: generar dos veces el comprobante de la misma venta da el
 * mismo número y el mismo código de control.
 */
class GenerarComprobanteUseCase
{
    private const TASA_IVA = 0.13;

    public function __construct(
        private readonly VentaRepositoryInterface $ventas,
        private readonly array $emisor = [
            'razonSocial' => 'Farmacia Grupo 9 — FICCT UAGRM',
            'nit' => '1020304050',
            'direccion' => 'Av. Busch, Ciudad Universitaria, Santa Cruz de la Sierra',
        ]
    ) {}

    public function execute(string $ventaId): ComprobanteDTO
    {
        $venta = $this->ventas->findById($ventaId);
        if ($venta === null) {
            throw new VentaNoEncontradaException("La venta {$ventaId} no existe");
        }
        if ($venta->getEstado() !== EstadoVenta::CONFIRMADA) {
            throw new ComprobanteNoDisponibleException(sprintf(
                'La venta %s está %s: solo una venta CONFIRMADA tiene comprobante',
                $venta->getNumeroTicket(),
                $venta->getEstado()->value
            ));
        }

        $total = round($venta->getTotal(), 2);
        // El precio de venta ya incluye el IVA: IVA = total × 13/113.
        $iva = round($total * self::TASA_IVA / (1 + self::TASA_IVA), 2);
        $fecha = $venta->getFechaEmision()->format(DATE_ATOM);

        $items = array_map(fn($i) => [
            'productoId' => $i->getProductoId(),
            'descripcion' => $i->getDescripcion(),
            'cantidad' => $i->getCantidad(),
            'precioUnitario' => $i->getPrecioUnitario(),
            'subtotal' => round($i->getCantidad() * $i->getPrecioUnitario(), 2),
        ], $venta->getItems());

        return new ComprobanteDTO(
            numero: 'CV-' . preg_replace('/^TK-/', '', $venta->getNumeroTicket()),
            ventaId: $venta->getId(),
            numeroTicket: $venta->getNumeroTicket(),
            fechaEmision: $fecha,
            emisor: $this->emisor,
            items: $items,
            subtotalSinIva: round($total - $iva, 2),
            iva: $iva,
            total: $total,
            totalLiteral: 'SON: ' . NumeroALetras::importe($total),
            codigoControl: self::codigoControl($venta->getId(), $total, $fecha),
            medicoMatricula: $venta->getRecetaMedica()?->getMedicoMatricula(),
            formaPago: $venta->getFormaPago()->value,
            pagos: VentaPresenter::pagos($venta->getPagos()),
            cambio: $venta->getCambio(),
            leyenda: 'Comprobante académico generado por el sistema — sin validez fiscal.'
        );
    }

    /** Diez caracteres hexadecimales del SHA-256 de la venta, en pares: "A1-B2-C3-D4-E5". */
    private static function codigoControl(string $ventaId, float $total, string $fecha): string
    {
        $hash = strtoupper(substr(hash('sha256', "{$ventaId}|" . number_format($total, 2, '.', '') . "|{$fecha}"), 0, 10));
        return implode('-', str_split($hash, 2));
    }
}
