<?php

namespace App\Presenters;

class VentaDTO
{
    public function __construct(
        public readonly string $id,
        public readonly string $idempotencyKey,
        public readonly string $numeroTicket,
        public readonly string $fechaEmision,
        public readonly string $estado,
        public readonly float $total,
        public readonly array $items,
        public readonly ?array $recetaMedica = null,
        public readonly ?string $motivo = null
    ) {}

    public function toArray(): array
    {
        return [
            'id' => $this->id,
            'idempotencyKey' => $this->idempotencyKey,
            'numeroTicket' => $this->numeroTicket,
            'fechaEmision' => $this->fechaEmision,
            'estado' => $this->estado,
            'total' => $this->total,
            'items' => $this->items,
            'recetaMedica' => $this->recetaMedica,
            'motivo' => $this->motivo
        ];
    }
}
