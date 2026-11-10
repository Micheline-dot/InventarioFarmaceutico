<?php

namespace Tests\Unit;

use App\Infrastructure\Messaging\ManejadorComandosSaga;
use App\Presenters\VentaPresenter;
use App\UseCases\CompensarVentaUseCase;
use App\UseCases\ConfirmarVentaUseCase;
use App\UseCases\PublicarEventosPendientesUseCase;
use App\UseCases\RechazarVentaUseCase;
use App\UseCases\RegistrarVentaOfflineUseCase;
use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;
use Tests\Support\EventBusEspia;
use Tests\Support\VentaRepositoryEnMemoria;

/**
 * El papel de Ventas en la saga, de punta a punta, sin MongoDB ni RabbitMQ:
 * registrar → outbox → relay → comando del orquestador → estado final.
 */
final class SagaVentaUseCasesTest extends TestCase
{
    private VentaRepositoryEnMemoria $repo;
    private EventBusEspia $bus;
    private RegistrarVentaOfflineUseCase $registrar;
    private PublicarEventosPendientesUseCase $relay;
    private ManejadorComandosSaga $manejador;

    private const ITEMS = [
        ['productoId' => 'c2eebc99-9c0b-4ef8-bb6d-6bb9bd380a33', 'descripcion' => 'Paracetamol 500mg', 'cantidad' => 2, 'precioUnitario' => 2.5],
    ];

    protected function setUp(): void
    {
        $this->repo = new VentaRepositoryEnMemoria();
        $this->bus = new EventBusEspia();
        $presenter = new VentaPresenter();
        $this->registrar = new RegistrarVentaOfflineUseCase($this->repo, $presenter);
        $this->relay = new PublicarEventosPendientesUseCase($this->repo, $this->bus);
        $this->manejador = new ManejadorComandosSaga(
            new ConfirmarVentaUseCase($this->repo, $presenter),
            new CompensarVentaUseCase($this->repo, $presenter),
            new RechazarVentaUseCase($this->repo, $presenter)
        );
    }

    #[Test]
    public function registrar_guarda_la_venta_y_su_evento_en_una_sola_escritura(): void
    {
        $dto = $this->registrar->execute('idem-1', self::ITEMS, 5.0);

        $this->assertSame('SINCRONIZANDO', $dto->estado);
        $this->assertSame(1, $this->repo->escrituras);
        $this->assertSame(['venta.iniciada'], $this->repo->routingKeys());
    }

    #[Test]
    public function reintentar_con_la_misma_idempotency_key_no_duplica_la_venta(): void
    {
        $primera = $this->registrar->execute('idem-1', self::ITEMS, 5.0);
        $segunda = $this->registrar->execute('idem-1', self::ITEMS, 5.0);

        $this->assertSame($primera->id, $segunda->id);
        $this->assertCount(1, $this->repo->ventas);
        $this->assertCount(1, $this->repo->outbox);
    }

    #[Test]
    public function dos_reintentos_en_carrera_reciben_la_venta_ganadora_en_vez_de_un_error(): void
    {
        // La primera petición ya escribió la venta, pero la segunda consultó
        // antes de verla: simulamos ese instante ocultando la venta en la consulta.
        $ganadora = $this->registrar->execute('idem-carrera', self::ITEMS, 5.0);

        $repoCiego = new class($this->repo) implements \App\Domain\Repositories\VentaRepositoryInterface {
            private int $consultas = 0;
            public function __construct(private VentaRepositoryEnMemoria $real) {}
            public function save(\App\Domain\Entities\Venta $v): void { $this->real->save($v); }
            public function findById(string $id): ?\App\Domain\Entities\Venta { return $this->real->findById($id); }
            public function findByIdempotencyKey(string $k): ?\App\Domain\Entities\Venta
            {
                return $this->consultas++ === 0 ? null : $this->real->findByIdempotencyKey($k);
            }
            public function findAll(): array { return $this->real->findAll(); }
            public function findByDateRange(\DateTimeInterface $a, \DateTimeInterface $b): array { return []; }
        };

        $dto = (new RegistrarVentaOfflineUseCase($repoCiego, new VentaPresenter()))
            ->execute('idem-carrera', self::ITEMS, 5.0);

        $this->assertSame($ganadora->id, $dto->id);
        $this->assertCount(1, $this->repo->ventas);
    }

