# Prototipos y Asignación de Pantallas a Microfrontends

Siguiendo el método ICONIX, los prototipos de pantallas deciden la división arquitectónica de Microfrontends:

```
+-----------------------------------------------------------------------------------+
|  SHELL WEB (Host React - Module Federation)                                      |
|  [Logo Farmacia]  [Ventas (React)]  [Inventario (Angular)]  [Reportes IA] [Offline] |
+-----------------------------------------------------------------------------------+
|                                                                                   |
|  ZONA DE RENDERIZADO DINÁMICO SEGÚN RUTA:                                         |
|                                                                                   |
|  Ruta /pos : MF-VENTAS (Remoto React)                                             |
|  +-----------------------------------------------------------------------------+  |
|  |  Punto de Venta / Carrito                                                   |  |
|  |  - Escaneo de código de barras                                              |  |
|  |  - Lista de ítems / cálculo de subtotales                                   |  |
|  |  - Indicador de modo offline / Botón "Cobrar"                              |  |
|  |  - Persistencia en IndexedDB (Cola offline)                                 |  |
|  +-----------------------------------------------------------------------------+  |
|                                                                                   |
|  Ruta /inventario : MF-INVENTARIO (Remoto Angular)                                |
|  +-----------------------------------------------------------------------------+  |
|  |  Gestión de Lotes y Semáforo de Vencimientos                                |  |
|  |  - Tabla de productos y lotes (Angular Material Data Table)                 |  |
|  |  - Semáforo visual: Verde (>6 meses), Amarillo (<3 meses), Rojo (Vencido)   |  |
|  |  - Control de reservas activas y stock de seguridad                         |  |
|  |  - Formulario reactivo para alta y ajuste de lotes                          |  |
|  +-----------------------------------------------------------------------------+  |
|                                                                                   |
|  Ruta /ia-reportes : Widget Agente IA & MCP                                       |
|  +-----------------------------------------------------------------------------+  |
|  |  Chat por Voz y Texto                                                       |  |
|  |  - Micrófono con reconocimiento de voz                                      |  |
|  |  - Respuestas federadas de GraphQL renderizadas como tablas y gráficos       |  |
|  +-----------------------------------------------------------------------------+  |
+-----------------------------------------------------------------------------------+
```

## Justificación del Reparto
1. **Shell (React):** Ligero, orquesta Module Federation, gestiona autenticación global, Service Worker y banner de estado de conexión.
2. **MF Ventas (React):** Mismo ecosistema que el Shell, altamente optimizado para interacciones rápidas de teclado y sincronización con IndexedDB.
3. **MF Inventario (Angular):** Demuestra la capacidad empresarial de Angular para dashboards densos de datos, validación estricta de formularios y tablas tipadas, integrado como Custom Element.
