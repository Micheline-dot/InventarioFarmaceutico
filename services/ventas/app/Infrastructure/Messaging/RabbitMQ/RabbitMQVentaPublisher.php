<?php

namespace App\Infrastructure\Messaging\RabbitMQ;

use PhpAmqpLib\Connection\AMQPStreamConnection;
use PhpAmqpLib\Message\AMQPMessage;

class RabbitMQVentaPublisher
{
    private string $exchange;
    private ?AMQPStreamConnection $connection = null;

    public function __construct()
    {
        $this->exchange = getenv('RABBITMQ_EXCHANGE') ?: 'farmacia.events';
    }

    public function publish(string $routingKey, array $payload): void
    {
        try {
            $host = getenv('RABBITMQ_HOST') ?: 'localhost';
            $port = (int)(getenv('RABBITMQ_PORT') ?: 5672);
            $user = getenv('RABBITMQ_USER') ?: 'guest';
            $pass = getenv('RABBITMQ_PASS') ?: 'guest';

            $connection = new AMQPStreamConnection($host, $port, $user, $pass);
            $channel = $connection->channel();

            $msg = new AMQPMessage(
                json_encode($payload),
                ['content_type' => 'application/json', 'delivery_mode' => AMQPMessage::DELIVERY_MODE_PERSISTENT]
            );

            $channel->basic_publish($msg, $this->exchange, $routingKey);
            $channel->close();
            $connection->close();
        } catch (\Exception $e) {
            error_log("Error publicando en RabbitMQ desde Ventas: " . $e->getMessage());
        }
    }
}
