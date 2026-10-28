<?php

namespace App\Infrastructure\Messaging\RabbitMQ;

use App\UseCases\CompensarVentaUseCase;
use App\UseCases\ConfirmarVentaUseCase;
use PhpAmqpLib\Connection\AMQPStreamConnection;

class RabbitMQVentaConsumer
{
    public function __construct(
        private readonly ConfirmarVentaUseCase $confirmarUseCase,
        private readonly CompensarVentaUseCase $compensarUseCase
    ) {}

    public function startListening(): void
    {
        $host = getenv('RABBITMQ_HOST') ?: 'localhost';
        $port = (int)(getenv('RABBITMQ_PORT') ?: 5672);
        $user = getenv('RABBITMQ_USER') ?: 'guest';
        $pass = getenv('RABBITMQ_PASS') ?: 'guest';

        $connection = new AMQPStreamConnection($host, $port, $user, $pass);
        $channel = $connection->channel();

        // Escuchar stock reservado para confirmar venta
        $callbackConfirmar = function ($msg) {
            $data = json_decode($msg->body, true);
            if (isset($data['ventaId'])) {
                try {
                    $this->confirmarUseCase->execute($data['ventaId']);
                } catch (\Exception $e) {
                    error_log("Error confirmando venta: " . $e->getMessage());
                }
            }
            $msg->ack();
        };

        // Escuchar compensaciones para marcar venta como compensada
        $callbackCompensar = function ($msg) {
            $data = json_decode($msg->body, true);
            if (isset($data['ventaId'])) {
                try {
                    $motivo = $data['motivo'] ?? 'Compensación de saga';
                    $this->compensarUseCase->execute($data['ventaId'], $motivo);
                } catch (\Exception $e) {
                    error_log("Error compensando venta: " . $e->getMessage());
                }
            }
            $msg->ack();
        };

        $channel->basic_consume('ventas.confirmar', '', false, false, false, false, $callbackConfirmar);
        $channel->basic_consume('ventas.compensar', '', false, false, false, false, $callbackCompensar);

        while ($channel->is_consuming()) {
            $channel->wait();
        }
    }
}
