<?php

require_once __DIR__ . '/../vendor/autoload.php';

use App\Infrastructure\Http\GraphQL\VentasGraphQLController;
use App\Infrastructure\Persistence\Mongo\MongoVentaRepository;
use App\Presenters\VentaPresenter;
use App\UseCases\CompensarVentaUseCase;
use App\UseCases\ConfirmarVentaUseCase;
use App\UseCases\ObtenerReporteVentasUseCase;
use App\UseCases\RegistrarVentaOfflineUseCase;

header('Content-Type: application/json');

$repo = new MongoVentaRepository();
$presenter = new VentaPresenter();

$registrarUC = new RegistrarVentaOfflineUseCase($repo, $repo, $presenter);
$confirmarUC = new ConfirmarVentaUseCase($repo, $presenter);
$compensarUC = new CompensarVentaUseCase($repo, $repo, $presenter);
$reporteUC = new ObtenerReporteVentasUseCase($repo);

$controller = new VentasGraphQLController($registrarUC, $confirmarUC, $compensarUC, $reporteUC);

$input = json_decode(file_get_contents('php://input'), true) ?? [];
$query = $input['query'] ?? '';
$variables = $input['variables'] ?? [];

$response = $controller->handle($query, $variables);
echo json_encode($response);
