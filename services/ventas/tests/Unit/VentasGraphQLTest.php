<?php

namespace Tests\Unit;

use App\Infrastructure\Http\GraphQL\VentasGraphQLController;
use App\Presenters\VentaPresenter;
use App\UseCases\CompensarVentaUseCase;
use App\UseCases\ConfirmarVentaUseCase;
use App\UseCases\ConsultarVentasUseCase;
use App\UseCases\ObtenerReporteVentasUseCase;
use App\UseCases\RegistrarVentaOfflineUseCase;
use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;
use Tests\Support\VentaRepositoryEnMemoria;

/** El subgrafo con el motor GraphQL real y el SDL publicado, sobre un repositorio en memoria. */
final class VentasGraphQLTest extends TestCase
{
    private VentasGraphQLController $controller;

    protected function setUp(): void
    {
        $repo = new VentaRepositoryEnMemoria();
        $p = new VentaPresenter();
        $this->controller = new VentasGraphQLController(
            new RegistrarVentaOfflineUseCase($repo, $p),
            new ConfirmarVentaUseCase($repo, $p),
            new CompensarVentaUseCase($repo, $p),
            new ObtenerReporteVentasUseCase($repo),
            new ConsultarVentasUseCase($repo, $p)
        );
    }

    #[Test]
    public function expone_service_sdl_con_la_referencia_federada_a_producto(): void
    {
        $r = $this->controller->handle('{ _service { sdl } }');
        $this->assertArrayNotHasKey('errors', $r);
        $this->assertStringContainsString('type Producto @key(fields: "id", resolvable: false)', $r['data']['_service']['sdl']);
    }

    #[Test]
    public function registrar_venta_devuelve_items_con_referencia_a_producto(): void
    {
        $r = $this->controller->handle(
            'mutation($k: String!, $items: [ItemVentaInput!]!) {
               registrarVentaOffline(idempotencyKey: $k, items: $items, total: 7.6) {
                 estado motivo items { producto { id } cantidad subtotal }
               }
             }',
            ['k' => 'k-1', 'items' => [['productoId' => 'p-1', 'descripcion' => 'Ibuprofeno', 'cantidad' => 2, 'precioUnitario' => 3.8]]]
        );

        $this->assertArrayNotHasKey('errors', $r, json_encode($r));
        $venta = $r['data']['registrarVentaOffline'];
        $this->assertSame('SINCRONIZANDO', $venta['estado']);
        $this->assertNull($venta['motivo']);
        $this->assertSame([['producto' => ['id' => 'p-1'], 'cantidad' => 2, 'subtotal' => 7.6]], $venta['items']);
    }

    #[Test]
    public function un_total_manipulado_devuelve_un_error_graphql(): void
    {
        $r = $this->controller->handle(
            'mutation { registrarVentaOffline(idempotencyKey: "k", items: [{productoId: "p", descripcion: "x", cantidad: 1, precioUnitario: 10}], total: 1) { id } }'
        );
        $this->assertArrayHasKey('errors', $r);
        $this->assertStringContainsString('no coincide', $r['errors'][0]['message']);
    }

    #[Test]
    public function valida_las_queries_contra_el_esquema(): void
    {
        $r = $this->controller->handle('{ ventas { campoQueNoExiste } }');
        $this->assertArrayHasKey('errors', $r);
    }
}
