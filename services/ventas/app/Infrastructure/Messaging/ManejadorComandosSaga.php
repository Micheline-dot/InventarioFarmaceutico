<?php

namespace App\Infrastructure\Messaging;

use App\Domain\Exceptions\TransicionInvalidaException;
use App\Domain\Exceptions\VentaNoEncontradaException;
use App\UseCases\CompensarVentaUseCase;
use App\UseCases\ConfirmarVentaUseCase;
use App\UseCases\RechazarVentaUseCase;

/**
 * Traduce los comandos del orquestador (Compras) a casos de uso de Ventas.
 * Está separado del adaptador AMQP para poder probarlo sin broker.
 */
class ManejadorComandosSaga
{
    public const CONFIRMAR = 'saga.confirmar.venta';
    public const COMPENSAR = 'saga.compensar.venta';
    public const RECHAZAR = 'saga.rechazar.venta';

    public function __construct(
        private readonly ConfirmarVentaUseCase $confirmar,
        private readonly CompensarVentaUseCase $compensar,
        private readonly RechazarVentaUseCase $rechazar
    ) {}

    /**
     * @return string resultado legible para el log.
     * @throws \Throwable solo ante fallos técnicos, que el adaptador reintenta.
     */
    public function manejar(string $routingKey, array $payload): string
    {
        $ventaId = $payload['ventaId'] ?? null;
        if (!is_string($ventaId) || $ventaId === '') {
            return "descartado: {$routingKey} sin ventaId";
        }
        $motivo = (string)($payload['motivo'] ?? 'Sin motivo informado');

        try {
            $dto = match ($routingKey) {
                self::CONFIRMAR => $this->confirmar->execute($ventaId),
                self::COMPENSAR => $this->compensar->execute($ventaId, $motivo),
                self::RECHAZAR => $this->rechazar->execute($ventaId, $motivo),
                default => null,
            };
        } catch (VentaNoEncontradaException | TransicionInvalidaException $e) {
            // Errores de negocio: reintentar no los arregla. Se registran y se
            // confirma el mensaje para no bloquear la cola.
            return "descartado: {$e->getMessage()}";
        }

        return $dto === null
            ? "descartado: routing key desconocida {$routingKey}"
            : "venta {$ventaId} → {$dto->estado}";
    }
}
