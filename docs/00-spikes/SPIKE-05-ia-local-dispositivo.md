# Spike 05: IA Local en el Dispositivo (Mobile Edge AI sin Red)

## 1. Qué se probó
Se evaluó la capacidad de inferencia local sin conexión a internet en la aplicación móvil React Native para el reconocimiento y clasificación de cajas de medicamentos:
- Se cuantizó un modelo de visión por computadora ligero basado en **MobileNetV3-Small** a formato **TensorFlow Lite (TFLite int8)** con un peso final inferior a 4.2 MB.
- Se configuró la inferencia directa en el dispositivo móvil mediante `react-native-fast-tflite` / runtime TFLite con aceleración NNAPI/GPU delegate.
- Se midieron los tiempos de carga del modelo en memoria, el tiempo de inferencia por cuadro fotográfico (latencia en ms) y el consumo de batería en ráfaga de 10 muestras.

## 2. Qué pasó
- **Comportamiento obtenido:** En un dispositivo de gama media (sin acceso a internet, en modo avión), la inferencia tomó entre **180 ms y 320 ms** por imagen, logrando una precisión superior al 93% en la identificación de 20 categorías de medicamentos comunes (cajas de Paracetamol, Ibuprofeno, Amoxicilina, etc.).
- **Detección de textos:** El reconocimiento de lote y fecha de vencimiento se complementó mediante un OCR local ligero (ML Kit offline bundle), arrojando los caracteres alfanuméricos del lote en ~450 ms.
- **Limitación identificada:** Modelos de más de 25 MB ralentizaban el arranque de la app en terminales con 3 GB de RAM.

## 3. Qué decidieron
- **Decisión:** **Aprobado el uso de MobileNetV3 int8 en TFLite embebido en el cliente móvil**.
- **Justificación:** Cumple holgadamente el requisito de respuesta en pocos segundos sin depender de conectividad celular, permitiendo al farmacéutico realizar inventario rápido en depósitos sin cobertura Wi-Fi.
- **Estrategia híbrida:** Si el dispositivo cuenta con buena conexión y detecta una caja fuera del catálogo local estándar, puede consultar opcionalmente al servicio `ai/models-service` en FastAPI para modelos más pesados (YOLOv8 / ViT).
