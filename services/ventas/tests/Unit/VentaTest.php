<?php

namespace Tests\Unit;

use App\Domain\Entities\EstadoVenta;
use App\Domain\Entities\ItemVenta;
use App\Domain\Entities\Venta;
use App\Domain\Exceptions\TransicionInvalidaException;
use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;

final class VentaTest extends TestCase
{
    private function nueva(float $total = 5.0): Venta
    {
        return Venta::registrar(
            id: 'v-1',
            idempotencyKey: 'k-1',
            numeroTicket: 'TK-1',
            fecha: new \DateTimeImmutable('2026-11-10T10:00:00Z'),
            items: [new ItemVenta('paracetamol', 'Paracetamol 500mg', 2, 2.50)],
            receta: null,
            totalDeclarado: $total,
            eventId: 'evt-1'
        );
    }

    #[Test]
    public function nace_sincronizando_y_anuncia_venta_iniciada(): void
    {
        $venta = $this->nueva();
        $this->assertSame(EstadoVenta::SINCRONIZANDO, $venta->getEstado());

        $eventos = $venta->extraerEventos();
        $this->assertCount(1, $eventos);
        $this->assertSame('venta.iniciada', $eventos[0]->routingKey);
        $cuerpo = $eventos[0]->cuerpo();
        $this->assertSame('evt-1', $cuerpo['eventId']);
        $this->assertSame([['productoId' => 'paracetamol', 'cantidad' => 2, 'precioUnitario' => 2.5]], $cuerpo['items']);
        $this->assertSame([], $venta->extraerEventos(), 'extraer vacía la lista de pendientes');
    }

    #[Test]
    public function rechaza_un_total_que_no_cuadra_con_los_items(): void
    {
        $this->expectException(\InvalidArgumentException::class);
        $this->expectExceptionMessageMatches('/no coincide/');
        $this->nueva(total: 1.00);
    }

    #[Test]
    public function confirmar_es_idempotente(): void
    {
        $venta = $this->nueva();
        $venta->extraerEventos();
        $ahora = new \DateTimeImmutable();

        $this->assertTrue($venta->confirmar('e2', $ahora));
        $this->assertFalse($venta->confirmar('e3', $ahora));
        $this->assertCount(1, $venta->extraerEventos());
        $this->assertSame(EstadoVenta::CONFIRMADA, $venta->getEstado());
    }

    #[Test]
    public function compensar_guarda_el_motivo_y_es_idempotente(): void
    {
        $venta = $this->nueva();
        $ahora = new \DateTimeImmutable();

        $this->assertTrue($venta->compensar('HTTP_503 del proveedor', 'e2', $ahora));
        $this->assertFalse($venta->compensar('otra vez', 'e3', $ahora));
        $this->assertSame(EstadoVenta::COMPENSADA, $venta->getEstado());
        $this->assertSame('HTTP_503 del proveedor', $venta->getMotivo());
    }

    #[Test]
    public function una_venta_compensada_no_puede_confirmarse_despues(): void
    {
        $venta = $this->nueva();
        $venta->compensar('fallo', 'e2', new \DateTimeImmutable());

        $this->expectException(TransicionInvalidaException::class);
        $venta->confirmar('e3', new \DateTimeImmutable());
    }

    #[Test]
    public function una_venta_confirmada_no_puede_rechazarse(): void
    {
        $venta = $this->nueva();
        $venta->confirmar('e2', new \DateTimeImmutable());

        $this->expectException(TransicionInvalidaException::class);
        $venta->rechazar('tarde', 'e3', new \DateTimeImmutable());
    }

    #[Test]
    public function no_admite_ventas_sin_items(): void
    {
        $this->expectException(\InvalidArgumentException::class);
        Venta::registrar('v', 'k', 'TK', new \DateTimeImmutable(), [], null, 0.0, 'e');
    }
}
