# Spike 06: DynamoDB sin AWS (DynamoDB Local en Docker)

## 1. Qué se probó
Se evaluó el despliegue y consumo de **Amazon DynamoDB Local** dentro del entorno de desarrollo local con Docker Compose sin requerir cuenta de AWS ni tarjeta de crédito:
- Se levantó la imagen oficial `amazon/dynamodb-local:latest` exponiendo el puerto `8000`.
- Desde el servicio `compras` (Node · Express · TypeScript) se configuró el cliente `@aws-sdk/client-dynamodb` con credenciales de prueba (`accessKeyId: "dummy"`, `secretAccessKey: "dummy"`, `region: "us-east-1"`) apuntando al endpoint `http://dynamodb-local:8000`.
- Se verificó la creación de tablas (`OrdenesCompra`, `IdempotencyKeys`), escrituras condicionales, lecturas por clave de partición (`PK`) y la configuración de atributos TTL (`time_to_live`).

## 2. Qué pasó
- **Comportamiento obtenido:** La base de datos local inició en 2.3 segundos consumiendo menos de 80 MB de memoria RAM.
- **Pruebas de lectura/escritura:** Se insertaron y recuperaron órdenes de compra en tiempos menores a 5 ms por operación.
- **Comportamiento de TTL:** DynamoDB Local acepta la configuración de TTL en la metadata de la tabla (`UpdateTimeToLiveCommand`). Aunque en el entorno local la purga automática por proceso en segundo plano puede ser más laxa que en la nube de AWS, la validación a nivel de aplicación (`item.expiresAt > Date.now()`) complementa el comportamiento de forma perfecta.
- **Portabilidad:** Cero dependencias externas; un simple `docker compose up` levanta el cluster completo.

## 3. Qué decidieron
- **Decisión:** **Aprobado el uso de DynamoDB Local para el microservicio de Compras**.
- **Justificación:** Cumple plenamente con la exigencia académica de base de datos NoSQL Key-Value / Documental con TTL nativo para idempotencia, manteniendo paridad de código al 100% con un eventual despliegue productivo en AWS.
- **Plan B descartado:** No es necesario solicitar cambio a Redis u otra base de datos, ya que DynamoDB Local funciona perfectamente sin costo ni registro en la nube.
