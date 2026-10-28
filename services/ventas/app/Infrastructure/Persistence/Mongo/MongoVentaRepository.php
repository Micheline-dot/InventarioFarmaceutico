<?php

namespace App\Infrastructure\Persistence\Mongo;

use App\Domain\Entities\EstadoVenta;
use App\Domain\Entities\ItemVenta;
use App\Domain\Entities\RecetaMedica;
use App\Domain\Entities\Venta;
use App\Domain\Repositories\TransactionalOutboxInterface;
use App\Domain\Repositories\VentaRepositoryInterface;
use MongoDB\Client;
use MongoDB\Collection;

class MongoVentaRepository implements VentaRepositoryInterface, TransactionalOutboxInterface
{
    private Collection $collection;
    private Collection $outboxCollection;

    public function __construct(?Client $client = null, ?string $dbName = null)
    {
        $mongoUri = getenv('MONGO_URI') ?: 'mongodb://' . (getenv('MONGO_HOST') ?: 'localhost') . ':' . (getenv('MONGO_PORT') ?: '27017');
        $db = $dbName ?: (getenv('MONGO_DATABASE') ?: 'farmacia_ventas');
        $c = $client ?: new Client($mongoUri);
        $this->collection = $c->selectDatabase($db)->selectCollection('ventas');
        $this->outboxCollection = $c->selectDatabase($db)->selectCollection('outbox');
    }

    public function save(Venta $venta): void
    {
        $itemsData = array_map(function (ItemVenta $it) {
            return [
                'producto_id' => $it->getProductoId(),
                'descripcion' => $it->getDescripcion(),
                'cantidad' => $it->getCantidad(),
                'precio_unitario' => $it->getPrecioUnitario(),
                'subtotal' => $it->getSubtotal()
            ];
        }, $venta->getItems());

        $recetaData = null;
        if ($venta->getRecetaMedica() !== null) {
            $recetaData = [
                'requerida' => $venta->getRecetaMedica()->isRequerida(),
                'medico_matricula' => $venta->getRecetaMedica()->getMedicoMatricula(),
                'receta_url' => $venta->getRecetaMedica()->getRecetaUrl()
            ];
        }

        $doc = [
            'id' => $venta->getId(),
            'idempotency_key' => $venta->getIdempotencyKey(),
            'numero_ticket' => $venta->getNumeroTicket(),
            'fecha_emision' => new \MongoDB\BSON\UTCDateTime($venta->getFechaEmision()->getTimestamp() * 1000),
            'estado' => $venta->getEstado()->value,
            'total' => $venta->getTotal(),
            'items' => $itemsData,
            'receta_medica' => $recetaData
        ];

        $this->collection->updateOne(
            ['id' => $venta->getId()],
            ['$set' => $doc],
            ['upsert' => true]
        );
    }

    public function findById(string $id): ?Venta
    {
        $doc = $this->collection->findOne(['id' => $id]);
        return $doc ? $this->mapToDomain($doc) : null;
    }

    public function findByIdempotencyKey(string $key): ?Venta
    {
        $doc = $this->collection->findOne(['idempotency_key' => $key]);
        return $doc ? $this->mapToDomain($doc) : null;
    }

    public function findAll(): array
    {
        $cursor = $this->collection->find([], ['sort' => ['fecha_emision' => -1]]);
        $result = [];
        foreach ($cursor as $doc) {
            $result[] = $this->mapToDomain($doc);
        }
        return $result;
    }

    public function findByDateRange(\DateTimeInterface $from, \DateTimeInterface $to): array
    {
        $cursor = $this->collection->find([
            'fecha_emision' => [
                '$gte' => new \MongoDB\BSON\UTCDateTime($from->getTimestamp() * 1000),
                '$lte' => new \MongoDB\BSON\UTCDateTime($to->getTimestamp() * 1000)
            ]
        ]);
        $result = [];
        foreach ($cursor as $doc) {
            $result[] = $this->mapToDomain($doc);
        }
        return $result;
    }

    public function recordEvent(string $eventType, string $aggregateId, array $payload): void
    {
        $this->outboxCollection->insertOne([
            'event_type' => $eventType,
            'aggregate_id' => $aggregateId,
            'payload' => $payload,
            'published' => false,
            'created_at' => new \MongoDB\BSON\UTCDateTime()
        ]);
    }

    private function mapToDomain(object|array $doc): Venta
    {
        $doc = (array)$doc;
        $items = [];
        if (isset($doc['items'])) {
            foreach ($doc['items'] as $it) {
                $it = (array)$it;
                $items[] = new ItemVenta(
                    productoId: $it['producto_id'],
                    descripcion: $it['descripcion'],
                    cantidad: (int)$it['cantidad'],
                    precioUnitario: (float)$it['precio_unitario']
                );
            }
        }

        $receta = null;
        if (isset($doc['receta_medica']) && $doc['receta_medica']) {
            $rm = (array)$doc['receta_medica'];
            $receta = new RecetaMedica(
                requerida: $rm['requerida'] ?? false,
                medicoMatricula: $rm['medico_matricula'] ?? null,
                recetaUrl: $rm['receta_url'] ?? null
            );
        }

        $fecha = isset($doc['fecha_emision']) && $doc['fecha_emision'] instanceof \MongoDB\BSON\UTCDateTime
            ? $doc['fecha_emision']->toDateTime()
            : new \DateTime();

        return new Venta(
            id: $doc['id'] ?? (string)$doc['_id'],
            idempotencyKey: $doc['idempotency_key'] ?? '',
            numeroTicket: $doc['numero_ticket'] ?? '',
            fechaEmision: \DateTimeImmutable::createFromMutable($fecha),
            estado: EstadoVenta::from($doc['estado'] ?? 'CONFIRMADA'),
            items: $items,
            recetaMedica: $receta,
            totalForzado: (float)($doc['total'] ?? 0.0)
        );
    }
}
