# Glosario del Dominio de Farmacia

Este glosario define el vocabulario ubicuo (*Ubiquitous Language*) compartido entre los expertos del negocio farmacéutico, desarrolladores, arquitectos y evaluadores.

| Término | Definición en el Negocio | Microservicio Dueño | Entidad / Concepto Técnico |
| --- | --- | --- | --- |
| **Producto** | Bien farmacéutico individualizado (código de barra, nombre comercial, genérico, concentración, presentación y forma farmacéutica). | Inventario | Agregado `Producto` (PostgreSQL) |
| **Lote** | Fracción homogénea de producción de un medicamento que comparte el mismo proceso de manufactura y una misma fecha de caducidad. | Inventario | Entidad `Lote` (PostgreSQL) |
| **Fecha de Vencimiento** | Límite temporal tras el cual el medicamento no puede ser dispensado legalmente bajo ninguna circunstancia. | Inventario | Atributo `fecha_vencimiento` en `Lote` |
| **Stock de Seguridad / Mínimo** | Cantidad umbral por debajo de la cual el sistema debe disparar automáticamente una reposición de compras. | Inventario | Atributo `stock_minimo` en `Producto` |
| **Reserva de Stock** | Bloqueo temporal de unidades para garantizar disponibilidad mientras se completa una venta o se confirma el pago. | Inventario | Entidad `Reserva` (PostgreSQL) |
| **Operación por Delta** | Registro de variación relativa (`-n` o `+n`) de unidades, evitando sobreescrituras en sincronización concurrente offline. | Inventario | Objeto de valor / Evento de movimiento |
| **Venta / Ticket** | Transacción comercial cerrada que formaliza la entrega de medicamentos a un cliente contra un comprobante fiscal. | Ventas | Agregado `Venta` / `Ticket` (MongoDB) |
| **Receta Médica** | Prescripción emitida por profesional de salud, requerida obligatoriamente para medicamentos controlados. | Ventas | Documento embebido `RecetaMedica` (MongoDB) |
| **Cliente** | Receptor final o beneficiario de los productos farmacéuticos y titular de la factura o receta. | Ventas | Documento de apoyo en `Ventas` |
| **Orden de Compra** | Contrato formal emitido hacia un proveedor para adquirir medicamentos y reponer stock agotado o bajo el mínimo. | Compras | Agregado `OrdenDeCompra` (DynamoDB) |
| **Proveedor** | Entidad comercial mayorista o laboratorio farmacéutico homologado que abastece medicamentos a la farmacia. | Compras | Entidad `Proveedor` (DynamoDB) |
| **Clave de Idempotencia** | Identificador único emitido por el cliente (UUID v4) para asegurar que una transacción no se procese más de una vez. | Compras | Objeto de valor `ClaveIdempotencia` (DynamoDB con TTL) |
| **Saga de Venta** | Secuencia coordinada de transacciones locales entre Inventario, Ventas y Compras con compensaciones automáticas ante fallos. | Compras (Orquestador) | Máquina de estados distribuida sobre RabbitMQ |
| **Caja de Medicamento** | Empaque físico secundario identificable mediante visión computacional (OCR de lote, código de barras y clasificación de marca). | Infraestructura IA | Clasificador MobileNetV3 / TFLite |
