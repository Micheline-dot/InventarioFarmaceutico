import base64
import io
import math

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

import main
import pronostico
import vision


# ---------------------------------------------------------------- utilidades

def estante(cajas, tamano=(800, 500), fondo=(235, 235, 235)):
    """Dibuja un estante sintético: rectángulos de color sobre fondo uniforme."""
    img = Image.new("RGB", tamano, fondo)
    d = ImageDraw.Draw(img)
    for (x, y, w, h, color) in cajas:
        d.rectangle([x, y, x + w, y + h], fill=color)
    return img


def a_base64(img):
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode()


@pytest.fixture
def cliente(tmp_path, monkeypatch):
    monkeypatch.setattr(main, "CATALOGO", vision.CatalogoReferencia(tmp_path / "catalogo.json"))
    return TestClient(main.app)


# ---------------------------------------------------------------- pronóstico

def test_con_poca_historia_usa_el_promedio_y_lo_advierte():
    r = pronostico.pronosticar([10, 14], horizonte=3)
    assert r.modelo == "promedio"
    assert r.proyeccion == [12, 12, 12]
    assert r.advertencias


def test_holt_sigue_una_tendencia_creciente():
    r = pronostico.pronosticar([10, 12, 14, 16, 18, 20, 22, 24], horizonte=3)
    assert r.modelo == "holt"
    assert r.proyeccion[0] >= 25
    assert r.proyeccion == sorted(r.proyeccion), "con tendencia creciente la proyección no debe bajar"


def test_holt_winters_captura_la_estacionalidad_semanal():
    # Sábado y domingo con el doble de ventas, durante 4 semanas.
    semana = [10, 10, 10, 10, 10, 20, 20]
    r = pronostico.pronosticar(semana * 4, horizonte=7)
    assert r.modelo == "holt_winters_aditivo"
    assert r.proyeccion[5] > r.proyeccion[0] + 5
    assert r.proyeccion[6] > r.proyeccion[2] + 5
    assert r.mae < 1.0, "un patrón perfectamente regular debe ajustarse casi sin error"


def test_stock_de_seguridad_sigue_la_formula_z_sigma_raiz_de_L():
    rng = np.random.default_rng(42)
    ventas = list(np.clip(rng.normal(20, 4, 28).round(), 0, None))
    r = pronostico.pronosticar(ventas, horizonte=7, lead_time_dias=4, nivel_servicio=0.95)
    esperado = math.ceil(1.6449 * r.sigma * math.sqrt(4))
    assert abs(r.stock_seguridad - esperado) <= 1
    assert r.punto_reorden == sum(r.proyeccion[:4]) + r.stock_seguridad


def test_mayor_nivel_de_servicio_exige_mas_stock_de_seguridad():
    ventas = [12, 18, 9, 15, 22, 11, 16, 14, 19, 10, 17, 13]
    bajo = pronostico.pronosticar(ventas, nivel_servicio=0.80)
    alto = pronostico.pronosticar(ventas, nivel_servicio=0.99)
    assert alto.stock_seguridad > bajo.stock_seguridad


def test_nunca_proyecta_demanda_negativa():
    r = pronostico.pronosticar([30, 25, 18, 10, 4, 1, 0], horizonte=10)
    assert min(r.proyeccion) >= 0


@pytest.mark.parametrize("serie", [[], [5, -1, 3]])
def test_rechaza_series_invalidas(serie):
    with pytest.raises(ValueError):
        pronostico.pronosticar(serie)


def test_endpoint_de_demanda(cliente):
    r = cliente.post("/demanda/predict", json={"producto_id": "p1", "historico_ventas_dias": [10, 10, 10, 10, 10, 20, 20] * 3, "dias_proyeccion": 7})
    assert r.status_code == 200
    cuerpo = r.json()
    assert cuerpo["modelo"] == "holt_winters_aditivo"
    assert len(cuerpo["proyeccion_diaria"]) == 7
    assert cuerpo["punto_de_reorden_sugerido"] > 0


def test_endpoint_de_demanda_valida_la_entrada(cliente):
    r = cliente.post("/demanda/predict", json={"producto_id": "p1", "historico_ventas_dias": []})
    assert r.status_code == 422


# ---------------------------------------------------------------- visión

def test_cuenta_las_cajas_de_un_estante_en_dos_niveles():
    img = estante([
        (40, 40, 100, 160, (200, 30, 30)), (170, 40, 100, 160, (200, 30, 30)), (300, 40, 100, 160, (30, 30, 200)),
        (40, 280, 120, 170, (30, 150, 30)), (200, 280, 120, 170, (30, 150, 30)),
    ])
    cajas, ocupacion = vision.contar_cajas(img)
    assert len(cajas) == 5
    assert 0 < ocupacion < 1
    # Coordenadas en la escala de la imagen original (se analiza reducida).
    primera = cajas[0]
    assert abs(primera.x - 40) <= 4 and abs(primera.width - 100) <= 6


def test_un_estante_vacio_no_tiene_cajas():
    cajas, ocupacion = vision.contar_cajas(estante([]))
    assert cajas == [] and ocupacion == 0.0


def test_ignora_el_ruido_pequeno():
    img = estante([(100, 100, 120, 160, (20, 20, 120))])
    d = ImageDraw.Draw(img)
    for i in range(30):  # motas de polvo
        d.point((400 + i * 7, 50 + (i * 13) % 300), fill=(0, 0, 0))
    cajas, _ = vision.contar_cajas(img)
    assert len(cajas) == 1


def test_endpoint_de_conteo(cliente):
    img = estante([(50, 50, 100, 150, (180, 40, 40)), (200, 50, 100, 150, (40, 40, 180))])
    r = cliente.post("/vision/count-shelf", json={"image_base64": a_base64(img)})
    assert r.status_code == 200
    assert r.json()["total_cajas_detectadas"] == 2


def test_clasificar_sin_catalogo_responde_503_en_vez_de_inventar(cliente):
    r = cliente.post("/vision/classify", json={"image_base64": a_base64(estante([(10, 10, 50, 50, (255, 0, 0))]))})
    assert r.status_code == 503
    assert "referencia" in r.json()["detail"]


def test_reconoce_un_producto_registrado_por_su_apariencia(cliente):
    def caja(color_principal, color_banda):
        img = Image.new("RGB", (200, 300), color_principal)
        ImageDraw.Draw(img).rectangle([0, 120, 200, 170], fill=color_banda)
        return img

    cliente.post("/vision/catalogo", json={"codigo_barras": "7800012345678", "nombre": "Amoxicilina 500mg",
                                           "image_base64": a_base64(caja((200, 40, 40), (255, 255, 255)))})
    cliente.post("/vision/catalogo", json={"codigo_barras": "7800012345679", "nombre": "Ibuprofeno 600mg",
                                           "image_base64": a_base64(caja((40, 60, 190), (250, 220, 0)))})

    # Foto "nueva" de la Amoxicilina: algo más oscura y con otro encuadre.
    consulta = caja((185, 35, 35), (245, 245, 245)).crop((10, 10, 190, 290))
    r = cliente.post("/vision/classify", json={"image_base64": a_base64(consulta)})

    assert r.status_code == 200
    cuerpo = r.json()
    assert cuerpo["codigo_barras_inferido"] == "7800012345678"
    assert cuerpo["alternativas"][0]["codigo_barras"] == "7800012345679"
    assert cuerpo["confianza"] > cuerpo["alternativas"][0]["similitud"]


def test_imagen_corrupta_devuelve_422(cliente):
    r = cliente.post("/vision/count-shelf", json={"image_base64": "esto-no-es-una-imagen"})
    assert r.status_code == 422
