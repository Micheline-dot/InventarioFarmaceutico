# Caso de Uso CU-05: Administrar Catálogo de Productos y Lotes (Módulo ADM)

## Descripción
Permite al administrador o químico farmacéutico gestionar el catálogo maestro de medicamentos: dar de alta nuevos productos con sus datos farmacológicos (principio activo, concentración, régimen de receta retenida, stock mínimo de seguridad), actualizar sus atributos comerciales, dar de baja medicamentos sin stock e ingresar lotes físicos con fecha de caducidad y trazabilidad.

## Actores
- **Administrador / Farmacéutico** (Primario)
- **Microfrontend ADM Productos** (`web/mf-admin-productos` / Shell React)
- **Apollo Gateway Router** (`gateway`)
- **Microservicio Inventario** (`services/inventario` · PostgreSQL · Hexagonal)
- **Broker de Eventos** (RabbitMQ)

## Flujo Básico (Dos Columnas)

| Acción del Usuario | Respuesta del Sistema |
| --- | --- |
| 1. El usuario ingresa a la pestaña "Adm. Productos" en el Shell Web. | 2. El sistema consulta mediante GraphQL la lista consolidada de productos con sus lotes activos y métricas de stock. |
| 3. El usuario presiona el botón "➕ Nuevo Medicamento". | 4. El sistema despliega el formulario modal de alta solicitando: código de barras, nombre comercial, principio activo, concentración, stock mínimo y si requiere receta médica. |
| 5. El usuario completa los campos obligatorios y confirma el guardado. | 6. El sistema envía la mutación `crearProducto` al Gateway Apollo. Inventario verifica que el código de barras no exista previamente, persiste el producto en PostgreSQL con stock inicial en 0 y publica el evento `producto.creado` en RabbitMQ. |
| 7. El usuario selecciona el producto recién creado y pulsa "➕ Lote" para ingresar mercadería física. | 8. El sistema despliega el modal de ingreso de lote solicitando: número de lote, fecha de vencimiento y unidades iniciales. |
| 9. El usuario ingresa los datos del lote y confirma. | 10. Inventario persiste el nuevo lote en la tabla `lotes`, actualiza el stock físico del producto por operación delta (`+N`) y publica `lote.creado` en RabbitMQ. |
| 11. El catálogo se refresca reflejando el nuevo producto con su stock disponible y semáforo de seguridad. | 12. Fin del caso de uso. |

## Flujos Alternos y de Excepción

- **FA-1 (Código de barras duplicado):** Si el usuario intenta registrar un código de barras ya existente, Inventario rechaza la mutación arrojando un error `IllegalArgumentException: Ya existe un producto con el código de barras...`. La interfaz muestra el mensaje de error y permite corregirlo.
- **FA-2 (Intento de eliminación con stock físico positivo):** Si el usuario intenta eliminar un medicamento cuyo `stockTotal > 0`, la regla de negocio de farmacia bloquea la operación impidiendo la pérdida de trazabilidad de unidades físicas en góndola.
- **FA-3 (Ingreso de lote con fecha de caducidad pasada):** El sistema valida que la fecha de caducidad sea posterior a la fecha actual; si es menor o igual, la rechaza impidiendo la entrada de medicamentos vencidos.
