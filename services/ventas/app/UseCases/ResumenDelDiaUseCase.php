<?php

namespace App\UseCases;

use App\Domain\Entities\EstadoVenta;
use App\Domain\Entities\FormaPago;
use App\Domain\Entities\MedioPago;
use App\Domain\Entities\Venta;
use App\Domain\Repositories\VentaRepositoryInterface;

/**
 * Resumen del día / cierre de caja.
 *
 * Usa el DÍA CALENDARIO en la hora de Bolivia (00:00 a 23:59:59, America/La_Paz),
 * no "las últimas 24 horas". Solo las ventas CONFIRMADAS cuentan como dinero
 * cobrado; las rechazadas, compensadas y en curso se informan aparte.
 */
class ResumenDelDiaUseCase
{
    private readonly \DateTimeZone $zona;

    public function __construct(
        private readonly VentaRepositoryInterface $ventas,
        string $zona = 'America/La_Paz',
        private readonly ?\Closure $reloj = null
    ) {
        $this->zona = new \DateTimeZone($zona);
    }

    public function execute(?string $fecha = null): array
    {
        $ahora = $this->reloj ? ($this->reloj)() : new \DateTimeImmutable('now', $this->zona);
        $fecha ??= $ahora->setTimezone($this->zona)->format('Y-m-d');
        $desde = \DateTimeImmutable::createFromFormat('!Y-m-d', $fecha, $this->zona);
        if ($desde === false || $desde->format('Y-m-d') !== $fecha) {
            throw new \InvalidArgumentException("Fecha inválida: {$fecha} (use AAAA-MM-DD)");
        }
        $hasta = $desde->modify('+1 day')->modify('-1 second');

        $confirmadas = [];
        $otras = ['RECHAZADA' => [0, 0.0], 'COMPENSADA' => [0, 0.0], 'EN_PROCESO' => [0, 0.0]];
        foreach ($this->ventas->findByDateRange($desde, $hasta) as $v) {
            match ($v->getEstado()) {
                EstadoVenta::CONFIRMADA => $confirmadas[] = $v,
                EstadoVenta::RECHAZADA => $otras['RECHAZADA'] = self::sumar($otras['RECHAZADA'], $v),
                EstadoVenta::COMPENSADA => $otras['COMPENSADA'] = self::sumar($otras['COMPENSADA'], $v),
                default => $otras['EN_PROCESO'] = self::sumar($otras['EN_PROCESO'], $v),
            };
        }

        $total = 0.0;
        $porForma = [];
        foreach (FormaPago::cases() as $f) $porForma[$f->value] = ['forma' => $f->value, 'cantidad' => 0, 'total' => 0.0];
        $efectivo = $qr = $recibido = $cambio = $sinRegistrar = 0.0;
        $movimientosQr = [];
        $productos = [];
        $porHora = [];

        foreach ($confirmadas as $v) {
            $t = $v->getTotal();
            $total += $t;
            $forma = $v->getFormaPago()->value;
            $porForma[$forma]['cantidad']++;
            $porForma[$forma]['total'] += $t;
            if ($v->getPagos() === []) $sinRegistrar += $t;

            foreach ($v->getPagos() as $p) {
                if ($p->medio === MedioPago::EFECTIVO) {
                    $efectivo += $p->monto;
                    $recibido += $p->montoRecibido;
                    $cambio += $p->cambio();
                } else {
                    $qr += $p->monto;
                    $movimientosQr[] = ['numeroTicket' => $v->getNumeroTicket(), 'referencia' => $p->referencia, 'monto' => $p->monto];
                }
            }

            foreach ($v->getItems() as $it) {
                $id = $it->getProductoId();
                $productos[$id] ??= ['productoId' => $id, 'descripcion' => $it->getDescripcion(), 'cantidad' => 0, 'total' => 0.0];
                $productos[$id]['cantidad'] += $it->getCantidad();
                $productos[$id]['total'] += $it->getSubtotal();
            }

            $hora = (int) $v->getFechaEmision()->setTimezone($this->zona)->format('G');
            $porHora[$hora] ??= ['hora' => $hora, 'cantidad' => 0, 'total' => 0.0];
            $porHora[$hora]['cantidad']++;
            $porHora[$hora]['total'] += $t;
        }

        usort($productos, fn($a, $b) => $b['cantidad'] <=> $a['cantidad']);
        ksort($porHora);
        $n = count($confirmadas);
        $r2 = fn(float $x) => round($x, 2);

        return [
            'fecha' => $fecha,
            'zonaHoraria' => $this->zona->getName(),
            'ventasConfirmadas' => $n,
            'totalRecaudado' => $r2($total),
            'ticketPromedio' => $n > 0 ? $r2($total / $n) : 0.0,
            'totalEfectivo' => $r2($efectivo),
            'totalQr' => $r2($qr),
            'totalSinFormaPago' => $r2($sinRegistrar),
            'efectivoRecibido' => $r2($recibido),
            'cambioEntregado' => $r2($cambio),
            // Lo que debe quedar en el cajón: lo recibido menos el cambio devuelto.
            'efectivoEnCaja' => $r2($recibido - $cambio),
            'porFormaPago' => array_values(array_map(fn($f) => [...$f, 'total' => $r2($f['total'])], $porForma)),
            'movimientosQr' => $movimientosQr,
            'rechazadas' => ['cantidad' => $otras['RECHAZADA'][0], 'total' => $r2($otras['RECHAZADA'][1])],
            'compensadas' => ['cantidad' => $otras['COMPENSADA'][0], 'total' => $r2($otras['COMPENSADA'][1])],
            'enProceso' => ['cantidad' => $otras['EN_PROCESO'][0], 'total' => $r2($otras['EN_PROCESO'][1])],
            'productosMasVendidos' => array_map(fn($p) => [...$p, 'total' => $r2($p['total'])], array_slice($productos, 0, 10)),
            'ventasPorHora' => array_values(array_map(fn($h) => [...$h, 'total' => $r2($h['total'])], $porHora)),
        ];
    }

    private static function sumar(array $acumulado, Venta $v): array
    {
        return [$acumulado[0] + 1, $acumulado[1] + $v->getTotal()];
    }
}
