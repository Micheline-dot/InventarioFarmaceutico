<?php

namespace App\Domain\Exceptions;

class VentaNoEncontradaException extends \RuntimeException
{
    public function __construct(string $ventaId)
    {
        parent::__construct("Venta no encontrada: {$ventaId}");
    }
}
