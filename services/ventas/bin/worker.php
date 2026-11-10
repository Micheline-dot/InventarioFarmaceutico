<?php

declare(strict_types=1);

/**
 * Worker de Ventas: relay del outbox + consumidor de comandos de la saga.
 *
 *   php bin/worker.php
 */

require_once __DIR__ . '/../vendor/autoload.php';

use App\Infrastructure\Messaging\ManejadorComandosSaga;
use App\Infrastructure\Messaging\RabbitMQ\RabbitMQEventBus;
use App\Infrastructure\Messaging\RabbitMQ\RabbitMQVentaConsumer;
use App\Infrastructure\Persistence\Mongo\MongoVentaRepository;
use App\Presenters\VentaPresenter;
use App\UseCases\CompensarVentaUseCase;
use App\UseCases\ConfirmarVentaUseCase;
use App\UseCases\PublicarEventosPendientesUseCase;
use App\UseCases\RechazarVentaUseCase;

$repo = new MongoVentaRepository();
$presenter = new VentaPresenter();

$consumer = new RabbitMQVentaConsumer(
    new ManejadorComandosSaga(
        new ConfirmarVentaUseCase($repo, $presenter),
        new CompensarVentaUseCase($repo, $presenter),
        new RechazarVentaUseCase($repo, $presenter)
    ),
    new PublicarEventosPendientesUseCase($repo, new RabbitMQEventBus())
);

if (function_exists('pcntl_signal')) {
    pcntl_signal(SIGTERM, fn() => $consumer->detener());
    pcntl_signal(SIGINT, fn() => $consumer->detener());
}

error_log('[Ventas worker] Iniciando');
$consumer->ejecutar();
error_log('[Ventas worker] Detenido');
