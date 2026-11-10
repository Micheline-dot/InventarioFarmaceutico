<?php

namespace App\Domain\Entities;

/**
 * Un pago de la venta. No hay integración bancaria: solo se registra cómo se
 * cobró para poder cuadrar la caja.
 *
 *  - EFECTIVO: monto que cubre este medio y lo que entregó el cliente (para el cambio).
 *  - QR: monto y la referencia o número de transacción que muestra la app del cliente.
 */
final class Pago
{
    public readonly float $monto;
    public readonly ?float $montoRecibido;
    public readonly ?string $referencia;

    public function __construct(
        public readonly MedioPago $medio,
        float $monto,
        ?float $montoRecibido = null,
        ?string $referencia = null
    ) {
        $monto = round($monto, 2);
        if ($monto <= 0) {
            throw new \InvalidArgumentException("El monto pagado en {$medio->value} debe ser mayor a 0");
        }
        $this->monto = $monto;

        if ($medio === MedioPago::EFECTIVO) {
            $recibido = round($montoRecibido ?? $monto, 2);
            if ($recibido + 0.001 < $monto) {
                throw new \InvalidArgumentException(sprintf(
                    'El efectivo recibido (Bs %.2f) no cubre el monto en efectivo (Bs %.2f)', $recibido, $monto
                ));
            }
            $this->montoRecibido = $recibido;
            $this->referencia = null;
        } else {
            $ref = trim((string) $referencia);
            if (mb_strlen($ref) < 4 || mb_strlen($ref) > 40) {
                throw new \InvalidArgumentException('El pago QR necesita la referencia de la transacción (de 4 a 40 caracteres)');
            }
            $this->referencia = $ref;
            $this->montoRecibido = null;
        }
    }

    /** Cambio a devolver (solo efectivo). */
    public function cambio(): float
    {
        return $this->medio === MedioPago::EFECTIVO ? round($this->montoRecibido - $this->monto, 2) : 0.0;
    }

    /**
     * Valida el conjunto de pagos de una venta: cada medio una sola vez y la
     * suma exactamente igual al total (el servidor no confía en el cliente).
     *
     * @param Pago[] $pagos
     */
    public static function validarConjunto(array $pagos, float $total): void
    {
        $medios = array_map(fn(Pago $p) => $p->medio->value, $pagos);
        if (count($medios) !== count(array_unique($medios))) {
            throw new \InvalidArgumentException('Cada medio de pago puede aparecer una sola vez');
        }
        $suma = round(array_sum(array_map(fn(Pago $p) => $p->monto, $pagos)), 2);
        if (abs($suma - round($total, 2)) > 0.005) {
            throw new \InvalidArgumentException(sprintf(
                'Los pagos suman Bs %.2f pero el total de la venta es Bs %.2f', $suma, $total
            ));
        }
    }

    /** @param Pago[] $pagos */
    public static function formaDe(array $pagos): FormaPago
    {
        if ($pagos === []) return FormaPago::NO_REGISTRADO;
        if (count($pagos) > 1) return FormaPago::MIXTO;
        return $pagos[0]->medio === MedioPago::EFECTIVO ? FormaPago::EFECTIVO : FormaPago::QR;
    }
}
