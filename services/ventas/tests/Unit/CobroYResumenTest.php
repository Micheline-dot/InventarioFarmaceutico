<?php

namespace Tests\Unit;

use App\Domain\Entities\FormaPago;
use App\Domain\Entities\MedioPago;
use App\Domain\Entities\Pago;
use App\Infrastructure\Http\GraphQL\VentasGraphQLController;
use App\Presenters\VentaPresenter;
use App\UseCases\CompensarVentaUseCase;
use App\UseCases\ConfirmarVentaUseCase;
use App\UseCases\ConsultarVentasUseCase;
use App\UseCases\GenerarComprobanteUseCase;
use App\UseCases\ObtenerReporteVentasUseCase;
use App\UseCases\RechazarVentaUseCase;
use App\UseCases\RegistrarVentaOfflineUseCase;
use App\UseCases\ResumenDelDiaUseCase;
use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;
use Tests\Support\VentaRepositoryEnMemoria;

/** Cobro en efectivo, QR o mixto (sin integración bancaria) y cierre de caja del día. */
final class CobroYResumenTest extends TestCase
{
    private VentaRepositoryEnMemoria $repo;
    private RegistrarVentaOfflineUseCase $registrar;
    private ConfirmarVentaUseCase $confirmar;

    private const ITEMS = [
        ['productoId' => 'p1', 'descripcion' => 'Paracetamol 500mg', 'cantidad' => 3, 'precioUnitario' => 2.5],
        ['productoId' => 'p2', 'descripcion' => 'Ibuprofeno 600mg', 'cantidad' => 2, 'precioUnitario' => 15],
    ]; // total 37.50

    protected function setUp(): void
    {
        $this->repo = new VentaRepositoryEnMemoria();
        $p = new VentaPresenter();
        $this->registrar = new RegistrarVentaOfflineUseCase($this->repo, $p);
        $this->confirmar = new ConfirmarVentaUseCase($this->repo, $p);
    }

    private function vender(string $clave, array $pagos, bool $confirmar = true): string
    {
        $dto = $this->registrar->execute($clave, self::ITEMS, 37.5, pagosRaw: $pagos);
        if ($confirmar) $this->confirmar->execute($dto->id);
        return $dto->id;
    }

    // ── Cobro ───────────────────────────────────────────────────────────

    #[Test]
    public function efectivo_calcula_el_cambio(): void
    {
        $dto = $this->registrar->execute('e1', self::ITEMS, 37.5, pagosRaw: [['medio' => 'EFECTIVO', 'monto' => 37.5, 'montoRecibido' => 50]]);
        $this->assertSame('EFECTIVO', $dto->formaPago);
        $this->assertSame(12.5, $dto->cambio);
        $this->assertSame(50.0, $dto->pagos[0]['montoRecibido']);
    }

    #[Test]
    public function qr_guarda_la_referencia_y_no_tiene_cambio(): void
    {
        $dto = $this->registrar->execute('q1', self::ITEMS, 37.5, pagosRaw: [['medio' => 'qr', 'monto' => 37.5, 'referencia' => ' TRX-889122 ']]);
        $this->assertSame('QR', $dto->formaPago);
        $this->assertSame('TRX-889122', $dto->pagos[0]['referencia']);
        $this->assertSame(0.0, $dto->cambio);
        $this->assertNull($dto->pagos[0]['cambio']);
    }

    #[Test]
    public function mixto_reparte_el_total_entre_efectivo_y_qr(): void
    {
        $dto = $this->registrar->execute('m1', self::ITEMS, 37.5, pagosRaw: [
            ['medio' => 'QR', 'monto' => 20, 'referencia' => 'QR-0001'],
            ['medio' => 'EFECTIVO', 'monto' => 17.5, 'montoRecibido' => 20],
        ]);
        $this->assertSame('MIXTO', $dto->formaPago);
        $this->assertSame(2.5, $dto->cambio);
    }

