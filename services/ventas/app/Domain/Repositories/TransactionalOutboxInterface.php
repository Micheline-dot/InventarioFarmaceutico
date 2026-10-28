<?php

namespace App\Domain\Repositories;

interface TransactionalOutboxInterface
{
    public function recordEvent(string $eventType, string $aggregateId, array $payload): void;
}
