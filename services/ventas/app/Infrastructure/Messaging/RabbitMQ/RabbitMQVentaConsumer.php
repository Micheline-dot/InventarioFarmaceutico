<?php

namespace App\Infrastructure\Messaging\RabbitMQ;

use App\Infrastructure\Messaging\ManejadorComandosSaga;
use App\UseCases\PublicarEventosPendientesUseCase;
use PhpAmqpLib\Channel\AMQPChannel;
use PhpAmqpLib\Exception\AMQPTimeoutException;
use PhpAmqpLib\Message\AMQPMessage;

/**
 * Proceso worker de Ventas: consume los comandos de la saga y, entre mensaje y
 * mensaje, drena el outbox hacia el broker.
 *
 * Antes esta clase existía pero ningún proceso la ejecutaba: el contenedor de
 * Ventas solo levantaba `php -S` para GraphQL. Ahora docker-compose arranca
 * `bin/worker.php` en un contenedor propio.
 */
class RabbitMQVentaConsumer
{
    public const COLA_CONFIRMAR = 'ventas.confirmar';
    public const COLA_COMPENSAR = 'ventas.compensar';
    private const DLX = 'farmacia.dlx';

    private bool $detener = false;

    public function __construct(
        private readonly ManejadorComandosSaga $manejador,
        private readonly PublicarEventosPendientesUseCase $relay,
        private readonly float $intervaloRelay = 1.0
    ) {}

    public function detener(): void
    {
        $this->detener = true;
    }

    public function ejecutar(): void
    {
        while (!$this->detener) {
            try {
                $this->sesion();
            } catch (\Throwable $e) {
                error_log("[Ventas worker] Conexión perdida ({$e->getMessage()}); reintento en 5 s");
                sleep(5);
            }
        }
    }

    private function sesion(): void
    {
        $conexion = ConexionRabbitMQ::abrir();
        $canal = $conexion->channel();
        $this->declararTopologia($canal);
        $canal->basic_qos(0, 1, false);

        $callback = fn(AMQPMessage $msg) => $this->procesar($msg);
        $canal->basic_consume(self::COLA_CONFIRMAR, '', false, false, false, false, $callback);
        $canal->basic_consume(self::COLA_COMPENSAR, '', false, false, false, false, $callback);
        error_log('[Ventas worker] Escuchando ' . self::COLA_CONFIRMAR . ' y ' . self::COLA_COMPENSAR);

        try {
            while (!$this->detener && $canal->is_consuming()) {
                $this->relay->execute();
                try {
                    $canal->wait(null, false, $this->intervaloRelay);
                } catch (AMQPTimeoutException) {
                    // sin mensajes en este intervalo: se vuelve a drenar el outbox
                }
                if (function_exists('pcntl_signal_dispatch')) {
                    pcntl_signal_dispatch();
                }
            }
        } finally {
            try { $canal->close(); $conexion->close(); } catch (\Throwable) {}
        }
    }

    private function procesar(AMQPMessage $msg): void
    {
        $routingKey = $msg->getRoutingKey() ?? '';
        $payload = json_decode($msg->getBody(), true);
        if (!is_array($payload)) {
            error_log("[Ventas worker] JSON inválido en {$routingKey}; va a la dead-letter queue");
            $msg->nack(false);
            return;
        }

        try {
            error_log('[Ventas worker] ' . $this->manejador->manejar($routingKey, $payload));
            $msg->ack();
        } catch (\Throwable $e) {
            $reintentar = !$msg->isRedelivered();
            error_log("[Ventas worker] Fallo técnico en {$routingKey}: {$e->getMessage()}"
                . ($reintentar ? ' — se reintenta' : ' — a la dead-letter queue'));
            $msg->nack($reintentar);
        }
    }

    /** Debe coincidir con infra/seed/rabbitmq-definitions.json (mismos argumentos). */
    private function declararTopologia(AMQPChannel $canal): void
    {
        $exchange = getenv('RABBITMQ_EXCHANGE') ?: 'farmacia.events';
        $canal->exchange_declare($exchange, 'topic', false, true, false);
        $canal->exchange_declare(self::DLX, 'topic', false, true, false);

        $args = new \PhpAmqpLib\Wire\AMQPTable(['x-dead-letter-exchange' => self::DLX]);
        $canal->queue_declare(self::COLA_CONFIRMAR, false, true, false, false, false, $args);
        $canal->queue_declare(self::COLA_COMPENSAR, false, true, false, false, false, $args);

        $canal->queue_bind(self::COLA_CONFIRMAR, $exchange, ManejadorComandosSaga::CONFIRMAR);
        $canal->queue_bind(self::COLA_COMPENSAR, $exchange, ManejadorComandosSaga::COMPENSAR);
        $canal->queue_bind(self::COLA_COMPENSAR, $exchange, ManejadorComandosSaga::RECHAZAR);
    }
}
