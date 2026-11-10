"""
Pronóstico de demanda desde la línea de comandos, usando el mismo modelo que
sirve models-service (ai/models-service/pronostico.py).

  py ai/demanda/forecast.py 15 18 12 16 22 19 14 --dias 7 --lead-time 3

Con --gateway lee el historial real de un producto desde el supergrafo:

  py ai/demanda/forecast.py --gateway http://localhost:4000/graphql \
      --producto c2eebc99-9c0b-4ef8-bb6d-6bb9bd380a33
"""
from __future__ import annotations

import argparse
import json
import sys
import urllib.request
from collections import Counter
from datetime import date, datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "models-service"))
from pronostico import pronosticar  # noqa: E402


def historial_desde_gateway(url: str, producto_id: str, dias: int) -> list[int]:
    consulta = {"query": "{ ventas { fechaEmision estado items { productoId cantidad } } }"}
    peticion = urllib.request.Request(url, data=json.dumps(consulta).encode(), headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(peticion, timeout=10) as r:
        ventas = json.load(r)["data"]["ventas"]

    por_dia: Counter[date] = Counter()
    for v in ventas:
        if v["estado"] != "CONFIRMADA":
            continue
        dia = datetime.fromisoformat(v["fechaEmision"]).date()
        por_dia[dia] += sum(i["cantidad"] for i in v["items"] if i["productoId"] == producto_id)

    hoy = date.today()
    return [por_dia.get(hoy - timedelta(days=d), 0) for d in range(dias - 1, -1, -1)]


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):  # consola de Windows (cp1252)
        sys.stdout.reconfigure(encoding="utf-8")
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("ventas", nargs="*", type=float, help="unidades vendidas por día, de la más antigua a la más reciente")
    p.add_argument("--dias", type=int, default=7, help="días a proyectar")
    p.add_argument("--lead-time", type=int, default=3, help="plazo de entrega del proveedor (días)")
    p.add_argument("--servicio", type=float, default=0.95, help="nivel de servicio (0.5–0.99)")
    p.add_argument("--gateway", help="URL del gateway GraphQL para leer ventas reales")
    p.add_argument("--producto", help="id del producto (con --gateway)")
    p.add_argument("--historia", type=int, default=28, help="días de historia a leer del gateway")
    args = p.parse_args()

    if args.gateway:
        if not args.producto:
            p.error("--gateway requiere --producto")
        serie = historial_desde_gateway(args.gateway, args.producto, args.historia)
    else:
        serie = args.ventas
    if not serie:
        p.error("indique las ventas diarias o use --gateway")

    r = pronosticar(serie, horizonte=args.dias, lead_time_dias=args.lead_time, nivel_servicio=args.servicio)
    print(f"Historia analizada: {len(serie)} días · modelo: {r.modelo} {r.parametros}")
    print(f"Proyección ({args.dias} días): {r.proyeccion}  → total {r.demanda_total} u.")
    print(f"Error medio absoluto del ajuste: {r.mae} u./día")
    print(f"Stock de seguridad ({int(args.servicio * 100)}% de servicio, {args.lead_time} días de entrega): {r.stock_seguridad} u.")
    print(f"Punto de reorden: {r.punto_reorden} u.")
    for a in r.advertencias:
        print(f"Aviso: {a}")


if __name__ == "__main__":
    main()
