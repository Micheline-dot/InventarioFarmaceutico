"""
Servicio de Infraestructura de Modelos de IA (FastAPI)

NOTA ARQUITECTÓNICA: es un servicio de soporte de inferencia, NO un
microservicio del dominio. No posee reglas de negocio de farmacia ni base de
datos de negocio: recibe series o imágenes y devuelve resultados numéricos.
Quien decide qué hacer con ellos (reponer, alertar) son los microservicios.
"""
from __future__ import annotations

import os
import time
from dataclasses import asdict
from pathlib import Path
from typing import List, Optional

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

import pronostico
import vision

CATALOGO = vision.CatalogoReferencia(Path(os.environ.get("CATALOGO_PATH", "data/catalogo.json")))

app = FastAPI(
    title="Servicio de Modelos de IA - Farmacia",
    description="Inferencia para predicción de demanda y visión sobre estantes",
    version="2.0.0",
)


class ImagenRequest(BaseModel):
    image_base64: str = Field(..., description="Imagen PNG/JPEG en base64 (admite data URL)")


class CatalogoRequest(ImagenRequest):
    codigo_barras: str
    nombre: str


class DemandRequest(BaseModel):
    producto_id: str
    historico_ventas_dias: List[float] = Field(..., min_length=1, description="Unidades vendidas por día, de la más antigua a la más reciente")
    dias_proyeccion: int = Field(14, ge=1, le=90)
    lead_time_dias: int = Field(3, ge=1, le=60, description="Plazo de entrega del proveedor")
    nivel_servicio: float = Field(0.95, ge=0.5, lt=1.0)


@app.get("/")
def health_check():
    return {
        "status": "online",
        "service": "ai-models-infrastructure",
        "role": "Soporte de inferencia (No es microservicio de negocio)",
        "catalogo_vision": len(CATALOGO.productos()),
    }


@app.post("/demanda/predict")
def predict_demand(req: DemandRequest):
    try:
        resultado = pronostico.pronosticar(
            req.historico_ventas_dias,
            horizonte=req.dias_proyeccion,
            lead_time_dias=req.lead_time_dias,
            nivel_servicio=req.nivel_servicio,
        )
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e

    datos = asdict(resultado)
    return {
        "producto_id": req.producto_id,
        "dias_proyeccion": req.dias_proyeccion,
        "modelo": datos["modelo"],
        "parametros": datos["parametros"],
        "error_medio_absoluto": datos["mae"],
        "demanda_total_estimada": datos["demanda_total"],
        "stock_seguridad_recomendado": datos["stock_seguridad"],
        "punto_de_reorden_sugerido": datos["punto_reorden"],
        "nivel_servicio": datos["nivel_servicio"],
        "lead_time_dias": datos["lead_time_dias"],
        "proyeccion_diaria": datos["proyeccion"],
        "advertencias": datos["advertencias"],
    }


@app.post("/vision/count-shelf")
def count_shelf_boxes(req: ImagenRequest):
    """Requisito 8: conteo de cajas de medicamentos en un estante."""
    imagen = _imagen(req.image_base64)
    inicio = time.perf_counter()
    cajas, ocupacion = vision.contar_cajas(imagen)
    return {
        "total_cajas_detectadas": len(cajas),
        "cajas_detectadas": vision.cajas_a_dict(cajas),
        "ocupacion_estante": ocupacion,
        "espacio_vacio_detectado": ocupacion < 0.35,
        "metodo": "segmentacion_clasica",
        "tiempo_inferencia_ms": round((time.perf_counter() - inicio) * 1000, 1),
    }


@app.post("/vision/classify")
def classify_medicine_box(req: ImagenRequest):
    """CU-04: identifica el producto comparando con el catálogo de referencia."""
    imagen = _imagen(req.image_base64)
    inicio = time.perf_counter()
    try:
        ranking = CATALOGO.clasificar(imagen)
    except vision.SinCatalogoError as e:
        raise HTTPException(status_code=503, detail=str(e)) from e

    mejor = ranking[0]
    return {
        "producto_detectado": mejor["nombre"],
        "codigo_barras_inferido": mejor["codigo_barras"],
        "confianza": mejor["similitud"],
        # Por debajo de este umbral se pide confirmación al usuario en lugar de asumir.
        "requiere_confirmacion": mejor["similitud"] < 0.85,
        "alternativas": ranking[1:],
        "metodo": "knn_histograma_hsv",
        "tiempo_inferencia_ms": round((time.perf_counter() - inicio) * 1000, 1),
    }


@app.post("/vision/catalogo", status_code=201)
def registrar_referencia(req: CatalogoRequest):
    try:
        total = CATALOGO.registrar(req.codigo_barras, req.nombre, _imagen(req.image_base64))
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e
    return {"registrado": req.codigo_barras, "imagenes_en_catalogo": total}


@app.get("/vision/catalogo")
def listar_catalogo():
    return {"productos": CATALOGO.productos()}


def _imagen(b64: str):
    try:
        return vision.decodificar(b64)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", 8085)))
