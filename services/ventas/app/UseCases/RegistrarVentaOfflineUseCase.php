<?php

namespace App\UseCases;

use App\Domain\Entities\EstadoVenta;
use App\Domain\Entities\ItemVenta;
use App\Domain\Entities\RecetaMedica;
use App\Domain\Entities\Venta;
use App\Domain\Repositories\TransactionalOutboxInterface;
use App\Domain\Repositories\VentaRepositoryInterface;
use App\Presenters\VentaDTO;
use App\Presenters\VentaPresenter;
use Ramsey\Uuid\Uuid;

class RegistrarVentaOfflineUseCase
{
    public function __construct(
        private readonly VentaRepositoryInterface $ventaRepository,
        private readonly TransactionalOutboxInterface $outbox,
        private readonly VentaPresenter $presenter
    ) {}

    public function execute(
        string $idempotencyKey,
        array $itemsRaw,
        float $total,
        ?string $recetaUrl = null,
        ?string $medicoMatricula = null
    ): VentaDTO {
        // Verificar si la venta ya fue registrada previamente (idempotencia)
        $existente = $this->ventaRepository->findByIdempotencyKey($idempotencyKey);
        if ($existente !== null) {
            return $this->presenter->present($existente);
        }

        $items = [];
        foreach ($itemsRaw as $i) {
            $items[] = new ItemVenta(
                productoId: $i['productoId'],
                descripcion: $i['descripcion'],
                cantidad: (int)$i['cantidad'],
                precioUnitario: (float)$i['precioUnitario']
            );
        }

        $receta = null;
        if ($recetaUrl !== null || $medicoMatricula !== null) {
            $receta = new RecetaMedica(
                requerida: true,
                medicoMatricula: $medicoMatricula,
                recetaUrl: $recetaUrl
            );
        }

        $ventaId = Uuid::uuid4()->toString();
        $numeroTicket = 'TK-' . strtoupper(substr(Uuid::uuid4()->toString(), 0, 8));

        $venta = new Venta(
            id: $ventaId,
            idempotencyKey: $idempotencyKey,
            numeroTicket: $numeroTicket,
            fechaEmision: new \DateTimeImmutable(),
            estado: EstadoVenta::SINCRONIZANDO,
            items: $items,
            recetaMedica: $receta,
            totalForzado: $total
        );

        // Guardar documento cerrado en MongoDB
        $this->ventaRepository->save($venta);

        // Transactional Outbox: registrar evento VentaIniciadaEvent para el broker RabbitMQ
        $this->outbox->recordEvent(
            eventType: 'VentaIniciadaEvent',
            aggregateId: $ventaId,
            payload: [
                'eventId' => Uuid::uuid4()->toString(),
                'timestamp' => (new \DateTimeImmutable())->format(\DateTimeInterface::ATOM),
                'ventaId' => $ventaId,
                'idempotencyKey' => $idempotencyKey,
                'total' => $venta->getTotal(),
                'items' => array_map(fn($it) => [
                    'productoId' => $it->getProductoId(),
                    'cantidad' => $it->getCantidad(),
                    'precioUnitario' => $it->getPrecioUnitario()
                ], $items)
            ]
        );

        return $this->presenter->present($venta);
    }
}
