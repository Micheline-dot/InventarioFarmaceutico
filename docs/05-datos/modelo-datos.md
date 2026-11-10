# Modelos de Datos y Justificación de Persistencia Políglota

## 1. Inventario: PostgreSQL (Relacional ACID)

### Justificación Técnica y de Negocio
El stock farmacéutico no admite inconsistencias eventuales en la caja ni desfaces de inventario. Dispensar un medicamento vencido o vender sin stock físico acarrea penalizaciones legales y de salud pública.
- **Transacciones ACID:** Garantizan que la reserva de stock y el descuento por lote ocurran de forma atómica.
- **Restricciones a Nivel de Tabla:** Restricción `CHECK (stock_disponible >= 0)` que impide a nivel del motor cualquier condición de carrera con sobreventa.
- **Bloqueo Pesimista:** `SELECT ... FOR UPDATE` permite serializar compras concurrentes sobre el mismo lote.

### Esquema DDL Principal
```sql
CREATE TABLE productos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    codigo_barras VARCHAR(50) UNIQUE NOT NULL,
    nombre_comercial VARCHAR(150) NOT NULL,
    principio_activo VARCHAR(150) NOT NULL,
    concentracion VARCHAR(50) NOT NULL,
    stock_total INT NOT NULL DEFAULT 0,
    stock_minimo INT NOT NULL DEFAULT 10,
    requiere_receta BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE lotes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    producto_id UUID NOT NULL REFERENCES productos(id) ON DELETE RESTRICT,
    numero_lote VARCHAR(50) NOT NULL,
    fecha_vencimiento DATE NOT NULL,
    stock_disponible INT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_stock_positivo CHECK (stock_disponible >= 0)
);

CREATE TABLE reservas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    venta_id UUID NOT NULL,
    producto_id UUID NOT NULL REFERENCES productos(id),
    lote_id UUID NOT NULL REFERENCES lotes(id),
    cantidad INT NOT NULL,
    estado VARCHAR(30) NOT NULL DEFAULT 'PENDIENTE', -- PENDIENTE, CONFIRMADA, LIBERADA
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE outbox_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    aggregate_type VARCHAR(50) NOT NULL,
    aggregate_id VARCHAR(100) NOT NULL,
    event_type VARCHAR(100) NOT NULL,
    payload JSONB NOT NULL,
    publicado BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
```

---

## 2. Ventas: MongoDB (Documental NoSQL)

### Justificación Técnica y de Negocio
Un comprobante o ticket de venta farmacéutica es un documento cerrado que contiene múltiples líneas de detalle, impuestos, datos del cliente, estado del pago e información de recetas médicas escaneadas.
- **Estructura Jerárquica Natural:** Los ítems de venta (`items`) pertenecen exclusivamente a un ticket y nunca se consultan huérfanos.
- **Alineación con Clientes Offline:** El objeto JSON generado en la terminal de punto de venta (IndexedDB en React o SQLite en React Native) se inserta directamente como documento BSON en MongoDB sin requerir costosas descomposiciones relacionales en 5 tablas vinculadas.
- **Inmutabilidad Fiscal:** Una vez emitida la venta, el documento representa el estado histórico de los precios en ese instante.

### Estructura de Documento (Colección: `ventas`)
```json
{
  "_id": "6716584f1a2b3c4d5e6f7a8b",
  "idempotency_key": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
  "numero_ticket": "TK-2026-00084",
  "fecha_emision": "2026-10-21T09:30:00Z",
  "estado": "CONFIRMADA",
  "cliente": {
    "rut_dni": "18.432.190-2",
    "nombre": "Juan Pérez"
  },
  "items": [
    {
      "producto_id": "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11",
      "codigo_barras": "7800012345678",
      "descripcion": "Amoxicilina 500mg (16 cápsulas)",
      "cantidad": 2,
      "precio_unitario": 4.50,
      "subtotal": 9.00
    }
  ],
  "receta_medica": {
    "requerida": true,
    "medico_matricula": "MED-78421",
    "receta_url": "/uploads/recetas/2026/receta-881.jpg"
  },
  "total": 9.00,
  "metodo_pago": "EFECTIVO",
  "created_at": "2026-10-21T09:30:00Z"
}
```

---

## 3. Compras: DynamoDB (Key-Value / Documental con TTL)

### Justificación Técnica y de Negocio
El servicio de compras gestiona la deduplicación de idempotencia y las órdenes de reposición a proveedores:
- **Deduplicación O(1) en Milisegundos:** Verificar si una `idempotency_key` (UUID) ya fue procesada requiere únicamente una consulta de tipo `GetItem` o `PutItem` con expresión condicional por Primary Key (`PK`).
- **Time-To-Live (TTL) Automático:** Las claves de idempotencia pierden relevancia pasadas 24 o 48 horas. DynamoDB elimina estos registros en segundo plano a costo cero de CPU/código sin requerir programar cronjobs de limpieza.
- **Acceso Directo por Clave:** Las órdenes de compra se consultan por su identificador único de orden (`ORD#<ID>`) o por índice secundario global (GSI) por fecha y estado.

### Diseño de Tablas DynamoDB

#### Tabla 1: `IdempotencyKeys`
- **PK (Partition Key):** `idempotency_key` (String, UUID)
- **Atributos:**
  - `status` (String: `PROCESSING` | `COMPLETED` | `FAILED`)
  - `response_payload` (String JSON con la respuesta en caché)
  - `expires_at` (Number, Unix Timestamp en segundos) -> **Atributo TTL**

#### Tabla 2: `OrdenesCompra`
- **PK (Partition Key):** `orden_id` (String: `ORD#2026-001`)
- **Atributos:**
  - `proveedor_id` (String: `PROV#LAB-BAGO`)
  - `estado` (String: `BORRADOR` | `APROBADA` | `ANULADA` | `ENTREGADA`). Los valores heredados `SOLICITADA`/`CANCELADA` se leen como `BORRADOR`/`ANULADA`.
  - `venta_origen_id`, `motivo_anulacion`, `confirmacion_proveedor`, `ultimo_error`, `fecha_recepcion` (String, opcionales)
  - `lotes_recibidos` (String JSON: producto, número de lote, vencimiento, cantidad), al recibir la mercadería
- **Colección `ventas` (MongoDB), campos de cobro**: `forma_pago` (`EFECTIVO` | `QR` | `MIXTO` | `NO_REGISTRADO`) y `pagos` (array embebido: `medio`, `monto`, `monto_recibido`, `cambio`, `referencia`). La suma de `monto` es igual a `total`.
- **Tabla `Proveedores`** (PK `proveedor_id`): `nombre`, `nit`, `contacto`, `telefono`, `email`, `dias_entrega` (N), `activo` (BOOL). Se crea con tres proveedores de demostración.
  - `detalles` (List of Maps: `[{ producto_id, cantidad, costo_unitario }]`)
  - `monto_total` (Number)
  - `fecha_emision` (String ISO8601)
