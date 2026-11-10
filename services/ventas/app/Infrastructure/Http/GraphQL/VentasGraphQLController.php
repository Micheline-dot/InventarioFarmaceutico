<?php

namespace App\Infrastructure\Http\GraphQL;

use App\UseCases\CompensarVentaUseCase;
use App\UseCases\ConfirmarVentaUseCase;
use App\UseCases\ConsultarVentasUseCase;
use App\UseCases\ObtenerReporteVentasUseCase;
use App\UseCases\RegistrarVentaOfflineUseCase;
use GraphQL\GraphQL;

/**
 * Adaptador de entrada del subgrafo GraphQL de Ventas.
 *
 * Ejecuta las operaciones con un motor GraphQL real (webonyx/graphql-php):
 * parsea, valida contra el esquema y resuelve campo por campo. La
 * implementación anterior decidía qué ejecutar con `str_contains` sobre el
 * texto de la query, de modo que no validaba nada, ignoraba los campos
 * solicitados y no podía responder `_service`, requisito sin el cual Apollo
 * Router no puede federar este servicio.
 */
class VentasGraphQLController
{
    public function __construct(
        private readonly RegistrarVentaOfflineUseCase $registrarUC,
        private readonly ConfirmarVentaUseCase $confirmarUC,
        private readonly CompensarVentaUseCase $compensarUC,
        private readonly ObtenerReporteVentasUseCase $reporteUC,
        private readonly ConsultarVentasUseCase $consultarUC
    ) {}

    public function handle(string $query, array $variables = [], ?string $operationName = null): array
    {
        if (trim($query) === '') {
            return ['errors' => [['message' => 'La petición no incluye ninguna query GraphQL']]];
        }

        $resultado = GraphQL::executeQuery(
            schema: VentasSchemaFactory::schema(),
            source: $query,
            rootValue: $this->resolvers(),
            variableValues: $variables,
            operationName: $operationName
        );

        // Se exponen los mensajes de error porque este subgrafo solo es
        // alcanzable desde el gateway en la red interna de Docker; sin ellos,
        // depurar una composición fallida es a ciegas.
        return $resultado->toArray(\GraphQL\Error\DebugFlag::INCLUDE_DEBUG_MESSAGE);
    }

    /**
     * Mapa de resolvers de raíz. El resolver por defecto de graphql-php busca
     * la clave del campo en este array y, si es invocable, la ejecuta.
     */
    private function resolvers(): array
    {
        return [
            // --- Federation ---
            '_service' => fn() => ['sdl' => VentasSchemaFactory::sdlPublicado()],

            // --- Query ---
            'ventas' => fn() => array_map(
                fn($dto) => $dto->toArray(),
                $this->consultarUC->listarTodas()
            ),

            'venta' => function ($root, array $args) {
                $dto = $this->consultarUC->obtenerPorId($args['id']);
                return $dto?->toArray();
            },

            'reporteVentasSemanales' => fn($root, array $args) =>
                $this->reporteUC->execute((int)($args['dias'] ?? 7))->toArray(),

            // --- Mutation ---
            'registrarVentaOffline' => fn($root, array $args) => $this->registrarUC->execute(
                idempotencyKey: $args['idempotencyKey'],
                itemsRaw: $args['items'],
                total: (float)$args['total'],
                recetaUrl: $args['recetaUrl'] ?? null,
                medicoMatricula: $args['medicoMatricula'] ?? null
            )->toArray(),

            'confirmarVenta' => fn($root, array $args) =>
                $this->confirmarUC->execute($args['ventaId'])->toArray(),

            'compensarVenta' => function ($root, array $args) {
                $this->compensarUC->execute($args['ventaId'], $args['motivo']);
                return true;
            },
        ];
    }
}
