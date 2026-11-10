"""
Pronóstico de demanda por suavizado exponencial.

Elige el modelo según cuánta historia hay:

  - menos de 3 días ........ promedio simple (no hay con qué estimar tendencia)
  - menos de 2 semanas ..... Holt (nivel + tendencia)
  - 2 semanas o más ........ Holt-Winters aditivo con estacionalidad semanal
                             (en farmacia la demanda cambia según el día de la semana)

Los parámetros de suavizado no se fijan a mano: se buscan en una grilla
minimizando el error cuadrático de la predicción a un paso sobre la propia
historia. El error residual alimenta el cálculo de inventario:

  stock de seguridad = z · σ · √L
  punto de reorden   = demanda prevista durante L + stock de seguridad

donde σ es la desviación del error de pronóstico, L el plazo de entrega del
proveedor en días y z el cuantil normal del nivel de servicio deseado.
"""
from __future__ import annotations

import itertools
import math
from dataclasses import dataclass, field
from statistics import NormalDist

import numpy as np

GRILLA = (0.1, 0.2, 0.3, 0.5, 0.7, 0.9)


@dataclass
class Pronostico:
    modelo: str
    parametros: dict
    proyeccion: list[int]
    demanda_total: int
    mae: float
    sigma: float
    stock_seguridad: int
    punto_reorden: int
    nivel_servicio: float
    lead_time_dias: int
    advertencias: list[str] = field(default_factory=list)


def _holt(serie: np.ndarray, alfa: float, beta: float, horizonte: int):
    nivel, tendencia = serie[0], (serie[1] - serie[0]) if len(serie) > 1 else 0.0
    ajustes = []
    for y in serie[1:]:
        prediccion = nivel + tendencia
        ajustes.append(prediccion)
        nivel_previo = nivel
        nivel = alfa * y + (1 - alfa) * (nivel + tendencia)
        tendencia = beta * (nivel - nivel_previo) + (1 - beta) * tendencia
    futuro = [nivel + (h + 1) * tendencia for h in range(horizonte)]
    return np.array(ajustes), np.array(futuro)


def _holt_winters(serie: np.ndarray, alfa: float, beta: float, gamma: float, s: int, horizonte: int):
    # Inicialización clásica: nivel = media de la primera temporada, tendencia =
    # cambio medio entre las dos primeras temporadas, estacionalidad = desvío de
    # cada día de la primera temporada respecto de su media.
    nivel = serie[:s].mean()
    tendencia = (serie[s:2 * s].mean() - serie[:s].mean()) / s
    estacional = list(serie[:s] - nivel)

    ajustes = []
    for t in range(s, len(serie)):
        prediccion = nivel + tendencia + estacional[t - s]
        ajustes.append(prediccion)
        y = serie[t]
        nivel_previo = nivel
        nivel = alfa * (y - estacional[t - s]) + (1 - alfa) * (nivel + tendencia)
        tendencia = beta * (nivel - nivel_previo) + (1 - beta) * tendencia
        estacional.append(gamma * (y - nivel) + (1 - gamma) * estacional[t - s])

    n = len(serie)
    futuro = [nivel + (h + 1) * tendencia + estacional[n - s + (h % s)] for h in range(horizonte)]
    return np.array(ajustes), np.array(futuro)


def pronosticar(
    historico: list[float],
    horizonte: int = 14,
    lead_time_dias: int = 3,
    nivel_servicio: float = 0.95,
    estacionalidad: int = 7,
) -> Pronostico:
    if horizonte < 1:
        raise ValueError("El horizonte debe ser al menos 1 día")
    if not 0.5 <= nivel_servicio < 1:
        raise ValueError("El nivel de servicio debe estar entre 0.5 y 1")
    if any(v < 0 for v in historico):
        raise ValueError("Las ventas históricas no pueden ser negativas")

    serie = np.asarray(historico, dtype=float)
    advertencias: list[str] = []

    if len(serie) == 0:
        raise ValueError("Se necesita al menos un día de historia")

    if len(serie) < 3:
        media = float(serie.mean())
        futuro = np.full(horizonte, media)
        errores = serie - media
        modelo, parametros = "promedio", {}
        advertencias.append("Historia muy corta: se usa el promedio, sin tendencia ni estacionalidad")
    elif len(serie) < 2 * estacionalidad:
        mejor = None
        for alfa, beta in itertools.product(GRILLA, GRILLA):
            ajustes, futuro = _holt(serie, alfa, beta, horizonte)
            sse = float(((serie[1:] - ajustes) ** 2).sum())
            if mejor is None or sse < mejor[0]:
                mejor = (sse, alfa, beta, ajustes, futuro)
        _, alfa, beta, ajustes, futuro = mejor
        errores = serie[1:] - ajustes
        modelo, parametros = "holt", {"alfa": alfa, "beta": beta}
        advertencias.append(f"Menos de {2 * estacionalidad} días: no se modela la estacionalidad semanal")
    else:
        mejor = None
        for alfa, beta, gamma in itertools.product(GRILLA, (0.05, 0.1, 0.2), GRILLA):
            ajustes, futuro = _holt_winters(serie, alfa, beta, gamma, estacionalidad, horizonte)
            sse = float(((serie[estacionalidad:] - ajustes) ** 2).sum())
            if mejor is None or sse < mejor[0]:
                mejor = (sse, alfa, beta, gamma, ajustes, futuro)
        _, alfa, beta, gamma, ajustes, futuro = mejor
        errores = serie[estacionalidad:] - ajustes
        modelo = "holt_winters_aditivo"
        parametros = {"alfa": alfa, "beta": beta, "gamma": gamma, "estacionalidad": estacionalidad}

    proyeccion = [max(0, round(float(v))) for v in futuro]
    sigma = float(np.std(errores, ddof=1)) if len(errores) > 1 else float(serie.std())
    mae = float(np.abs(errores).mean()) if len(errores) else 0.0

    z = NormalDist().inv_cdf(nivel_servicio)
    stock_seguridad = math.ceil(z * sigma * math.sqrt(lead_time_dias))
    demanda_en_lead_time = sum(proyeccion[:lead_time_dias]) if lead_time_dias <= horizonte else \
        round(float(np.mean(proyeccion)) * lead_time_dias)

    return Pronostico(
        modelo=modelo,
        parametros=parametros,
        proyeccion=proyeccion,
        demanda_total=int(sum(proyeccion)),
        mae=round(mae, 3),
        sigma=round(sigma, 3),
        stock_seguridad=int(stock_seguridad),
        punto_reorden=int(demanda_en_lead_time + stock_seguridad),
        nivel_servicio=nivel_servicio,
        lead_time_dias=lead_time_dias,
        advertencias=advertencias,
    )
