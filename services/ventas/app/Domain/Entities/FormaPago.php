<?php

namespace App\Domain\Entities;

/** Cómo se cobró la venta, derivado de sus pagos. */
enum FormaPago: string
{
    case EFECTIVO = 'EFECTIVO';
    case QR = 'QR';
    /** Parte en efectivo y parte por QR. */
    case MIXTO = 'MIXTO';
    /** Ventas registradas antes de que existiera el cobro, o por un cliente que no lo envía. */
    case NO_REGISTRADO = 'NO_REGISTRADO';
}
