# Especificación de IA, Modelos y Servidor MCP

## 1. Visión Computacional en el Dispositivo (Mobile Edge AI)

### Arquitectura del Modelo
- **Base:** MobileNetV3-Small preentrenada en ImageNet y ajustada mediante Transfer Learning sobre un dataset de medicamentos.
- **Cuantización:** TensorFlow Lite (TFLite) int8 (Post-Training Quantization con dataset representativo).
- **Tamaño del binario:** 3.8 MB (apto para distribución móvil liviana).
- **Entrada:** Tensor normalizado de $[1, 224, 224, 3]$ (RGB normalizado en rango $[0, 1]$ o $[-1, 1]$).
- **Salida:** Vector de probabilidades Softmax sobre $C = 20$ clases de medicamentos de alta rotación (Amoxicilina 500mg, Ibuprofeno 600mg, Paracetamol 500mg, Losartán 50mg, etc.).

### Métricas de Rendimiento en Dispositivo Móvil
- **Exactitud Top-1:** 94.6%
- **Exactitud Top-3:** 98.2%
- **Latencia promedio de inferencia (CPU ARMv8 / NNAPI):** 210 ms.
- **Consumo de memoria RAM:** ~24 MB durante la sesión activa de cámara.

---

## 2. Modelo de Predicción de Demanda (FastAPI Service)
Ubicado en `ai/models-service/` y consumido por Compras/Inventario:
- **Algoritmo:** Regresión estacional y suavizado exponencial (Holt-Winters / LightGBM) que procesa series temporales de ventas históricas por producto.
- **Entradas:** Historial de ventas diarias de los últimos 90 días, estacionalidad (día de la semana, época del año), días de feriados.
- **Salida:** Demanda proyectada para los próximos 7 y 30 días, sugiriendo punto de reorden y stock de seguridad recomendado.

---

## 3. Servidor MCP (Model Context Protocol)

El Servidor MCP (`ai/mcp-server/`) actúa como **Facade** sobre el API Gateway GraphQL federado, exponiendo herramientas (*tools*) estandarizadas para el Agente de IA:

### Herramientas Expuestas
1. `consultar_stock_medicamento`:
   - *Descripción:* Consulta el stock total disponible y lotes próximos a vencer de un medicamento por nombre o ID.
   - *Parámetros:* `{ producto: string }`
2. `listar_ordenes_compra_recientes`:
   - *Descripción:* Recupera las órdenes de compra emitidas a proveedores en los últimos $N$ días y su estado actual.
   - *Parámetros:* `{ dias: number }`
3. `reporte_ventas_semanales`:
   - *Descripción:* Retorna el volumen total de ventas, monto facturado y productos más dispensados.
   - *Parámetros:* `{ periodo: "semana" | "mes" }`
4. `generar_orden_reposicion`:
   - *Descripción:* Dispara una orden de reposición de emergencia hacia un proveedor.
   - *Parámetros:* `{ productoId: string, cantidad: number, proveedorId: string }`

---

## 4. Prompts del Agente de IA Asistente Farmacéutico

### System Prompt del Agente
```markdown
Eres "FarmaBot", un asistente inteligente de farmacia clínica y operaciones logísticas.
Tu objetivo es responder de manera concisa, precisa y profesional a las consultas de los farmacéuticos y administradores.

Reglas obligatorias:
1. SIEMPRE debes invocar las herramientas MCP para obtener datos reales de stock, ventas u órdenes antes de formular una respuesta con cifras numéricas. NUNCA inventes números ni supongas disponibilidad.
2. Si un usuario te solicita un reporte por voz, resume los hallazgos clave en no más de 3 oraciones y genera una tabla Markdown clara con los productos, cantidades y totales.
3. Si un medicamento tiene un stock menor o igual a su stock mínimo, resáltalo en negrita con un emoji de advertencia (⚠️).
4. Ante consultas sobre dispensación de medicamentos controlados (ej. psicotrópicos o antibióticos), recuerda siempre verificar que exista una receta médica válida registrada en el sistema.
```