    #[Test]
    public function rechaza_pagos_que_no_cuadran_con_el_total(): void
    {
        $this->expectException(\InvalidArgumentException::class);
        $this->expectExceptionMessage('Los pagos suman Bs 30.00 pero el total de la venta es Bs 37.50');
        $this->registrar->execute('x1', self::ITEMS, 37.5, pagosRaw: [['medio' => 'EFECTIVO', 'monto' => 30, 'montoRecibido' => 30]]);
    }

    #[Test]
    public function rechaza_efectivo_insuficiente_qr_sin_referencia_medio_repetido_o_desconocido(): void
    {
        $casos = [
            [[['medio' => 'EFECTIVO', 'monto' => 37.5, 'montoRecibido' => 20]], 'no cubre'],
            [[['medio' => 'QR', 'monto' => 37.5]], 'referencia'],
            [[['medio' => 'QR', 'monto' => 20, 'referencia' => 'AAAA'], ['medio' => 'QR', 'monto' => 17.5, 'referencia' => 'BBBB']], 'una sola vez'],
            [[['medio' => 'TARJETA', 'monto' => 37.5]], 'desconocido'],
            [[['medio' => 'EFECTIVO', 'monto' => 0]], 'mayor a 0'],
        ];
        foreach ($casos as $i => [$pagos, $mensaje]) {
            try {
                $this->registrar->execute("inv-{$i}", self::ITEMS, 37.5, pagosRaw: $pagos);
                $this->fail("El caso {$i} debió rechazarse");
            } catch (\InvalidArgumentException $e) {
                $this->assertStringContainsString($mensaje, $e->getMessage());
            }
        }
        $this->assertSame([], $this->repo->findAll(), 'ninguna venta inválida debe guardarse');
    }

    #[Test]
    public function una_venta_sin_pagos_queda_como_no_registrado(): void
    {
        $dto = $this->registrar->execute('legacy', self::ITEMS, 37.5);
        $this->assertSame(FormaPago::NO_REGISTRADO->value, $dto->formaPago);
        $this->assertSame([], $dto->pagos);
    }

    #[Test]
    public function el_comprobante_muestra_la_forma_de_pago_y_el_cambio(): void
    {
        $id = $this->vender('c1', [['medio' => 'EFECTIVO', 'monto' => 37.5, 'montoRecibido' => 40]]);
        $c = (new GenerarComprobanteUseCase($this->repo))->execute($id);
        $this->assertSame('EFECTIVO', $c->formaPago);
        $this->assertSame(2.5, $c->cambio);
    }

    #[Test]
    public function pago_valida_el_conjunto_directamente(): void
    {
        $pagos = [new Pago(MedioPago::EFECTIVO, 10, 10), new Pago(MedioPago::QR, 5, null, 'REF1')];
        Pago::validarConjunto($pagos, 15.0);
        $this->assertSame(FormaPago::MIXTO, Pago::formaDe($pagos));
    }

    // ── Resumen del día ─────────────────────────────────────────────────

    private function resumen(): ResumenDelDiaUseCase
    {
        return new ResumenDelDiaUseCase($this->repo);
    }

