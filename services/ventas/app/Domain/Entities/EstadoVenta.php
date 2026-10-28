<?php

namespace App\Domain\Entities;

enum EstadoVenta: string
{
    case BORRADOR = 'BORRADOR';
    case SINCRONIZANDO = 'SINCRONIZANDO';
    case CONFIRMADA = 'CONFIRMADA';
    case COMPENSADA = 'COMPENSADA';
    case PENDIENTE = 'PENDIENTE';
}
