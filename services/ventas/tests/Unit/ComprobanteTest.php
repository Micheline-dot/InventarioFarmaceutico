<?php

namespace Tests\Unit;

use App\Domain\Exceptions\ComprobanteNoDisponibleException;
use App\Domain\Services\NumeroALetras;
use App\Infrastructure\Http\GraphQL\VentasGraphQLController;
use App\Presenters\VentaPresenter;
use App\UseCases\CompensarVentaUseCase;
use App\UseCases\ConfirmarVentaUseCase;
use App\UseCases\ConsultarVentasUseCase;
use App\UseCases\GenerarComprobanteUseCase;
use App\UseCases\ObtenerReporteVentasUseCase;
use App\UseCases\RegistrarVentaOfflineUseCase;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;
use Tests\Support\VentaRepositoryEnMemoria;

/** Comprobante académico de venta y literal del importe. */
final class ComprobanteTest extends TestCase
{
    private VentaRepositoryEnMemoria $repo;
    private RegistrarVentaOfflineUseCase $registrar;
    private ConfirmarVentaUseCase $confirmar;
    private GenerarComprobanteUseCase $comprobante;

    protected function setUp(): void
    {
        $this->repo = new VentaRepositoryEnMemoria();
        $p = new VentaPresenter();
        $this->registrar = new RegistrarVentaOfflineUseCase($this->repo, $p);
        $this->confirmar = new ConfirmarVentaUseCase($this->repo, $p);
        $this->comprobante = new GenerarComprobanteUseCase($this->repo);
    }

    public static function importes(): array
    {
        return [
            [0, 'CERO 00/100 BOLIVIANOS'],
            [1, 'UNO 00/100 BOLIVIANOS'],
            [16.5, 'DIECISÉIS 50/100 BOLIVIANOS'],
            [21, 'VEINTIUNO 00/100 BOLIVIANOS'],
            [45.05, 'CUARENTA Y CINCO 05/100 BOLIVIANOS'],
            [100, 'CIEN 00/100 BOLIVIANOS'],
            [125.5, 'CIENTO VEINTICINCO 50/100 BOLIVIANOS'],
            [1000, 'MIL 00/100 BOLIVIANOS'],
            [21000, 'VEINTIÚN MIL 00/100 BOLIVIANOS'],
            [31500.99, 'TREINTA Y UN MIL QUINIENTOS 99/100 BOLIVIANOS'],
            [1000000, 'UN MILLÓN 00/100 BOLIVIANOS'],
            [2345678.9, 'DOS MILLONES TRESCIENTOS CUARENTA Y CINCO MIL SEISCIENTOS SETENTA Y OCHO 90/100 BOLIVIANOS'],
        ];
    }

    #[Test]
    #[DataProvider('importes')]
    public function convierte_el_importe_a_letras(float $monto, string $esperado): void
    {
        $this->assertSame($esperado, NumeroALetras::importe($monto));
    }

    private function ventaConfirmada(): string
    {
        $dto = $this->registrar->execute('idem-comp', [
            ['productoId' => 'p1', 'descripcion' => 'Paracetamol 500mg', 'cantidad' => 3, 'precioUnitario' => 2.5],
            ['productoId' => 'p2', 'descripcion' => 'Ibuprofeno 600mg', 'cantidad' => 2, 'precioUnitario' => 15],
        ], 37.5);
        $this->confirmar->execute($dto->id);
        return $dto->id;
    }

    #[Test]
    public function genera_el_comprobante_de_una_venta_confirmada_con_iva_incluido_y_total_en_letras(): void
    {
        $c = $this->comprobante->execute($this->ventaConfirmada());

        $this->assertStringStartsWith('CV-', $c->numero);
        $this->assertSame(37.5, $c->total);
        $this->assertSame(4.31, $c->iva);            // 37.50 × 13/113
        $this->assertSame(33.19, $c->subtotalSinIva);
        $this->assertSame('SON: TREINTA Y SIETE 50/100 BOLIVIANOS', $c->totalLiteral);
        $this->assertCount(2, $c->items);
        $this->assertSame(30.0, (float) $c->items[1]['subtotal']);
        $this->assertMatchesRegularExpression('/^[0-9A-F]{2}(-[0-9A-F]{2}){4}$/', $c->codigoControl);
        $this->assertStringContainsString('sin validez fiscal', $c->leyenda);
    }

    #[Test]
    public function es_determinista_el_mismo_comprobante_da_el_mismo_codigo(): void
    {
        $id = $this->ventaConfirmada();
        $this->assertSame($this->comprobante->execute($id)->codigoControl, $this->comprobante->execute($id)->codigoControl);
    }

    #[Test]
    public function una_venta_que_no_esta_confirmada_no_tiene_comprobante(): void
    {
        $dto = $this->registrar->execute('idem-pend', [
            ['productoId' => 'p1', 'descripcion' => 'Paracetamol', 'cantidad' => 1, 'precioUnitario' => 2.5],
        ], 2.5);
        $this->expectException(ComprobanteNoDisponibleException::class);
        $this->expectExceptionMessageMatches('/SINCRONIZANDO.*solo una venta CONFIRMADA/');
        $this->comprobante->execute($dto->id);
    }

    #[Test]
    public function el_subgrafo_expone_comprobanteVenta_y_explica_por_que_no_hay_comprobante(): void
    {
        $p = new VentaPresenter();
        $controller = new VentasGraphQLController(
            $this->registrar, $this->confirmar, new CompensarVentaUseCase($this->repo, $p),
            new ObtenerReporteVentasUseCase($this->repo), new ConsultarVentasUseCase($this->repo, $p), $this->comprobante
        );
        $id = $this->ventaConfirmada();
        $r = $controller->handle('query($v: ID!) { comprobanteVenta(ventaId: $v) { numero total totalLiteral items { producto { id } subtotal } } }', ['v' => $id]);
        $this->assertArrayNotHasKey('errors', $r);
        $this->assertSame('p1', $r['data']['comprobanteVenta']['items'][0]['producto']['id']);

        $pendiente = $this->registrar->execute('idem-x', [
            ['productoId' => 'p1', 'descripcion' => 'X', 'cantidad' => 1, 'precioUnitario' => 1],
        ], 1.0);
        $r = $controller->handle('query($v: ID!) { comprobanteVenta(ventaId: $v) { numero } }', ['v' => $pendiente->id]);
        $this->assertStringContainsString('solo una venta CONFIRMADA', $r['errors'][0]['message']);
    }
}
