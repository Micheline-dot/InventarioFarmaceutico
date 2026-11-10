<?php

namespace App\Infrastructure\Messaging\RabbitMQ;

use App\Domain\Ports\EventBusInterface;
use PhpAmqpLib\Channel\AMQPChannel;
use PhpAmqpLib\Connection\AMQPStreamConnection;
use PhpAmqpLib\Message\AMQPMessage;

/**
 * Publica en `farmacia.events` con publisher confirms: publicar() solo retorna
 * cuando RabbitMQ confirmó el mensaje, y lanza excepción si lo rechaza o no
 * responde. La versión anterior abría una conexión por mensaje y tragaba los
 * errores en un error_log, de modo que un evento perdido era indistinguible
 * de uno entregado.
 */
class RabbitMQEventBus implements EventBusInterface
{
    private ?AMQPStreamConnection $connection = null;
    private ?AMQPChannel $channel = null;
    private readonly string $exchange;

    public function __construct(private readonly float $timeoutConfirmacion = 5.0)
    {
        $this->exchange = getenv('RABBITMQ_EXCHANGE') ?: 'farmacia.events';
    }

    public function publicar(string $routingKey, array $cuerpo, string $messageId): void
    {
        $canal = $this->canal();

        $confirmado = null;
        $canal->set_ack_handler(function () use (&$confirmado) { $confirmado = true; });
        $canal->set_nack_handler(function () use (&$confirmado) { $confirmado = false; });

        $mensaje = new AMQPMessage(json_encode($cuerpo, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE), [
            'content_type' => 'application/json',
            'delivery_mode' => AMQPMessage::DELIVERY_MODE_PERSISTENT,
            'message_id' => $messageId,
        ]);

        try {
            $canal->basic_publish($mensaje, $this->exchange, $routingKey);
            $canal->wait_for_pending_acks($this->timeoutConfirmacion);
        } catch (\Throwable $e) {
            $this->cerrar();
            throw new \RuntimeException("Sin confirmación del broker para {$routingKey}: {$e->getMessage()}", 0, $e);
        }

        if ($confirmado !== true) {
            throw new \RuntimeException("El broker rechazó el mensaje {$messageId} ({$routingKey})");
        }
    }

    private function canal(): AMQPChannel
    {
        if ($this->channel === null || !$this->channel->is_open()) {
            $this->connection = ConexionRabbitMQ::abrir();
            $this->channel = $this->connection->channel();
            $this->channel->confirm_select();
            $this->channel->exchange_declare($this->exchange, 'topic', false, true, false);
        }
        return $this->channel;
    }

    public function cerrar(): void
    {
        try {
            $this->channel?->close();
            $this->connection?->close();
        } catch (\Throwable) {
            // la conexión ya estaba rota
        }
        $this->channel = null;
        $this->connection = null;
    }
}
