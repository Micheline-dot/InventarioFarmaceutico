# Caso de Uso CU-04: Identificar un Producto con la Cámara (Visión por Computadora e IA Edge)

## Descripción
El farmacéutico apunta la cámara del dispositivo móvil hacia una caja de medicamento para identificarla al instante, recuperar su ficha técnica, verificar lotes, alertas sanitarias y stock disponible en estantería sin tener que escribir el nombre ni buscar el código manualmente.

## Actores
- **Farmacéutico / Operador de Depósito**
- **Cámara Móvil** (React Native Camera)
- **Motor TFLite Edge** (Inferencia local MobileNetV3 cuantizada)
- **Servicio de Modelos** (FastAPI - Python / Fallback)
- **Apollo Gateway / Microservicio Inventario**

## Flujo Básico (Dos Columnas)

| Acción del Usuario | Respuesta del Sistema |
| --- | --- |
| 1. El usuario abre la función de escaneo visual en la app móvil y enfoca la caja del medicamento. | 2. El cliente captura el frame en tiempo real y lo normaliza a $224 \times 224$ píxeles. |
| 3. (Automático / Dispositivo). | 4. El motor local TFLite ejecuta la inferencia en el dispositivo (sin red): clasifica la marca/presentación (ej. *"Amoxicilina 500mg 16 cápsulas"*, confianza: 96.4%) y extrae el texto del lote mediante OCR local. |
| 5. El usuario confirma la caja identificada en pantalla. | 6. Si hay conectividad, la app consulta al Gateway GraphQL para traer lotes vigentes y stock en góndola. Si está offline, recupera la ficha desde SQLite local. |
| 7. El usuario pulsa "Agregar a Venta" o "Verificar Caducidad". | 8. El sistema precarga el ítem en el carrito o despliega el semáforo de vencimiento del lote detectado. |

## Flujos Alternos

- **FA-1 (Baja iluminación o caja dañada - Confianza local < 75%):**
  - Si el dispositivo cuenta con red, envía la imagen en alta resolución al `ai/models-service` (FastAPI), el cual corre un modelo ensamblado más robusto (YOLOv8 + OCR extendido).
  - Si no hay red, la aplicación solicita al usuario enfocar el código de barras o ingresar los últimos 4 dígitos del lote manualmente.
