<?php

namespace App\Infrastructure\Persistence\Mongo;

use App\Domain\Entities\EstadoVenta;
use App\Domain\Entities\EventoDominio;
use App\Domain\Entities\ItemVenta;
use App\Domain\Entities\MedioPago;
use App\Domain\Entities\Pago;
use App\Domain\Entities\RecetaMedica;
use App\Domain\Entities\Venta;
use App\Domain\Exceptions\VentaDuplicadaException;
use App\Domain\Repositories\OutboxStoreInterface;
use App\Domain\Repositories\VentaRepositoryInterface;
use MongoDB\BSON\UTCDateTime;
use MongoDB\Client;
use MongoDB\Collection;

/**
 * Persistencia de ventas en MongoDB con Transactional Outbox embebido.
 *
 * Los eventos pendientes se guardan en el array `outbox` del propio documento
 * de la venta, en el mismo updateOne que cambia su estado. MongoDB garantiza
 * atomicidad por documento, así que no puede quedar una venta CONFIRMADA sin
 * su evento, ni un evento de una venta que no se guardó.
 *
 * La versión anterior escribía el evento en una colección `outbox` aparte, en
 * una segunda operación: si el proceso caía entre ambas, el evento se perdía.
 */
class MongoVentaRepository implements VentaRepositoryInterface, OutboxStoreInterface
{
    private Collection $collection;

    public function __construct(?Client $client = null, ?string $dbName = null)
    {
        $mongoUri = getenv('MONGO_URI') ?: 'mongodb://' . (getenv('MONGO_HOST') ?: 'localhost') . ':' . (getenv('MONGO_PORT') ?: '27017');
        $db = $dbName ?: (getenv('MONGO_DATABASE') ?: 'farmacia_ventas');
        $c = $client ?: new Client($mongoUri);
        $this->collection = $c->selectDatabase($db)->selectCollection('ventas');
    }

    public function save(Venta $venta): void
    {
        $update = ['$set' => $this->aDocumento($venta)];

        $eventos = array_map(fn(EventoDominio $e) => [
            'event_id' => $e->eventId,
            'routing_key' => $e->routingKey,
            'cuerpo' => $e->cuerpo(),
            'publicado' => false,
            'creado_en' => new UTCDateTime($e->ocurridoEn->getTimestamp() * 1000),
        ], $venta->extraerEventos());

        if ($eventos !== []) {
            $update['$push'] = ['outbox' => ['$each' => $eventos]];
        }

        try {
            $this->collection->updateOne(['id' => $venta->getId()], $update, ['upsert' => true]);
        } catch (\MongoDB\Driver\Exception\ServerException $e) {
            // 11000 = clave duplicada: el índice único de idempotency_key
            // detectó que otra petición registró la misma venta en paralelo.
            if (self::esClaveDuplicada($e)) {
                throw new VentaDuplicadaException($venta->getIdempotencyKey(), $e);
            }
            throw $e;
        }
    }

    private static function esClaveDuplicada(\MongoDB\Driver\Exception\ServerException $e): bool
    {
        if ($e->getCode() === 11000) {
            return true;
        }
        // En un upsert el error llega como BulkWriteException y el código
        // 11000 viaja dentro de los write errors, no en getCode().
        if ($e instanceof \MongoDB\Driver\Exception\BulkWriteException) {
            foreach ($e->getWriteResult()->getWriteErrors() as $error) {
                if ($error->getCode() === 11000) {
                    return true;
                }
            }
        }
        return false;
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
        $cursor = $this->collection->find([], ['sort' => ['fecha_emision' => -1], 'projection' => ['outbox' => 0]]);
        return array_map(fn($d) => $this->mapToDomain($d), iterator_to_array($cursor, false));
    }

    public function findByDateRange(\DateTimeInterface $from, \DateTimeInterface $to): array
    {
        $cursor = $this->collection->find([
            'fecha_emision' => [
                '$gte' => new UTCDateTime($from->getTimestamp() * 1000),
                '$lte' => new UTCDateTime($to->getTimestamp() * 1000),
            ],
        ], ['projection' => ['outbox' => 0]]);
        return array_map(fn($d) => $this->mapToDomain($d), iterator_to_array($cursor, false));
    }

    // --- OutboxStoreInterface ---

