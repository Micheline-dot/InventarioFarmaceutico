<?php

namespace App\Domain\Entities;

class Venta
{
    /** @var ItemVenta[] */
    private array $items;

    public function __construct(
        private readonly string $id,
        private readonly string $idempotencyKey,
        private readonly string $numeroTicket,
        private readonly \DateTimeImmutable $fechaEmision,
        private EstadoVenta $estado,
        array $items,
        private ?RecetaMedica $recetaMedica = null,
        private ?float $totalForzado = null
    ) {
        $this->items = $items;
    }

    public function confirmar(): void
    {
        $this->estado = EstadoVenta::CONFIRMADA;
    }

    public function compensar(): void
    {
        $this->estado = EstadoVenta::COMPENSADA;
    }

    public function getTotal(): float
    {
        if ($this->totalForzado !== null) {
            return $this->totalForzado;
        }
        $sum = 0.0;
        foreach ($this->items as $item) {
            $sum += $item->getSubtotal();
        }
        return round($sum, 2);
    }

    public function getId(): string { return $this->id; }
    public function getIdempotencyKey(): string { return $this->idempotencyKey; }
    public function getNumeroTicket(): string { return $this->numeroTicket; }
    public function getFechaEmision(): \DateTimeImmutable { return $this->fechaEmision; }
    public function getEstado(): EstadoVenta { return $this->estado; }
    public function getItems(): array { return $this->items; }
    public function getRecetaMedica(): ?RecetaMedica { return $this->recetaMedica; }
}