    #[Test]
    public function el_resumen_cuadra_la_caja_por_forma_de_pago(): void
    {
        $this->vender('r1', [['medio' => 'EFECTIVO', 'monto' => 37.5, 'montoRecibido' => 50]]);           // cambio 12.50
        $this->vender('r2', [['medio' => 'QR', 'monto' => 37.5, 'referencia' => 'TRX-1']]);
        $this->vender('r3', [['medio' => 'QR', 'monto' => 17.5, 'referencia' => 'TRX-2'], ['medio' => 'EFECTIVO', 'monto' => 20, 'montoRecibido' => 20]]);
        $this->vender('r4', [['medio' => 'EFECTIVO', 'monto' => 37.5]], confirmar: false);                 // en proceso
        $rechazada = $this->vender('r5', [['medio' => 'EFECTIVO', 'monto' => 37.5]], confirmar: false);
        (new RechazarVentaUseCase($this->repo, new VentaPresenter()))->execute($rechazada, 'STOCK_INSUFICIENTE');

        $r = $this->resumen()->execute();

        $this->assertSame(3, $r['ventasConfirmadas']);
        $this->assertSame(112.5, $r['totalRecaudado']);
        $this->assertSame(37.5, $r['ticketPromedio']);
        $this->assertSame(57.5, $r['totalEfectivo']);      // 37.50 + 20
        $this->assertSame(55.0, $r['totalQr']);            // 37.50 + 17.50
        $this->assertSame(70.0, $r['efectivoRecibido']);   // 50 + 20
        $this->assertSame(12.5, $r['cambioEntregado']);
        $this->assertSame(57.5, $r['efectivoEnCaja']);
        $formas = array_column($r['porFormaPago'], 'cantidad', 'forma');
        $this->assertSame(['EFECTIVO' => 1, 'QR' => 1, 'MIXTO' => 1, 'NO_REGISTRADO' => 0], $formas);
        $this->assertSame(['TRX-1', 'TRX-2'], array_column($r['movimientosQr'], 'referencia'));
        $this->assertSame(1, $r['rechazadas']['cantidad']);
        $this->assertSame(1, $r['enProceso']['cantidad']);
        $this->assertSame('p1', $r['productosMasVendidos'][0]['productoId']); // 9 unidades vs 6
        $this->assertSame(9, $r['productosMasVendidos'][0]['cantidad']);
        $this->assertSame(3, array_sum(array_column($r['ventasPorHora'], 'cantidad')));
    }

    #[Test]
    public function el_resumen_es_por_dia_calendario_y_valida_la_fecha(): void
    {
        $this->vender('h1', [['medio' => 'EFECTIVO', 'monto' => 37.5]]);
        $this->assertSame(0, $this->resumen()->execute('2020-01-01')['ventasConfirmadas']);

        $this->expectException(\InvalidArgumentException::class);
        $this->resumen()->execute('2026-02-30');
    }

    #[Test]
    public function el_subgrafo_expone_el_cobro_y_el_resumen(): void
    {
        $p = new VentaPresenter();
        $controller = new VentasGraphQLController(
            $this->registrar, $this->confirmar, new CompensarVentaUseCase($this->repo, $p),
            new ObtenerReporteVentasUseCase($this->repo), new ConsultarVentasUseCase($this->repo, $p),
            new GenerarComprobanteUseCase($this->repo), $this->resumen()
        );
        $r = $controller->handle('mutation($p: [PagoInput!]) {
            registrarVentaOffline(idempotencyKey: "g1", total: 37.5, pagos: $p,
              items: [{ productoId: "p1", descripcion: "Paracetamol 500mg", cantidad: 3, precioUnitario: 2.5 },
                      { productoId: "p2", descripcion: "Ibuprofeno 600mg", cantidad: 2, precioUnitario: 15 }])
            { formaPago cambio pagos { medio monto montoRecibido cambio referencia } } }',
            ['p' => [['medio' => 'EFECTIVO', 'monto' => 37.5, 'montoRecibido' => 100]]]);
        $this->assertArrayNotHasKey('errors', $r);
        $this->assertSame('EFECTIVO', $r['data']['registrarVentaOffline']['formaPago']);
        $this->assertEquals(62.5, $r['data']['registrarVentaOffline']['cambio']);

        $r = $controller->handle('{ resumenDelDia { fecha ventasConfirmadas enProceso { cantidad } porFormaPago { forma cantidad } } }');
        $this->assertArrayNotHasKey('errors', $r);
        $this->assertSame(1, $r['data']['resumenDelDia']['enProceso']['cantidad']);

        $r = $controller->handle('mutation { registrarVentaOffline(idempotencyKey: "g2", total: 7.5, pagos: [{ medio: "QR", monto: 7.5 }],
            items: [{ productoId: "p1", descripcion: "X", cantidad: 3, precioUnitario: 2.5 }]) { id } }');
        $this->assertStringContainsString('referencia', $r['errors'][0]['message']);
    }
}
