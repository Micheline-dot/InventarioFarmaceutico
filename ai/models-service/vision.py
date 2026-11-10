"""
Visión por computadora para el estante de farmacia, sin dataset de entrenamiento.

1. Conteo de cajas (requisito 8) — segmentación clásica:
     fondo = color mediano del borde de la imagen
     máscara = píxeles cuya distancia de color al fondo supera un umbral de Otsu
     apertura morfológica para quitar ruido → componentes conexas
     se descartan manchas demasiado pequeñas o poco "rectangulares"
   Funciona sobre fotos de estante con fondo uniforme. Cajas que se tocan se
   cuentan como una sola: es la limitación conocida frente a un detector
   entrenado (YOLO, SSD), que queda documentado como trabajo futuro.

2. Reconocimiento de producto (CU-04) — few-shot por similitud:
     cada producto se registra con una o más fotos de referencia
     descriptor = histograma de color HSV + proporción de la caja
     se compara por similitud coseno contra el catálogo (k-NN, k=1)
   Añadir un producto no requiere reentrenar: basta con registrar su foto.

Si el catálogo está vacío, el clasificador lo dice (SinCatalogoError) en lugar
de inventar una respuesta, como hacía la versión anterior.
"""
from __future__ import annotations

import base64
import io
import json
import threading
from dataclasses import asdict, dataclass
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

AREA_MINIMA = 0.002      # fracción de la imagen: descarta ruido
RELLENO_MINIMO = 0.6     # área de la mancha / área de su rectángulo: descarta formas no rectangulares
LADO_ANALISIS = 640      # se reduce la imagen para que el análisis sea rápido y estable


class SinCatalogoError(Exception):
    """No hay imágenes de referencia registradas."""


@dataclass
class Caja:
    x: int
    y: int
    width: int
    height: int
    confianza: float


def decodificar(imagen_base64: str) -> Image.Image:
    if "," in imagen_base64[:100]:  # admite data URLs: "data:image/png;base64,...."
        imagen_base64 = imagen_base64.split(",", 1)[1]
    try:
        datos = base64.b64decode(imagen_base64, validate=True)
        return Image.open(io.BytesIO(datos)).convert("RGB")
    except Exception as e:  # noqa: BLE001 - cualquier fallo de decodificación es entrada inválida
        raise ValueError(f"Imagen inválida: {e}") from e


def _reducir(imagen: Image.Image) -> tuple[Image.Image, float]:
    escala = min(1.0, LADO_ANALISIS / max(imagen.size))
    if escala < 1.0:
        imagen = imagen.resize((round(imagen.width * escala), round(imagen.height * escala)))
    return imagen, escala


def _otsu(valores: np.ndarray) -> float:
    histograma, bordes = np.histogram(valores, bins=256)
    centros = (bordes[:-1] + bordes[1:]) / 2
    peso = histograma.cumsum()
    peso_inv = histograma[::-1].cumsum()[::-1]
    media = (histograma * centros).cumsum() / np.maximum(peso, 1)
    media_inv = ((histograma * centros)[::-1].cumsum() / np.maximum(peso_inv[::-1], 1))[::-1]
    varianza_entre = peso[:-1] * peso_inv[1:] * (media[:-1] - media_inv[1:]) ** 2
    return float(centros[np.argmax(varianza_entre)])


