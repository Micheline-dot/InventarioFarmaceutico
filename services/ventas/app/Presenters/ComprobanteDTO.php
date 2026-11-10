<?php

namespace App\Presenters;

class ComprobanteDTO
{
    public function __construct(
        public readonly string $numero,
        public readonly string $ventaId,
        public readonly string $numeroTicket,
        public readonly string $fechaEmision,
        public readonly array $emisor,
        public readonly array $items,
        public readonly float $subtotalSinIva,
        public readonly float $iva,
        public readonly float $total,
        public readonly string $totalLiteral,
        public readonly string $codigoControl,
        public readonly ?string $medicoMatricula,
        public readonly string $formaPago,
        public readonly array $pagos,
        public readonly float $cambio,
        public readonly string $leyenda
    ) {}

    public function toArray(): array
    {
        return get_object_vars($this);
    }
}
