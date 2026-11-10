<?php

namespace Tests\Support;

use App\Domain\Ports\EventBusInterface;

final class EventBusEspia implements EventBusInterface
{
    /** @var array<int, array{routingKey: string, cuerpo: array, messageId: string}> */
    public array $publicados = [];
    public int $fallarDesde = PHP_INT_MAX;

    public function publicar(string $routingKey, array $cuerpo, string $messageId): void
    {
        if (count($this->publicados) >= $this->fallarDesde) {
            throw new \RuntimeException('broker caído');
        }
        $this->publicados[] = compact('routingKey', 'cuerpo', 'messageId');
    }
}
