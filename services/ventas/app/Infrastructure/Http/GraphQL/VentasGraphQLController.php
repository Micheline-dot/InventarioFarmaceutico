<?php

namespace App\Infrastructure\Http\GraphQL;

use App\UseCases\CompensarVentaUseCase;
use App\UseCases\ConfirmarVentaUseCase;
use App\UseCases\ConsultarVentasUseCase;
use App\UseCases\GenerarComprobanteUseCase;
use App\UseCases\ResumenDelDiaUseCase;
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
        private readonly ConsultarVentasUseCase $consultarUC,
        private readonly ?GenerarComprobanteUseCase $comprobanteUC = null,
        private readonly ?ResumenDelDiaUseCase $resumenUC = null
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
        // Las violaciones de reglas de negocio (total que no cuadra, transición
        // inválida, venta inexistente) se devuelven con su mensaje real: el
        // cajero necesita saber por qué se rechazó el ticket. Los fallos
        // técnicos siguen saliendo como "Internal server error".
        $resultado->setErrorFormatter(static function (\GraphQL\Error\Error $error): array {
            $formateado = \GraphQL\Error\FormattedError::createFromException($error);
            $causa = $error->getPrevious();
            if ($causa instanceof \InvalidArgumentException
                || $causa instanceof \DomainException
                || $causa instanceof \App\Domain\Exceptions\VentaNoEncontradaException) {
                $formateado['message'] = $causa->getMessage();
            }
            return $formateado;
        });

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
                fn($dto) => self::aGraphQL($dto->toArray()),
                $this->consultarUC->listarTodas()
            ),

            'venta' => function ($root, array $args) {
                $dto = $this->consultarUC->obtenerPorId($args['id']);
                return $dto ? self::aGraphQL($dto->toArray()) : null;
            },

            'comprobanteVenta' => function ($root, array $args) {
                if ($this->comprobanteUC === null) {
                    throw new \DomainException('El comprobante no está disponible en este despliegue');
                }
                $comprobante = $this->comprobanteUC->execute($args['ventaId'])->toArray();
                $comprobante['items'] = array_map(self::conReferenciaProducto(...), $comprobante['items']);
                return $comprobante;
            },

            'resumenDelDia' => function ($root, array $args) {
                if ($this->resumenUC === null) {
                    throw new \DomainException('El resumen del día no está disponible en este despliegue');
                }
                $r = $this->resumenUC->execute($args['fecha'] ?? null);
                $r['productosMasVendidos'] = array_map(self::conReferenciaProducto(...), $r['productosMasVendidos']);
                return $r;
            },

            'reporteVentasSemanales' => function ($root, array $args) {
                $reporte = $this->reporteUC->execute((int)($args['dias'] ?? 7))->toArray();
                $reporte['productosMasVendidos'] = array_map(self::conReferenciaProducto(...), $reporte['productosMasVendidos']);
                return $reporte;
            },

            // --- Mutation ---
            'registrarVentaOffline' => fn($root, array $args) => self::aGraphQL($this->registrarUC->execute(
                idempotencyKey: $args['idempotencyKey'],
                itemsRaw: $args['items'],
                total: (float)$args['total'],
                recetaUrl: $args['recetaUrl'] ?? null,
                medicoMatricula: $args['medicoMatricula'] ?? null,
                pagosRaw: $args['pagos'] ?? null
            )->toArray()),

            'confirmarVenta' => fn($root, array $args) =>
                self::aGraphQL($this->confirmarUC->execute($args['ventaId'])->toArray()),

            'compensarVenta' => function ($root, array $args) {
                $this->compensarUC->execute($args['ventaId'], $args['motivo']);
                return true;
            },
        ];
    }

    /** Añade a cada ítem la referencia federada {id} que el gateway completa con Inventario. */
    private static function aGraphQL(array $venta): array
    {
        $venta['items'] = array_map(self::conReferenciaProducto(...), $venta['items'] ?? []);
        return $venta;
    }

    private static function conReferenciaProducto(array $item): array
    {
        $item['producto'] = ['id' => $item['productoId']];
        return $item;
    }
}