def contar_cajas(imagen: Image.Image) -> tuple[list[Caja], float]:
    """Devuelve las cajas detectadas (en coordenadas de la imagen original) y la ocupación del estante."""
    reducida, escala = _reducir(imagen)
    rgb = np.asarray(reducida, dtype=float)

    borde = np.concatenate([rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]])
    fondo = np.median(borde, axis=0)
    distancia = np.linalg.norm(rgb - fondo, axis=2)

    if distancia.max() < 20:  # imagen prácticamente uniforme: estante vacío
        return [], 0.0

    umbral = max(_otsu(distancia), 25.0)
    mascara = ndimage.binary_opening(distancia > umbral, structure=np.ones((3, 3)), iterations=2)
    etiquetas, _ = ndimage.label(mascara)

    area_total = mascara.shape[0] * mascara.shape[1]
    cajas = []
    for indice, rebanada in enumerate(ndimage.find_objects(etiquetas), start=1):
        if rebanada is None:
            continue
        alto = rebanada[0].stop - rebanada[0].start
        ancho = rebanada[1].stop - rebanada[1].start
        area = int((etiquetas[rebanada] == indice).sum())
        relleno = area / (alto * ancho)
        if area / area_total < AREA_MINIMA or relleno < RELLENO_MINIMO:
            continue
        cajas.append(Caja(
            x=round(rebanada[1].start / escala),
            y=round(rebanada[0].start / escala),
            width=round(ancho / escala),
            height=round(alto / escala),
            confianza=round(float(relleno), 3),
        ))

    cajas.sort(key=lambda c: (c.y // max(c.height, 1), c.x))
    return cajas, round(float(mascara.mean()), 3)


def descriptor(imagen: Image.Image) -> np.ndarray:
    """Histograma HSV 8×4×4 normalizado + proporción ancho/alto."""
    reducida, _ = _reducir(imagen)
    hsv = np.asarray(reducida.convert("HSV"), dtype=float)
    hist, _ = np.histogramdd(
        hsv.reshape(-1, 3), bins=(8, 4, 4), range=((0, 256), (0, 256), (0, 256))
    )
    hist = hist.flatten()
    hist /= max(np.linalg.norm(hist), 1e-9)
    proporcion = reducida.width / reducida.height
    return np.append(hist, 0.25 * np.tanh(proporcion - 1))


class CatalogoReferencia:
    """Catálogo de imágenes de referencia, persistido en un JSON."""

    def __init__(self, ruta: Path):
        self._ruta = ruta
        self._lock = threading.Lock()
        self._entradas: list[dict] = []
        if ruta.exists():
            self._entradas = json.loads(ruta.read_text(encoding="utf-8"))

    def registrar(self, codigo_barras: str, nombre: str, imagen: Image.Image) -> int:
        if not codigo_barras.strip():
            raise ValueError("El código de barras es obligatorio")
        with self._lock:
            self._entradas.append({
                "codigo_barras": codigo_barras.strip(),
                "nombre": nombre.strip(),
                "descriptor": descriptor(imagen).round(6).tolist(),
            })
            self._ruta.parent.mkdir(parents=True, exist_ok=True)
            self._ruta.write_text(json.dumps(self._entradas), encoding="utf-8")
            return len(self._entradas)

    def productos(self) -> list[dict]:
        vistos: dict[str, dict] = {}
        for e in self._entradas:
            p = vistos.setdefault(e["codigo_barras"], {"codigo_barras": e["codigo_barras"], "nombre": e["nombre"], "imagenes": 0})
            p["imagenes"] += 1
        return list(vistos.values())

    def clasificar(self, imagen: Image.Image, top: int = 3) -> list[dict]:
        if not self._entradas:
            raise SinCatalogoError(
                "No hay imágenes de referencia registradas. Registre al menos una por producto en POST /vision/catalogo."
            )
        consulta = descriptor(imagen)
        mejores: dict[str, dict] = {}
        for e in self._entradas:
            ref = np.asarray(e["descriptor"])
            similitud = float(np.dot(consulta, ref) / max(np.linalg.norm(consulta) * np.linalg.norm(ref), 1e-9))
            actual = mejores.get(e["codigo_barras"])
            if actual is None or similitud > actual["similitud"]:
                mejores[e["codigo_barras"]] = {
                    "codigo_barras": e["codigo_barras"], "nombre": e["nombre"], "similitud": round(similitud, 4)
                }
        return sorted(mejores.values(), key=lambda m: m["similitud"], reverse=True)[:top]


def cajas_a_dict(cajas: list[Caja]) -> list[dict]:
    return [asdict(c) for c in cajas]
