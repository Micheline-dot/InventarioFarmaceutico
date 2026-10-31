# ADR 007: Módulo ADM de Producto en Arquitectura Hexagonal y Microfrontend Federado

## Estado
Aprobado

## Contexto
El sistema de farmacia contaba con capacidades transaccionales para ventas (`services/ventas`), control de inventario/reservas y reposición automática (`services/inventario` y `services/compras`). Sin embargo, se requería un módulo de administración (ADM) que permitiera a los farmacéuticos y administradores gestionar de forma completa el catálogo maestro de medicamentos: registrar nuevos productos con sus especificaciones clínicas (código de barras, principio activo, concentración, régimen de receta médica, stock mínimo de seguridad), editar datos comerciales, dar de baja productos sin stock físico e ingresar lotes con fechas de caducidad y trazabilidad de almacenamiento.

## Decisión
1. **Asignación de Responsabilidad de Backend:**
   - Siguiendo la regla de oro de microservicios y bounded contexts, el microservicio de **Inventario (Spring Boot · PostgreSQL · Hexagonal)** es el **dueño exclusivo del agregado Producto y de los Lotes**.
   - Se implementa el puerto de entrada `AdministrarProductoUseCase` en `services/inventario/domain/port/in/`, respetando estrictamente la arquitectura hexagonal.
   - El dominio no depende de ningún framework ni capa de infraestructura (garantizado por el test de ArchUnit).
   - Se exponen las mutaciones `crearProducto`, `actualizarProducto`, `eliminarProducto` y `registrarLote` a través del controlador GraphQL federado y del Supergraph.
   - Cada cambio de catálogo emite eventos de dominio hacia RabbitMQ (`producto.creado`, `producto.actualizado`, `lote.creado`) para que otros servicios o analítica se sincronicen asíncronamente.

2. **Microfrontend Remoto:**
   - Se crea el módulo `web/mf-admin-productos` como un microfrontend remoto con **Webpack 5 Module Federation** (`mf_productos`), exportando `./AdminProductosApp`.
   - Se integra en el **Shell Host de React** (`web/shell`) como una nueva pestaña unificada de gestión.
   - El módulo soporta operación conectada al Gateway Apollo Router y resiliencia offline/local consistente con las características de los microfrontends de ventas e inventario.

3. **Herramientas de IA (MCP):**
   - Se exponen herramientas en el servidor MCP (`crear_producto_catalogo`, `actualizar_producto_catalogo`) para que el agente de IA y los comandos por voz también puedan realizar altas y consultas administrativas.

## Consecuencias
- **Positivas:**
  - Cohesión de dominio: el catálogo y el stock viven en PostgreSQL con restricciones ACID sin fragmentar la base de datos.
  - Independencia de despliegue mediante Module Federation.
  - Trazabilidad y gobernanza de medicamentos controlados (receta médica obligatoria) y semáforo de seguridad.
- **Negativas / Mitigaciones:**
  - Requiere un nuevo puerto en desarrollo para el microfrontend remoto (`3003`); se configura el fallback local en el Shell Web para que funcione incluso si el proceso remoto individual no ha sido levantado.
