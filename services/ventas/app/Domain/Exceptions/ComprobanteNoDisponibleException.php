<?php

namespace App\Domain\Exceptions;

/** Solo una venta CONFIRMADA tiene comprobante: la venta en curso, compensada o rechazada no. */
class ComprobanteNoDisponibleException extends \DomainException
{
}
