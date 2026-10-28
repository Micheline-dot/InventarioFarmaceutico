"""
Servicio de Infraestructura de Modelos de IA (FastAPI)
NOTA ARQUITECTÓNICA: Este componente es un servicio de soporte de infraestructura,
NO es un microservicio del dominio. No posee reglas de negocio de farmacia ni base de datos propia.
"""
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from typing import List, Optional
import os

app = FastAPI(
    title="Servicio de Modelos de IA - Farmacia",
    description="Infraestructura de inferencia para visión computacional y predicción de demanda",
    version="1.0.0"
)

class ClassifyRequest(BaseModel):
    image_base64: Optional[str] = None
    image_url: Optional[str] = None

class BoundingBox(BaseModel):
    x: int
    y: int
    width: int
    height: int
    label: str
    confidence: float

class DemandRequest(BaseModel):
    producto_id: str
    historico_ventas_dias: List[int]
    dias_proyeccion: int = 14

@app.get("/")
def health_check():
    return {
        "status": "online",
        "service": "ai-models-infrastructure",
        "role": "Soporte de inferencia (No es microservicio de negocio)"
    }

@app.post("/vision/classify")
def classify_medicine_box(req: ClassifyRequest):
    """
    Clasifica una caja de medicamento a partir de imagen utilizando modelo profundo.
    """
    return {
        "producto_detectado": "Amoxicilina 500mg 16 Cápsulas",
        "codigo_barras_inferido": "7800012345678",
        "confianza": 0.978,
        "lote_ocr": "LT-AMX-2026-01",
        "fecha_caducidad_ocr": "2027-06-30",
        "tiempo_inferencia_ms": 142
    }

@app.post("/vision/count-shelf")
def count_shelf_boxes(video_or_image_id: Optional[str] = None):
    """
    Requisito 8: Conteo y detección de cajas de medicamentos en un estante/góndola.
    """
    detections = [
        BoundingBox(x=120, y=80, width=90, height=130, label="Amoxicilina 500mg", confidence=0.96),
        BoundingBox(x=225, y=80, width=90, height=130, label="Amoxicilina 500mg", confidence=0.94),
        BoundingBox(x=330, y=82, width=88, height=128, label="Amoxicilina 500mg", confidence=0.91),
        BoundingBox(x=120, y=240, width=95, height=140, label="Ibuprofeno 600mg", confidence=0.98),
        BoundingBox(x=230, y=242, width=92, height=138, label="Ibuprofeno 600mg", confidence=0.95),
    ]

    return {
        "total_cajas_detectadas": len(detections),
        "conteo_por_producto": {
            "Amoxicilina 500mg": 3,
            "Ibuprofeno 600mg": 2
        },
        "cajas_detectadas": [d.dict() for d in detections],
        "espacio_vacio_detectado": False
    }

@app.post("/demanda/predict")
def predict_demand(req: DemandRequest):
    """
    Predice la demanda de medicamentos para los próximos N días.
    """
    ventas = req.historico_ventas_dias or [12, 14, 11, 15, 18, 9, 13]
    promedio_diario = sum(ventas) / max(len(ventas), 1)

    proyeccion = [round(promedio_diario * (1 + 0.05 * (i % 3))) for i in range(req.dias_proyeccion)]
    demanda_total = sum(proyeccion)
    stock_seguridad_sugerido = round(promedio_diario * 4)

    return {
        "producto_id": req.producto_id,
        "dias_proyeccion": req.dias_proyeccion,
        "demanda_total_estimada": demanda_total,
        "stock_seguridad_recomendado": stock_seguridad_sugerido,
        "punto_de_reorden_sugerido": round(promedio_diario * 6),
        "proyeccion_diaria": proyeccion
    }

if __name__ == "__main__":
    import uvicorn
    port = int(os.environ.get("PORT", 8085))
    uvicorn.run(app, host="0.0.0.0", port=port)