    #[Test]
    public function el_relay_publica_venta_iniciada_con_el_eventId_como_messageId(): void
    {
        $dto = $this->registrar->execute('idem-1', self::ITEMS, 5.0);

        $this->assertSame(1, $this->relay->execute());
        $this->assertSame(0, $this->relay->execute(), 'un evento publicado no se republica');

        $publicado = $this->bus->publicados[0];
        $this->assertSame('venta.iniciada', $publicado['routingKey']);
        $this->assertSame($dto->id, $publicado['cuerpo']['ventaId']);
        $this->assertSame($publicado['cuerpo']['eventId'], $publicado['messageId']);
    }

    #[Test]
    public function si_el_broker_cae_el_evento_queda_pendiente_y_se_reintenta(): void
    {
        $this->registrar->execute('idem-1', self::ITEMS, 5.0);
        $this->bus->fallarDesde = 0;

        $this->assertSame(0, $this->relay->execute());
        $this->assertCount(1, $this->repo->pendientes(10));

        $this->bus->fallarDesde = PHP_INT_MAX;
        $this->assertSame(1, $this->relay->execute());
        $this->assertCount(0, $this->repo->pendientes(10));
    }

    #[Test]
    public function saga_confirmar_venta_la_deja_confirmada_y_anuncia_venta_confirmada(): void
    {
        $dto = $this->registrar->execute('idem-1', self::ITEMS, 5.0);

        $resultado = $this->manejador->manejar('saga.confirmar.venta', ['ventaId' => $dto->id]);

        $this->assertStringContainsString('CONFIRMADA', $resultado);
        $this->assertSame(['venta.iniciada', 'venta.confirmada'], $this->repo->routingKeys());
    }

    #[Test]
    public function un_comando_reentregado_no_genera_un_segundo_evento(): void
    {
        $dto = $this->registrar->execute('idem-1', self::ITEMS, 5.0);

        $this->manejador->manejar('saga.compensar.venta', ['ventaId' => $dto->id, 'motivo' => 'HTTP_503']);
        $this->manejador->manejar('saga.compensar.venta', ['ventaId' => $dto->id, 'motivo' => 'HTTP_503']);

        $this->assertSame(['venta.iniciada', 'venta.compensada'], $this->repo->routingKeys());
        $this->assertSame('HTTP_503', $this->repo->findById($dto->id)->getMotivo());
    }

    #[Test]
    public function saga_rechazar_venta_la_deja_rechazada_con_el_motivo(): void
    {
        $dto = $this->registrar->execute('idem-1', self::ITEMS, 5.0);

        $this->manejador->manejar('saga.rechazar.venta', ['ventaId' => $dto->id, 'motivo' => 'STOCK_INSUFICIENTE']);

        $venta = $this->repo->findById($dto->id);
        $this->assertSame('RECHAZADA', $venta->getEstado()->value);
        $this->assertSame('STOCK_INSUFICIENTE', $venta->getMotivo());
    }

    #[Test]
    public function errores_de_negocio_se_descartan_sin_romper_el_worker(): void
    {
        $this->assertStringStartsWith('descartado', $this->manejador->manejar('saga.confirmar.venta', ['ventaId' => 'no-existe']));
        $this->assertStringStartsWith('descartado', $this->manejador->manejar('saga.confirmar.venta', []));

        $dto = $this->registrar->execute('idem-1', self::ITEMS, 5.0);
        $this->manejador->manejar('saga.compensar.venta', ['ventaId' => $dto->id]);
        // Confirmar una venta compensada es una transición inválida: se descarta.
        $this->assertStringStartsWith('descartado', $this->manejador->manejar('saga.confirmar.venta', ['ventaId' => $dto->id]));
    }
}
