<?php

declare(strict_types=1);

require_once __DIR__ . '/../vendor/autoload.php';

use App\Infrastructure\Http\GraphQL\VentasGraphQLController;
use App\Infrastructure\Persistence\Mongo\MongoVentaRepository;
use App\Presenters\VentaPresenter;
use App\UseCases\CompensarVentaUseCase;
use App\UseCases\ConfirmarVentaUseCase;
use App\UseCases\ConsultarVentasUseCase;
use App\UseCases\GenerarComprobanteUseCase;
use App\UseCases\ResumenDelDiaUseCase;
use App\UseCases\ObtenerReporteVentasUseCase;
use App\UseCases\RegistrarVentaOfflineUseCase;

$ruta = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';

// Healthcheck sin dependencias: permite que docker-compose y el gateway sepan
// si el proceso está vivo sin necesidad de que MongoDB ya esté listo.
if ($ruta === '/health') {
    header('Content-Type: application/json');
    echo json_encode(['status' => 'ok', 'service' => 'ventas']);
    exit;
}

header('Content-Type: application/json');

// Apollo Router hace POST a la raíz del routing_url configurado; se aceptan
// tanto '/' como '/graphql' para no acoplar el gateway a una ruta concreta.
if (!in_array($ruta, ['/', '/graphql'], true)) {
    http_response_code(404);
    echo json_encode(['errors' => [['message' => "Ruta no encontrada: {$ruta}"]]]);
    exit;
}

try {
    $repo = new MongoVentaRepository();
    $presenter = new VentaPresenter();

    $controller = new VentasGraphQLController(
        new RegistrarVentaOfflineUseCase($repo, $presenter),
        new ConfirmarVentaUseCase($repo, $presenter),
        new CompensarVentaUseCase($repo, $presenter),
        new ObtenerReporteVentasUseCase($repo),
        new ConsultarVentasUseCase($repo, $presenter),
        new GenerarComprobanteUseCase($repo),
        new ResumenDelDiaUseCase($repo)
    );

    $input = json_decode(file_get_contents('php://input') ?: '', true) ?? [];

    echo json_encode($controller->handle(
        query: $input['query'] ?? '',
        variables: $input['variables'] ?? [],
        operationName: $input['operationName'] ?? null
    ));
} catch (\Throwable $e) {
    // Una excepción fuera del motor GraphQL (Mongo caído, SDL ilegible) se
    // devuelve con forma de respuesta GraphQL para que el gateway la entienda.
    http_response_code(500);
    echo json_encode(['errors' => [['message' => $e->getMessage()]]]);
}
