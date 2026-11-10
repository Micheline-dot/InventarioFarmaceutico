<?php

namespace App\Domain\Entities;

use App\Domain\Exceptions\TransicionInvalidaException;

/**
 * Agregado Venta: documento cerrado con sus ítems y receta embebidos.
 *
 * Las transiciones de la saga son idempotentes —RabbitMQ entrega "al menos una
 * vez"— y están protegidas: una venta compensada no puede confirmarse después,
 * ni una confirmada compensarse. Antes cualquier mensaje podía sobrescribir el
 * estado en cualquier orden.
 */
class Venta
{
    /** @var ItemVenta[] */
    private array $items;

    /** @var EventoDominio[] */
    private array $eventosPendientes = [];

    public function __construct(
        private readonly string $id,
        private readonly string $idempotencyKey,
        private readonly string $numeroTicket,
        private readonly \DateTimeImmutable $fechaEmision,
        private EstadoVenta $estado,
        array $items,
        private ?RecetaMedica $recetaMedica = null,
        private ?float $totalForzado = null,
        private ?string $motivo = null,
        /** @var Pago[] */
        private array $pagos = []
    ) {
        $this->items = $items;
    }

    /**
     * Fábrica para una venta que llega del cliente: nace SINCRONIZANDO y
     * anuncia venta.iniciada para que el orquestador arranque la saga.
     *
     * @param ItemVenta[] $items
     */
    public static function registrar(
        string $id,
        string $idempotencyKey,
        string $numeroTicket,
        \DateTimeImmutable $fecha,
        array $items,
        ?RecetaMedica $receta,
        float $totalDeclarado,
        string $eventId,
        array $pagos = []
    ): self {
        if ($items === []) {
            throw new \InvalidArgumentException('Una venta debe tener al menos un ítem');
        }

        $venta = new self($id, $idempotencyKey, $numeroTicket, $fecha, EstadoVenta::SINCRONIZANDO, $items, $receta, pagos: $pagos);

        // El total lo calcula el servidor. El que declara el cliente solo se
        // usa para detectar un ticket manipulado o calculado con precios viejos.
        if (abs($venta->getTotal() - $totalDeclarado) > 0.01) {
            throw new \InvalidArgumentException(sprintf(
                'El total declarado (%.2f) no coincide con la suma de los ítems (%.2f)',
                $totalDeclarado,
                $venta->getTotal()
            ));
        }

        // El cobro debe cuadrar con el total que calculó el servidor.
        if ($pagos !== []) {
            Pago::validarConjunto($pagos, $venta->getTotal());
        }

        $venta->registrarEvento($eventId, 'venta.iniciada', $fecha, [
            'ventaId' => $id,
            'idempotencyKey' => $idempotencyKey,
            'total' => $venta->getTotal(),
            'formaPago' => $venta->getFormaPago()->value,
            'items' => array_map(fn(ItemVenta $it) => [
                'productoId' => $it->getProductoId(),
                'cantidad' => $it->getCantidad(),
                'precioUnitario' => $it->getPrecioUnitario(),
            ], $items),
        ]);
        return $venta;
    }

    /** @return bool true si hubo transición; false si ya estaba confirmada. */
    public function confirmar(string $eventId, \DateTimeImmutable $ahora): bool
    {
        if ($this->estado === EstadoVenta::CONFIRMADA) {
            return false;
        }
        $this->exigirSincronizando('confirmar');
        $this->estado = EstadoVenta::CONFIRMADA;
        $this->registrarEvento($eventId, 'venta.confirmada', $ahora, ['ventaId' => $this->id]);
        return true;
    }

    public function compensar(string $motivo, string $eventId, \DateTimeImmutable $ahora): bool
    {
        if ($this->estado === EstadoVenta::COMPENSADA) {
            return false;
        }
        $this->exigirSincronizando('compensar');
        $this->estado = EstadoVenta::COMPENSADA;
        $this->motivo = $motivo;
        $this->registrarEvento($eventId, 'venta.compensada', $ahora, ['ventaId' => $this->id, 'motivo' => $motivo]);
        return true;
    }

    public function rechazar(string $motivo, string $eventId, \DateTimeImmutable $ahora): bool
    {
        if ($this->estado === EstadoVenta::RECHAZADA) {
            return false;
        }
        $this->exigirSincronizando('rechazar');
        $this->estado = EstadoVenta::RECHAZADA;
        $this->motivo = $motivo;
        $this->registrarEvento($eventId, 'venta.rechazada', $ahora, ['ventaId' => $this->id, 'motivo' => $motivo]);
        return true;
    }

    public function getTotal(): float
    {
        if ($this->totalForzado !== null) {
            return $this->totalForzado;
        }
        $sum = 0.0;
        foreach ($this->items as $item) {
            $sum += $item->getSubtotal();
        }
        return round($sum, 2);
    }

    /** Devuelve y vacía los eventos pendientes; el repositorio los persiste en el outbox. */
    public function extraerEventos(): array
    {
        $eventos = $this->eventosPendientes;
        $this->eventosPendientes = [];
        return $eventos;
    }

    private function registrarEvento(string $eventId, string $routingKey, \DateTimeImmutable $ahora, array $payload): void
    {
        $this->eventosPendientes[] = new EventoDominio($eventId, $routingKey, $payload, $ahora);
    }

    private function exigirSincronizando(string $accion): void
    {
        // PENDIENTE se trata igual que SINCRONIZANDO por compatibilidad con datos antiguos.
        if (!in_array($this->estado, [EstadoVenta::SINCRONIZANDO, EstadoVenta::PENDIENTE], true)) {
            throw new TransicionInvalidaException(
                "No se puede {$accion} la venta {$this->id}: está en estado {$this->estado->value}"
            );
        }
    }

    public function getId(): string { return $this->id; }
    public function getIdempotencyKey(): string { return $this->idempotencyKey; }
    public function getNumeroTicket(): string { return $this->numeroTicket; }
    public function getFechaEmision(): \DateTimeImmutable { return $this->fechaEmision; }
    public function getEstado(): EstadoVenta { return $this->estado; }
    public function getItems(): array { return $this->items; }
    public function getRecetaMedica(): ?RecetaMedica { return $this->recetaMedica; }
    public function getMotivo(): ?string { return $this->motivo; }
    /** @return Pago[] */
    public function getPagos(): array { return $this->pagos; }
    public function getFormaPago(): FormaPago { return Pago::formaDe($this->pagos); }
    public function getCambio(): float
    {
        return round(array_sum(array_map(fn(Pago $p) => $p->cambio(), $this->pagos)), 2);
    }
}
