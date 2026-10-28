# ADR 004: Arquitectura de Microfrontends con Webpack 5 Module Federation y Web Components

## Estado
Aprobado

## Contexto
El frontend de la farmacia requiere integrar módulos desarrollados en diferentes frameworks por requisitos de equipo y dominio: el Shell principal y el Punto de Venta (Ventas) se desarrollaron en React, mientras que el módulo de Gestión de Lotes y Almacén (Inventario) se desarrolló en Angular para aprovechar su sistema de formularios reactivos y tablas tipadas. Se requiere una solución que no destruya la experiencia SPA ni fuerce recargas completas de página.

## Decisión
Adoptar **Webpack 5 Module Federation**:
1. El **Shell (React Host)** carga dinámicamente los remotos en runtime.
2. El módulo **MF-Ventas (React Remote)** se expone directamente como componente React federado.
3. El módulo **MF-Inventario (Angular Remote)** se compila y exporta envuelto como un **Web Component (Custom Element)** utilizando `@angular/elements`, aislando el ciclo de vida y la inicialización de `zone.js` para evitar interferencias con el reconciliador de React 18.

## Consecuencias
- **Positivas:**
  - Despliegue e integración independientes en tiempo de ejecución.
  - Compatibilidad de estilos encapsulados y eliminación de colisiones entre frameworks.
- **Negativas / Mitigaciones:**
  - Sobrecarga inicial de descarga por incluir librerías de ambos frameworks; se mitiga mediante carga diferida (*lazy loading*) solo cuando el usuario navega a la pestaña de Inventario.
