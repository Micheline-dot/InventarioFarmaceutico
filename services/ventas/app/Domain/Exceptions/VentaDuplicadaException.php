<?php

namespace App\Domain\Exceptions;

/**
 * Otra petición registró la misma Idempotency-Key en paralelo. No es un error
 * para el cliente: el caso de uso responde con la venta que ganó la carrera.
 */
class VentaDuplicadaException extends \RuntimeException
{
    public function __construct(public readonly string $idempotencyKey, ?\Throwable $previa = null)
    {
        parent::__construct("Ya existe una venta con la Idempotency-Key {$idempotencyKey}", 0, $previa);
    }
}
