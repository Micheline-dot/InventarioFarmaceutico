<?php

namespace App\Domain\Exceptions;

/** La saga intentó llevar la venta a un estado incompatible con el actual. */
class TransicionInvalidaException extends \DomainException
{
}
