# Spike 01: Microfrontend Mixto (React Host + Angular Remoto)

## 1. Qué se probó
Se evaluó la integración en tiempo de ejecución de un microfrontend desarrollado en **Angular** (`mf-inventario`) dentro de una aplicación host desarrollada en **React** (`shell`) utilizando **Webpack 5 Module Federation**.
El objetivo específico fue comprobar si ambos frameworks pueden coexistir en el mismo DOM, compartir el ciclo de vida sin colisiones en el enrutamiento (`react-router` vs `@angular/router`), y verificar la compatibilidad de estilos (evitando fugas globales de CSS) y la carga de polyfills (como `zone.js`).

## 2. Qué pasó
- **Comportamiento obtenido:** Inicialmente, al cargar el bundle de Angular como módulo remoto tradicional de Module Federation, `zone.js` se ejecutaba en el contexto global más de una vez o entraba en conflicto con los microtasks de React 18, provocando errores en el re-renderizado.
- **Solución implementada:** Se empaquetó el componente raíz de Angular como un **Custom Element (Web Component)** usando `@angular/elements` y exportándolo a través de Module Federation. El Shell de React lo consume mediante una etiqueta `<mf-inventario-element>` envuelta en un componente React que gestiona los `props` como atributos/eventos DOM nativos.
- **Rendimiento e interacciones:** Ambos microfrontends renderizan en la misma vista de forma fluida. El intercambio de eventos (ej. selección de producto para consultar stock) se realiza mediante `CustomEvents` estándar en el objeto `window` o un Event Bus ligero.

## 3. Qué decidieron
- **Decisión:** **Aprobado con envoltura Web Component (`@angular/elements`)**.
- **Justificación:** Mantiene la independencia total de despliegue y runtime entre Angular y React sin sacrificar la experiencia de usuario de single-page application (SPA).
- **Plan B descartado:** Se descartó el aislamiento en `iframe` con `postMessage` debido a la pérdida de accesibilidad, problemas de diseño responsive y complejidad en la propagación de tokens de sesión y modales flotantes.
