<?php

namespace App\Infrastructure\Http\GraphQL;

use App\UseCases\CompensarVentaUseCase;
use App\UseCases\ConfirmarVentaUseCase;
use App\UseCases\ObtenerReporteVentasUseCase;
use App\UseCases\RegistrarVentaOfflineUseCase;

class VentasGraphQLController
{
    public function __construct(
        private readonly RegistrarVentaOfflineUseCase $registrarUC,
        private readonly ConfirmarVentaUseCase $confirmarUC,
        private readonly CompensarVentaUseCase $compensarUC,
        private readonly ObtenerReporteVentasUseCase $reporteUC
    ) {}

    public function handle(string $query, array $variables = []): array
    {
        // Simple GraphQL federation query / mutation router
        if (str_contains($query, 'reporteVentasSemanales')) {
            $dias = $variables['dias'] ?? 7;
            $res = $this->reporteUC->execute((int)$dias);
            return ['data' => ['reporteVentasSemanales' => $res->toArray()]];
        }

        if (str_contains($query, 'registrarVentaOffline')) {
            $res = $this->registrarUC->execute(
                idempotencyKey: $variables['idempotencyKey'],
                itemsRaw: $variables['items'],
                total: (float)$variables['total'],
                recetaUrl: $variables['recetaUrl'] ?? null
            );
            return ['data' => ['registrarVentaOffline' => $res->toArray()]];
        }

        if (str_contains($query, 'confirmarVenta')) {
            $res = $this->confirmarUC->execute($variables['ventaId']);
            return ['data' => ['confirmarVenta' => $res->toArray()]];
        }

        if (str_contains($query, 'compensarVenta')) {
            $this->compensarUC->execute($variables['ventaId'], $variables['motivo'] ?? 'Compensación');
            return ['data' => ['compensarVenta' => true]];
        }

        return ['errors' => [['message' => 'Query no soportada en el subgrafo de Ventas']]];
    }
}
