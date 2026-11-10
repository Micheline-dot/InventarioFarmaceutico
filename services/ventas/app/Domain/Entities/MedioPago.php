<?php

namespace App\Domain\Entities;

enum MedioPago: string
{
    case EFECTIVO = 'EFECTIVO';
    case QR = 'QR';
}
