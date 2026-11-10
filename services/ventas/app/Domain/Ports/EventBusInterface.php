<?php

namespace App\Domain\Ports;

/**
 * Puerto de salida hacia el broker. La implementación debe lanzar una
 * excepción si no obtiene confirmación del broker: el relay solo marca un
 * evento como publicado cuando publicar() retorna sin error.
 */
interface EventBusInterface
{
    public function publicar(string $routingKey, array $cuerpo, string $messageId): void;
}
