"""
Entrena y exporta a TensorFlow Lite (int8) el clasificador de cajas de
medicamentos para inferencia sin red en la app móvil (SPIKE-05).

A diferencia de la versión anterior —que solo imprimía mensajes—, este script
hace el trabajo real. Requiere TensorFlow y un dataset con una carpeta por
producto, nombrada con su código de barras:

  dataset/
    7800012345678/   (Amoxicilina)   foto1.jpg foto2.jpg ...
    7800012345679/   (Ibuprofeno)    ...

Uso:
  pip install tensorflow==2.15.*
  python ai/vision/export_tflite.py dataset/ --salida mobile/assets/modelo

Genera:
  modelo.tflite   MobileNetV3-Small con cuantización int8 completa
  etiquetas.json  orden de las clases (códigos de barras) que usa la app

Decisiones:
  - Transfer learning sobre MobileNetV3-Small preentrenada en ImageNet: con
    pocas decenas de fotos por producto, entrenar desde cero no converge.
  - Cuantización post-entrenamiento int8 con dataset representativo: reduce
    el modelo ~4× y habilita NNAPI/GPU delegate en el teléfono.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

LADO = 224


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("dataset", type=Path)
    p.add_argument("--salida", type=Path, default=Path("modelo_exportado"))
    p.add_argument("--epocas", type=int, default=10)
    args = p.parse_args()

    try:
        import tensorflow as tf
    except ImportError:
        sys.exit("TensorFlow no está instalado: pip install tensorflow==2.15.*")

    clases = sorted(d.name for d in args.dataset.iterdir() if d.is_dir())
    if len(clases) < 2:
        sys.exit(f"Se necesitan al menos 2 productos (carpetas) en {args.dataset}; hay {len(clases)}")

    comun = dict(directory=args.dataset, image_size=(LADO, LADO), batch_size=16, seed=7,
                 validation_split=0.2, label_mode="categorical", class_names=clases)
    entrenamiento = tf.keras.utils.image_dataset_from_directory(subset="training", **comun)
    validacion = tf.keras.utils.image_dataset_from_directory(subset="validation", **comun)

    aumentos = tf.keras.Sequential([
        tf.keras.layers.RandomFlip("horizontal"),
        tf.keras.layers.RandomRotation(0.08),
        tf.keras.layers.RandomZoom(0.15),
        tf.keras.layers.RandomContrast(0.2),
    ])
    base = tf.keras.applications.MobileNetV3Small(input_shape=(LADO, LADO, 3), include_top=False, weights="imagenet")
    base.trainable = False

    entradas = tf.keras.Input((LADO, LADO, 3))
    x = aumentos(entradas)
    x = base(x, training=False)
    x = tf.keras.layers.GlobalAveragePooling2D()(x)
    x = tf.keras.layers.Dropout(0.2)(x)
    salidas = tf.keras.layers.Dense(len(clases), activation="softmax")(x)
    modelo = tf.keras.Model(entradas, salidas)

    modelo.compile(optimizer="adam", loss="categorical_crossentropy", metrics=["accuracy"])
    historia = modelo.fit(entrenamiento, validation_data=validacion, epochs=args.epocas)
    precision = historia.history["val_accuracy"][-1]
    print(f"Precisión en validación: {precision:.3f}")

    def representativo():
        for imagenes, _ in entrenamiento.take(20):
            for img in imagenes:
                yield [tf.expand_dims(tf.cast(img, tf.float32), 0)]

    conversor = tf.lite.TFLiteConverter.from_keras_model(modelo)
    conversor.optimizations = [tf.lite.Optimize.DEFAULT]
    conversor.representative_dataset = representativo
    conversor.target_spec.supported_ops = [tf.lite.OpsSet.TFLITE_BUILTINS_INT8]
    conversor.inference_input_type = tf.uint8
    conversor.inference_output_type = tf.uint8
    tflite = conversor.convert()

    args.salida.mkdir(parents=True, exist_ok=True)
    (args.salida / "modelo.tflite").write_bytes(tflite)
    (args.salida / "etiquetas.json").write_text(json.dumps({"clases": clases, "lado": LADO, "precision_validacion": precision}, indent=2))
    print(f"Modelo: {args.salida / 'modelo.tflite'} ({len(tflite) / 1e6:.2f} MB), {len(clases)} clases")


if __name__ == "__main__":
    main()
