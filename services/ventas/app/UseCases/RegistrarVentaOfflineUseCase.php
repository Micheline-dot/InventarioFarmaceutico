<?php

namespace App\UseCases;

use App\Domain\Entities\ItemVenta;
use App\Domain\Entities\MedioPago;
use App\Domain\Entities\Pago;
use App\Domain\Entities\RecetaMedica;
use App\Domain\Entities\Venta;
use App\Domain\Exceptions\VentaDuplicadaException;
use App\Domain\Repositories\VentaRepositoryInterface;
use App\Presenters\VentaDTO;
use App\Presenters\VentaPresenter;
use Ramsey\Uuid\Uuid;

/**
 * CU-01: sincroniza una venta hecha offline y arranca la saga.
 *
 * Es idempotente por Idempotency-Key: el cliente offline reintenta hasta
 * recibir respuesta, y un reintento debe devolver la venta ya registrada en
 * lugar de cobrar dos veces. El índice único sobre idempotency_key en MongoDB
 * protege además contra dos reintentos simultáneos.
 */
class RegistrarVentaOfflineUseCase
{
    public function __construct(
        private readonly VentaRepositoryInterface $ventaRepository,
        private readonly VentaPresenter $presenter
    ) {}

    public function execute(
        string $idempotencyKey,
        array $itemsRaw,
        float $total,
        ?string $recetaUrl = null,
        ?string $medicoMatricula = null,
        ?array $pagosRaw = null
    ): VentaDTO {
        if (trim($idempotencyKey) === '') {
            throw new \InvalidArgumentException('La Idempotency-Key es obligatoria');
        }

        $existente = $this->ventaRepository->findByIdempotencyKey($idempotencyKey);
        if ($existente !== null) {
            return $this->presenter->present($existente);
        }

        $items = array_map(fn(array $i) => new ItemVenta(
            productoId: $i['productoId'],
            descripcion: $i['descripcion'],
            cantidad: (int)$i['cantidad'],
            precioUnitario: (float)$i['precioUnitario']
        ), $itemsRaw);

        // Cómo se cobró: EFECTIVO, QR o ambos (MIXTO). Sin integración bancaria.
        $pagos = array_map(function (array $p) {
            $medio = MedioPago::tryFrom(strtoupper(trim((string)($p['medio'] ?? ''))))
                ?? throw new \InvalidArgumentException('Medio de pago desconocido: ' . ($p['medio'] ?? '(vacío)') . ' (use EFECTIVO o QR)');
            return new Pago(
                medio: $medio,
                monto: (float)($p['monto'] ?? 0),
                montoRecibido: isset($p['montoRecibido']) ? (float)$p['montoRecibido'] : null,
                referencia: $p['referencia'] ?? null
            );
        }, $pagosRaw ?? []);

        $receta = ($recetaUrl !== null || $medicoMatricula !== null)
            ? new RecetaMedica(requerida: true, medicoMatricula: $medicoMatricula, recetaUrl: $recetaUrl)
            : null;

        $venta = Venta::registrar(
            id: Uuid::uuid4()->toString(),
            idempotencyKey: $idempotencyKey,
            numeroTicket: 'TK-' . strtoupper(substr(Uuid::uuid4()->toString(), 0, 8)),
            fecha: new \DateTimeImmutable(),
            items: $items,
            receta: $receta,
            totalDeclarado: $total,
            eventId: Uuid::uuid4()->toString(),
            pagos: $pagos
        );

        // Una sola escritura: el documento de la venta y su venta.iniciada en el outbox.
        try {
            $this->ventaRepository->save($venta);
        } catch (VentaDuplicadaException $carrera) {
            // Dos reintentos simultáneos pasaron la comprobación de arriba; el
            // índice único dejó entrar solo a uno. Se responde con esa venta.
            $ganadora = $this->ventaRepository->findByIdempotencyKey($idempotencyKey) ?? throw $carrera;
            return $this->presenter->present($ganadora);
        }

        return $this->presenter->present($venta);
    }
}
