# Caso de Uso CU-03: Pedir un Reporte por Voz (Agente IA, Servidor MCP y GraphQL)

## Descripción
El farmacéutico o gerente solicita verbalmente en lenguaje natural un reporte gerencial (ej. *"¿Cuáles fueron las compras de antibióticos de esta semana y cuánto stock nos queda de Amoxicilina?"*). El sistema transcribe el audio, un Agente IA procesa la intención, consulta las herramientas del Servidor MCP, obtiene los datos consolidados mediante el Gateway GraphQL federado y genera un reporte estructurado interactivo.

## Actores
- **Farmacéutico / Administrador**
- **Micrófono del Cliente Web / Móvil** (Web Speech API / Whisper)
- **Agente IA** (LLM con reasoning / tool-calling)
- **Servidor MCP** (Node.js)
- **Apollo Gateway** (GraphQL Supergraph)

## Flujo Básico (Dos Columnas)

| Acción del Usuario | Respuesta del Sistema |
| --- | --- |
| 1. El usuario presiona el botón del micrófono en la interfaz y habla: *"Dame el reporte de ventas de la semana y el stock crítico"*. | 2. El cliente captura el stream de audio y genera la transcripción a texto en tiempo real. |
| 3. El usuario confirma el envío del mensaje de voz. | 4. El Agente IA analiza la consulta, descompone la intención y selecciona las herramientas necesarias expuestas por el Servidor MCP (`consultar_stock_medicamento`, `reporte_ventas_semanales`). |
| 5. (Automático / MCP). | 6. El Servidor MCP traduce la invocación de herramientas a una consulta federada de GraphQL sobre Apollo Router (`{ productos { id nombre stockTotal } ventasSemanales { total items } }`). |
| 7. (Automático / Gateway). | 8. Apollo Router resuelve los datos desde PostgreSQL (Inventario) y MongoDB (Ventas), devolviendo la respuesta al Servidor MCP y este al Agente. |
| 9. (Automático / Agente). | 10. El Agente sintetiza los datos en una tabla comparativa con alertas visuales de stock crítico y la proyecta en la pantalla del usuario, acompañada de un resumen en voz sintetizada. |

## Flujos Alternos

- **FA-1 (Voz poco clara o ambigua):** El Agente detecta baja confianza o ambigüedad (ej. *"¿Cuánto queda de Paracetamol?"* habiendo versiones de 500mg y 1g) y solicita una aclaración verbal específica antes de llamar a la herramienta MCP.