    public function pendientes(int $limite): array
    {
        $cursor = $this->collection->aggregate([
            ['$match' => ['outbox.publicado' => false]],
            ['$unwind' => '$outbox'],
            ['$match' => ['outbox.publicado' => false]],
            ['$sort' => ['outbox.creado_en' => 1]],
            ['$limit' => $limite],
            ['$project' => ['_id' => 0, 'id' => 1, 'outbox' => 1]],
        ]);

        $resultado = [];
        foreach ($cursor as $fila) {
            $evento = (array)$fila['outbox'];
            $resultado[] = [
                'ventaId' => $fila['id'],
                'eventId' => $evento['event_id'],
                'routingKey' => $evento['routing_key'],
                'cuerpo' => $this->aArray($evento['cuerpo']),
            ];
        }
        return $resultado;
    }

    public function marcarPublicado(string $ventaId, string $eventId): void
    {
        $this->collection->updateOne(
            ['id' => $ventaId, 'outbox.event_id' => $eventId],
            ['$set' => ['outbox.$.publicado' => true, 'outbox.$.publicado_en' => new UTCDateTime()]]
        );
    }

    private function aDocumento(Venta $venta): array
    {
        $receta = $venta->getRecetaMedica();
        return [
            'id' => $venta->getId(),
            'idempotency_key' => $venta->getIdempotencyKey(),
            'numero_ticket' => $venta->getNumeroTicket(),
            'fecha_emision' => new UTCDateTime($venta->getFechaEmision()->getTimestamp() * 1000),
            'estado' => $venta->getEstado()->value,
            'motivo' => $venta->getMotivo(),
            'total' => $venta->getTotal(),
            'items' => array_map(fn(ItemVenta $it) => [
                'producto_id' => $it->getProductoId(),
                'descripcion' => $it->getDescripcion(),
                'cantidad' => $it->getCantidad(),
                'precio_unitario' => $it->getPrecioUnitario(),
                'subtotal' => $it->getSubtotal(),
            ], $venta->getItems()),
            'receta_medica' => $receta === null ? null : [
                'requerida' => $receta->isRequerida(),
                'medico_matricula' => $receta->getMedicoMatricula(),
                'receta_url' => $receta->getRecetaUrl(),
            ],
            'forma_pago' => $venta->getFormaPago()->value,
            'pagos' => array_map(fn(Pago $p) => [
                'medio' => $p->medio->value,
                'monto' => $p->monto,
                'monto_recibido' => $p->montoRecibido,
                'cambio' => $p->cambio(),
                'referencia' => $p->referencia,
            ], $venta->getPagos()),
        ];
    }

    private function mapToDomain(object|array $doc): Venta
    {
        $doc = (array)$doc;
        $items = [];
        foreach ($doc['items'] ?? [] as $it) {
            $it = (array)$it;
            $items[] = new ItemVenta(
                productoId: $it['producto_id'],
                descripcion: $it['descripcion'],
                cantidad: (int)$it['cantidad'],
                precioUnitario: (float)$it['precio_unitario']
            );
        }

        $receta = null;
        if (!empty($doc['receta_medica'])) {
            $rm = (array)$doc['receta_medica'];
            $receta = new RecetaMedica(
                requerida: $rm['requerida'] ?? false,
                medicoMatricula: $rm['medico_matricula'] ?? null,
                recetaUrl: $rm['receta_url'] ?? null
            );
        }

        $pagos = [];
        foreach ($doc['pagos'] ?? [] as $p) {
            $p = (array)$p;
            $pagos[] = new Pago(
                medio: MedioPago::from($p['medio']),
                monto: (float)$p['monto'],
                montoRecibido: isset($p['monto_recibido']) ? (float)$p['monto_recibido'] : null,
                referencia: $p['referencia'] ?? null
            );
        }

        $fecha = ($doc['fecha_emision'] ?? null) instanceof UTCDateTime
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
            totalForzado: (float)($doc['total'] ?? 0.0),
            motivo: $doc['motivo'] ?? null,
            pagos: $pagos
        );
    }

    /** Convierte BSONDocument/BSONArray anidados en arrays PHP nativos. */
    private function aArray(mixed $valor): mixed
    {
        if (is_object($valor) && method_exists($valor, 'getArrayCopy')) {
            $valor = $valor->getArrayCopy();
        }
        return is_array($valor) ? array_map(fn($v) => $this->aArray($v), $valor) : $valor;
    }
}
