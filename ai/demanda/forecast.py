"""
Modelo de predicción de demanda estacional para farmacia
"""
import sys

def calcular_pronostico(ventas_historicas):
    if not ventas_historicas:
        ventas_historicas = [10, 12, 14, 9, 15, 20, 11]
    
    promedio = sum(ventas_historicas) / len(ventas_historicas)
    pronostico_7dias = [round(promedio * 1.05) for _ in range(7)]
    
    print(f"Historial analizado (días): {len(ventas_historicas)}")
    print(f"Demanda promedio diaria: {promedio:.1f} unidades")
    print(f"Proyección próxima semana: {pronostico_7dias}")
    print(f"Punto de reorden sugerido: {round(promedio * 5)} unidades")
    return pronostico_7dias

if __name__ == "__main__":
    calcular_pronostico([15, 18, 12, 16, 22, 19, 14])
