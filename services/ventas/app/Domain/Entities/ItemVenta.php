<?php

namespace App\Domain\Entities;

class ItemVenta
{
    public function __construct(
        private readonly string $productoId,
        private readonly string $descripcion,
        private readonly int $cantidad,
        private readonly float $precioUnitario
    ) {
        if ($this->cantidad <= 0) {
            throw new \InvalidArgumentException("La cantidad debe ser mayor a 0");
        }
        if ($this->precioUnitario < 0) {
            throw new \InvalidArgumentException("El precio unitario no puede ser negativo");
        }
    }

    public function getProductoId(): string { return $this->productoId; }
    public function getDescripcion(): string { return $this->descripcion; }
    public function getCantidad(): int { return $this->cantidad; }
    public function getPrecioUnitario(): float { return $this->precioUnitario; }
    public function getSubtotal(): float { return round($this->cantidad * $this->precioUnitario, 2); }
}
